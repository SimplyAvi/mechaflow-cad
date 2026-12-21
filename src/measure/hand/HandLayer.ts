/* The person wearing a hand assist, as the 3D view draws them: the forearm, the hand, the fingers and the thumb in
 * skin tone, the cables from the finger rings to the springs, the spring strips, the thumb strap, and for the cup grab
 * the cup and the table. Like the measured arm it is a reference, not geometry: it casts no shadow and cannot be
 * picked. The parts themselves are the assembly's solids, posed by the simulation. The labels repeat what the panel
 * and the captions say, so they are hidden from assistive technology. */
import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, Group, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial,
  Vector2, Vector3, type Camera,
} from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { AXIS_HEIGHT_MM, ovalPoint, ovalSized, type Oval } from '../armShape';
import { FINGERS, type HandModel, type PosedHand, type Segment } from './handShape';

export interface HandView {
  model: HandModel;
  /** The forearm's sections from the wrist crease toward the elbow, in arm coordinates, or null to leave the forearm to
   * the measured arm. Kept the same object while the same person is shown, so only their pose is redrawn. */
  forearm: { atMm: number; oval: Oval }[] | null;
  posed: PosedHand;
  /** Each finger's cable, a spring strip for each coil, and the thumb's strap, in the world. */
  cables: Vector3[][];
  strips: [Vector3, Vector3][];
  strap: [Vector3, Vector3] | null;
  cup: { at: Vector3; radiusMm: number; heightMm: number } | null;
  /** 1 for a solid person, less to see through them. */
  opacity: number;
  skin: string;
  labels: { text: string; at: Vector3 }[];
}

const CABLE = '#f0a800', STRIP = '#7d8894', STRAP = '#3b4350', CUP = '#e6edf3', TABLE = '#b98d62';
const AROUND = 48;

/** A tube through ovals along x: rings of points, joined, with both ends closed. `place` turns (x, u, v) into the frame. */
function tube(rings: { atMm: number; oval: Oval }[], place: (x: number, u: number, v: number) => Vector3): BufferGeometry {
  const positions: number[] = [], indices: number[] = [];
  rings.forEach(({ atMm, oval }) => {
    for (let i = 0; i < AROUND; i++) {
      const [u, v] = ovalPoint(oval, (i / AROUND) * 2 * Math.PI);
      positions.push(...place(atMm, u, v).toArray());
    }
  });
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let i = 0; i < AROUND; i++) {
      const a = r * AROUND + i, b = r * AROUND + (i + 1) % AROUND, c = a + AROUND, d = b + AROUND;
      indices.push(a, c, b, b, c, d);
    }
  }
  // The ends, closed round their middles.
  for (const [r, flip] of [[0, true], [rings.length - 1, false]] as const) {
    const middle = positions.length / 3;
    positions.push(...place(rings[r]!.atMm, 0, 0).toArray());
    for (let i = 0; i < AROUND; i++) {
      const a = r * AROUND + i, b = r * AROUND + (i + 1) % AROUND;
      indices.push(...(flip ? [middle, a, b] : [middle, b, a]));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** A bone, along -x from its joint, round at both ends. */
function bone(segment: Segment): BufferGeometry {
  const radius = (segment.widthMm + segment.depthMm) / 4;
  return new CapsuleGeometry(radius, segment.lengthMm, 6, 20)
    .rotateZ(Math.PI / 2).scale(1, segment.widthMm / 2 / radius, segment.depthMm / 2 / radius).translate(-segment.lengthMm / 2, 0, 0);
}

const bodyKey = (model: HandModel) => JSON.stringify([model.sizes, model.toThumb, model.wrist, model.palm]);

export class HandLayer {
  readonly group = new Group();
  /** The space the person and the cup take up, for fitting the view. */
  readonly bounds = new Box3();
  private view: HandView | null = null;
  /** What the body was built for: the hand's sizes and side, and the forearm. */
  private built: { key: string; forearm: HandView['forearm'] } | null = null;
  private skin = new MeshStandardMaterial({ color: '#c9916e', roughness: 0.85 });
  private body: { forearm: Mesh | null; hand: Mesh; fingers: Mesh[][]; thumb: Mesh[] } | null = null;
  /** Drawn afresh at every moment; the lines' materials and the cup and table are kept and only moved. */
  private lines: Line2[] = [];
  private cup: { mesh: Mesh; size: string } | null = null;
  private table: Mesh | null = null;
  private root = document.createElement('div');
  private width = 1;
  private height = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.root.className = 'measure-labels hand-labels';
    this.root.setAttribute('aria-hidden', 'true');
    canvas.after(this.root);
  }

  private clearBody(): void {
    this.group.traverse(object => {
      if (!(object instanceof Mesh)) return;
      object.geometry.dispose();
      if (object.material !== this.skin) (object.material as MeshStandardMaterial).dispose();
    });
    for (const line of this.lines) { line.geometry.dispose(); line.material.dispose(); }
    this.group.clear();
    this.body = null;
    this.lines = [];
    this.cup = null;
    this.table = null;
  }

  /** The line at `index`, made the first time and given new points after. */
  private line(index: number, points: Vector3[], color: string, pixels: number): void {
    let line = this.lines[index];
    if (!line) {
      const material = new LineMaterial({ color, linewidth: pixels, worldUnits: false });
      material.resolution.set(this.width, this.height);
      line = new Line2(new LineGeometry(), material);
      line.renderOrder = 5;
      this.lines[index] = line;
      this.group.add(line);
    }
    line.material.color.set(color);
    line.material.linewidth = pixels;
    // A new geometry rather than new points in the old one, whose buffers would otherwise stay on the GPU.
    line.geometry.dispose();
    line.geometry = new LineGeometry().setPositions(points.flatMap(point => point.toArray()));
    line.visible = points.length > 1;
  }

  /** The cup, standing with its base at `at`, and the table under it. */
  private placeCup(cup: NonNullable<HandView['cup']>): void {
    const { radiusMm: r, heightMm: h, at } = cup, size = `${r} ${h}`;
    if (this.cup?.size !== size) {
      if (this.cup) { this.group.remove(this.cup.mesh); this.cup.mesh.geometry.dispose(); (this.cup.mesh.material as MeshStandardMaterial).dispose(); }
      const profile = [[0, 0], [r, 0], [r, h], [r - 2.5, h], [r - 2.5, 6], [0, 6]].map(([x, y]) => new Vector2(x, y));
      const mesh = new Mesh(new LatheGeometry(profile, 48).rotateX(Math.PI / 2), new MeshStandardMaterial({ color: CUP, roughness: 0.35, metalness: 0.05 }));
      this.group.add(mesh);
      this.cup = { mesh, size };
    }
    this.cup.mesh.position.copy(at);
    this.cup.mesh.visible = true;
    if (!this.table) {
      this.table = new Mesh(new BoxGeometry(520, 420, 12).translate(90, 0, -6), new MeshStandardMaterial({ color: TABLE, roughness: 0.8 }));
      this.group.add(this.table);
    }
    this.table.position.set(at.x, at.y, 0);
    this.table.visible = true;
  }

  private build(view: HandView): void {
    this.clearBody();
    const { model } = view, ulnar = -model.toThumb;
    const mesh = (geometry: BufferGeometry) => {
      const item = new Mesh(geometry, this.skin);
      item.matrixAutoUpdate = false;
      item.renderOrder = 2;
      this.group.add(item);
      return item;
    };
    const place = (x: number, u: number, v: number) => new Vector3(x, ulnar * u, AXIS_HEIGHT_MM + v);
    const forearm = view.forearm && mesh(tube(view.forearm, place));
    // The hand from the wrist crease to the knuckles, the wrist's section growing into the palm's.
    const { knuckleX, widthMm, depthMm } = model.palm;
    const rings = Array.from({ length: 9 }, (_, i) => {
      const share = i / 8;
      const width = model.wrist.widthMm + (widthMm - model.wrist.widthMm) * Math.min(1, share * 1.6);
      const depth = model.wrist.depthMm + (depthMm - model.wrist.depthMm) * share;
      return { atMm: knuckleX * share - (i === 0 ? -2 : 0), oval: ovalSized(width, depth) };
    });
    const hand = mesh(tube(rings, place));
    const fingers = FINGERS.map(finger => model.fingers[finger].segments.map(segment => mesh(bone(segment))));
    const thumb = model.thumb.segments.map(segment => mesh(bone(segment)));
    this.body = { forearm, hand, fingers, thumb };
    this.built = { key: bodyKey(model), forearm: view.forearm };
  }

  set(view: HandView | null): void {
    this.view = view;
    this.bounds.makeEmpty();
    if (!view) {
      this.clearBody();
      this.built = null;
      this.root.replaceChildren();
      delete this.canvas.dataset.handShown;
      return;
    }
    if (!this.built || this.built.key !== bodyKey(view.model) || this.built.forearm !== view.forearm) this.build(view);

    this.skin.color.set(view.skin);
    // See-through, only the nearest skin is drawn, so where the bones overlap at a joint it is not darker.
    this.skin.transparent = view.opacity < 1;
    this.skin.opacity = view.opacity;
    this.skin.needsUpdate = true;
    const { posed } = view, body = this.body!;
    const pose = (item: Mesh, frame: Matrix4) => { item.matrix.copy(frame); item.matrixWorldNeedsUpdate = true; };
    if (body.forearm) pose(body.forearm, posed.forearm);
    pose(body.hand, posed.hand);
    FINGERS.forEach((finger, i) => body.fingers[i]!.forEach((item, bone) => pose(item, posed.fingers[finger][bone]!)));
    body.thumb.forEach((item, bone) => pose(item, posed.thumb[bone]!));

    const drawn: [Vector3[], string, number][] = [
      ...view.cables.map(cable => [cable, CABLE, 3] as [Vector3[], string, number]),
      ...view.strips.map(strip => [strip, STRIP, 2.5] as [Vector3[], string, number]),
      ...(view.strap ? [[view.strap, STRAP, 6] as [Vector3[], string, number]] : []),
    ];
    drawn.forEach(([points, color, pixels], i) => this.line(i, points, color, pixels));
    for (const line of this.lines.slice(drawn.length)) line.visible = false;
    if (view.cup) this.placeCup(view.cup);
    else for (const item of [this.cup?.mesh, this.table]) if (item) item.visible = false;
    this.group.updateMatrixWorld(true);
    for (const child of this.group.children) if (child.visible && child !== this.table) this.bounds.expandByObject(child);
    this.canvas.dataset.handShown = view.forearm ? 'person' : 'hand';

    this.root.replaceChildren(...view.labels.map(label => {
      const element = document.createElement('div');
      element.className = 'measure-label is-hand';
      element.textContent = label.text;
      return element;
    }));
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    for (const line of this.lines) line.material.resolution.set(width, height);
  }

  /** Puts each label beside what it names, leaving out one that would cover another. After the view is drawn. */
  place(camera: Camera): void {
    if (!this.view) return;
    const placed: { x: number; y: number; width: number; height: number }[] = [];
    this.view.labels.forEach((label, i) => {
      const element = this.root.children[i] as HTMLElement;
      const at = label.at.clone().project(camera);
      const x = (at.x + 1) * this.width / 2, y = (1 - at.y) * this.height / 2;
      element.hidden = false;
      const width = element.offsetWidth, height = element.offsetHeight;
      const box = { x: x - width / 2, y: y - height - 6, width, height };
      element.hidden = at.z > 1 || placed.some(other => box.x < other.x + other.width && box.x + width > other.x && box.y < other.y + other.height && box.y + height > other.y);
      if (element.hidden) return;
      placed.push(box);
      element.style.left = `${x}px`;
      element.style.top = `${y - 6}px`;
    });
  }

  dispose(): void {
    this.clearBody();
    this.skin.dispose();
    this.root.remove();
  }
}
