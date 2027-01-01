/* What the person wears, as the 3D view draws it: each worn part's shapes, solid, on the body, and names on the parts
 * that face the camera, each where it has room. Like the body it is the picture a design is for, not geometry: it
 * casts no shadow, cannot be picked and has no weight. The canvas says what is drawn, for the tests: the parts, where
 * each stands, which are left as they are, which are named now and which side of the person is seen. */
import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, Vector3, type Camera } from 'three';
import type { BodySkin } from './lifelike/body';
import { facesEye, type WornPart } from './wornShapes';

export interface WornView {
  /** The parts, worked out on the body's skin. They are asked for once the pose has stopped changing, so a drag that
   * moves the body many times a second works them out once, where it ends. */
  parts: (skin: BodySkin) => readonly WornPart[];
  /** Whether the parts are named. Not while something else's names are drawn over them. */
  named: boolean;
  /** Where to look from when the parts first appear, as a direction from the person to the eye. */
  from?: readonly [number, number, number];
  /** Drawn at each change, without waiting for the pose to settle: the parts of an activity playing, worked out already. */
  follow?: boolean;
  /** A part drawn in the mark's colour and always named, with a note after its name: the part nearest the skin. */
  marked?: { id: string; note: string } | null;
}

/** The marked part's colour. */
export const MARKED = '#f08c00';

/** How long a new pose is waited on before the parts are worked out for it, ms: longer than the gap between two moves
 * of a drag, short enough to read as following it. */
const SETTLE_MS = 60;
/** The person faces along +x. Seen from within this of straight ahead or straight behind, as a cosine, it is their
 * front or back that is seen; otherwise their side. */
const HEAD_ON = 0.5;
/** Between a part's place on screen and its name, px. */
const GAP = 6;

/** A box over the view, in its pixels. */
interface ScreenBox { x: number; y: number; width: number; height: number }

const DATA = ['wornShown', 'wornParts', 'wornPlaces', 'wornLeft', 'wornNamed', 'wornSeen', 'wornMarked'] as const;
const tidy = (value: number) => Math.round(value * 10) / 10;

export class WornLayer {
  readonly group = new Group();
  /** The space the parts take up, for fitting the view. */
  readonly bounds = new Box3();
  private view: WornView | null = null;
  private skin: BodySkin | null = null;
  /** The parts drawn now, and what they were worked out from. */
  private parts: readonly WornPart[] = [];
  private builtFrom: WornView['parts'] | null = null;
  private builtOn: BodySkin | null = null;
  /** Whether the parts drawn now were drawn at each change: an activity's, or the arm's in use. */
  private followed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private materials = new Map<string, MeshStandardMaterial>();
  private root = document.createElement('div');
  /** The marked part's id once `placeMarked` has named it in this frame, for the names `place` lists. */
  private markedNamed: string | null = null;
  private width = 1;
  private height = 1;
  private disposed = false;

  /** `onDrawn` is called when parts are drawn some time after they were asked for. */
  constructor(private canvas: HTMLCanvasElement, private onDrawn: () => void) {
    this.root.className = 'measure-labels worn-labels';
    this.root.setAttribute('aria-hidden', 'true');
    // Right after the canvas, so panels and bars paint over it.
    canvas.after(this.root);
  }

  /** What is worn, or nothing; `skin` is the body's, or null while it has not arrived. The first parts are drawn at
   * once; a change to parts already drawn waits for the pose to settle, the old ones staying until then. Parts that
   * take over from ones drawn at each change, an activity's or the arm's in use, are drawn at once too: the person
   * already stands again, and a fit of the view made straight after would otherwise frame the parts being replaced, the
   * arm still out. Where that view had drawn nothing, as with the harness off, there is nothing wrong to frame and the
   * wait stays: drawn inside this call the parts would count as first appearing, and the view would turn to them. */
  set(view: WornView | null, skin: BodySkin | null): void {
    this.view = view;
    this.skin = skin;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (!view || !skin) { this.draw([]); this.builtFrom = null; return; }
    if (view.parts === this.builtFrom && skin === this.builtOn) return;
    if (!this.builtFrom || view.follow || (this.followed && !this.bounds.isEmpty())) { this.build(); return; }
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.disposed) return;
      this.build();
      this.onDrawn();
    }, SETTLE_MS);
  }

  private build(): void {
    const view = this.view!, skin = this.skin!;
    this.builtFrom = view.parts;
    this.builtOn = skin;
    this.followed = Boolean(view.follow);
    let parts: readonly WornPart[] = [];
    try {
      parts = view.parts(skin);
    } catch (error) {
      // The body is still drawn; what is worn is left out, and the console says why.
      console.error('What the person wears could not be worked out', error);
    }
    this.draw(parts);
  }

  private clear(): void {
    for (const child of this.group.children) (child as Mesh).geometry.dispose();
    this.group.clear();
  }

  private material(color: string): MeshStandardMaterial {
    let material = this.materials.get(color);
    if (!material) {
      // The shapes' triangles wind either way, so both faces are drawn and shaded flat, by the face seen. Webbing lies
      // on the skin, a millimetre or two from it: the offset keeps the skin from showing through it far from the camera.
      material = new MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.05, side: DoubleSide, flatShading: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
      this.materials.set(color, material);
    }
    return material;
  }

  private draw(parts: readonly WornPart[]): void {
    this.parts = parts;
    this.clear();
    this.bounds.makeEmpty();
    for (const name of DATA) delete this.canvas.dataset[name];
    // One mesh a colour, whatever number of parts share it.
    const byColor = new Map<string, { positions: number[]; indices: number[] }>(), marked = this.view?.marked ?? null;
    for (const part of parts) for (const { color: own, mesh } of part.shapes) {
      const color = part.id === marked?.id ? MARKED : own;
      if (!mesh.positions.every(Number.isFinite)) continue;
      const held = byColor.get(color) ?? { positions: [], indices: [] }, first = held.positions.length / 3;
      byColor.set(color, held);
      for (const value of mesh.positions) held.positions.push(value);
      for (const index of mesh.indices) held.indices.push(first + index);
    }
    for (const [color, { positions, indices }] of byColor) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
      geometry.setIndex(new BufferAttribute(new Uint32Array(indices), 1));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const mesh = new Mesh(geometry, this.material(color));
      // The parts are worked out in the world, so the matrix stays the identity.
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 2;
      this.group.add(mesh);
      this.bounds.union(geometry.boundingBox!);
    }
    this.root.replaceChildren(...parts.map(part => {
      const element = document.createElement('div');
      const isMarked = part.id === marked?.id;
      element.className = isMarked ? 'measure-label is-worn is-marked' : part.leftAsIs ? 'measure-label is-worn is-left' : 'measure-label is-worn';
      element.textContent = isMarked ? `${part.name} · ${marked!.note}` : part.leftAsIs ? `${part.name} · left where it is` : part.name;
      element.hidden = true;
      return element;
    }));
    if (!parts.length) return;
    this.canvas.dataset.wornShown = 'worn';
    this.canvas.dataset.wornParts = parts.map(part => part.id).join(' ');
    this.canvas.dataset.wornPlaces = JSON.stringify(Object.fromEntries(parts.flatMap(part => part.at ? [[part.id, part.at.map(tidy)]] : [])));
    this.canvas.dataset.wornLeft = parts.filter(part => part.leftAsIs).map(part => part.id).join(' ');
    if (marked && parts.some(part => part.id === marked.id)) this.canvas.dataset.wornMarked = marked.id;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  /** Names the marked part, the part nearest the skin, before the chips and the other names that keep clear of each
   * other, so none takes its room: over its place, or under it where over would leave the top of the view, and from
   * whichever side it is seen. Answers the box it took, for what is placed after it to keep clear of. After the view is
   * drawn, before `place`. */
  placeMarked(camera: Camera): ScreenBox[] {
    this.markedNamed = null;
    const marked = this.view?.marked?.id, i = this.parts.findIndex(part => part.id === marked);
    if (i < 0) return [];
    const element = this.root.children[i] as HTMLElement, at = this.onScreen(this.parts[i]!, camera);
    element.hidden = !at;
    if (!at) return [];
    const width = element.offsetWidth, height = element.offsetHeight;
    const top = at.y - height - GAP >= 0 ? at.y - height - GAP : at.y + GAP;
    this.markedNamed = marked!;
    element.style.left = `${at.x}px`;
    element.style.top = `${top + height}px`;
    return [{ x: at.x - width / 2, y: top, width, height }];
  }

  /** Puts each name beside its part, for the parts that face the camera, leaving out one that would cover an earlier
   * one, the parts coming in the order their names matter, or something already over the view (`taken`). The marked
   * part is named by `placeMarked`, before. After the view is drawn. */
  place(camera: Camera, taken: readonly ScreenBox[] = []): void {
    if (!this.parts.length) return;
    const looking = camera.getWorldDirection(new Vector3()), named = this.view?.named ?? false, marked = this.view?.marked?.id;
    // The view is drawn without perspective, so every part is seen from the same direction.
    const toEye = [-looking.x, -looking.y, -looking.z] as const;
    const placed: ScreenBox[] = [...taken], shown: string[] = this.markedNamed ? [this.markedNamed] : [];
    this.parts.forEach((part, i) => {
      if (part.id === marked) return;
      const element = this.root.children[i] as HTMLElement, at = named && facesEye(part.label, toEye) ? this.onScreen(part, camera) : null;
      element.hidden = !at;
      if (!at) return;
      const { x, y } = at, width = element.offsetWidth, height = element.offsetHeight;
      // Over its place, or under it where a name is already over it.
      const box = [y - height - GAP, y + GAP].map(top => ({ x: x - width / 2, y: top, width, height }))
        .find(room => !placed.some(other => room.x < other.x + other.width && room.x + width > other.x && room.y < other.y + other.height && room.y + height > other.y));
      element.hidden = !box;
      if (!box) return;
      placed.push(box);
      shown.push(part.id);
      element.style.left = `${x}px`;
      element.style.top = `${box.y + height}px`;
    });
    const names = shown.join(' '), seen = looking.x < -HEAD_ON ? 'front' : looking.x > HEAD_ON ? 'back' : 'side';
    if (this.canvas.dataset.wornNamed !== names) this.canvas.dataset.wornNamed = names;
    if (this.canvas.dataset.wornSeen !== seen) this.canvas.dataset.wornSeen = seen;
  }

  /** Where a part's name is pinned in the view's pixels, or null where that place is outside the view. */
  private onScreen(part: WornPart, camera: Camera): { x: number; y: number } | null {
    const at = new Vector3(...part.label.at).project(camera);
    if (at.z > 1 || Math.abs(at.x) > 1 || Math.abs(at.y) > 1) return null;
    return { x: (at.x + 1) * this.width / 2, y: (1 - at.y) * this.height / 2 };
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.clear();
    for (const material of this.materials.values()) material.dispose();
    this.root.remove();
  }
}
