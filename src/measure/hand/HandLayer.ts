/* The person wearing a hand assist, as the 3D view draws them: a skinned forearm and hand over MyoHand's bones (see
 * lifelike.ts), the cables from the finger rings to the springs, the spring strips, the thumb strap, and for the cup
 * grab the cup and the table. Like the measured arm it is a reference, not geometry: it casts no shadow and cannot be
 * picked. The parts themselves are the assembly's solids, posed by the simulation. The labels repeat what the panel
 * and the captions say, so they are hidden from assistive technology. */
import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, Group, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  Vector2, Vector3, type Camera,
} from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import type { Oval } from '../armShape';
import { at, FINGERS, fingertip, type HandModel, type PosedHand } from './handShape';
import { fitBody, groupFrames, loadHandAssets, poseSkin, type FittedBody, type HandAssets } from './lifelike';

export interface HandView {
  model: HandModel;
  /** The forearm's sections from the wrist crease toward the elbow, in arm coordinates, or null to leave the forearm to
   * the measured arm. The skin is fitted again only when they or the hand's sizes change, so only the pose is redrawn. */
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
  /** Draw the skin see-through over the bones. */
  showBones: boolean;
  /** Each label at what it names, and, for one on the back of the arm, the way that side faces: seen from the other
   * side, through the arm, it would seem to name what is there, so it is left out. */
  labels: { text: string; at: Vector3; facing?: Vector3 }[];
}

const CABLE = '#f0a800', STRIP = '#7d8894', STRAP = '#3b4350', CUP = '#e6edf3', TABLE = '#b98d62', BONE = '#ece4d0';
/** A label on a side whose facing leans this far from the camera, as a cosine, is on the far side of the arm. */
const FACING_AWAY = 0.2;
/** How see-through the skin is over the bones. */
const BONES_SHOWN_OPACITY = 0.3;
/** Fingernails, creases and knuckle wrinkles are the skin's colour times these, at their strongest. */
const NAIL_TINT = [1.1, 1.02, 1.08], CREASE_TINT = [0.7, 0.62, 0.6];

/** Each vertex's colour: white, tinted where a nail or a crease is, to multiply the skin's. */
function skinColors(body: FittedBody): Float32Array {
  const colors = new Float32Array(body.vertexCount * 3);
  for (let i = 0; i < body.vertexCount; i++) {
    const nail = body.nail[i]! / 255, crease = body.crease[i]! / 255;
    for (let k = 0; k < 3; k++) colors[i * 3 + k] = (1 + (NAIL_TINT[k]! - 1) * nail) * (1 + (CREASE_TINT[k]! - 1) * crease);
  }
  return colors;
}

const bodyKey = (model: HandModel) => JSON.stringify([model.sizes, model.toThumb, model.wrist, model.palm]);

export class HandLayer {
  readonly group = new Group();
  /** The space the person and the cup take up, for fitting the view. */
  readonly bounds = new Box3();
  private view: HandView | null = null;
  /** What the body was built for: the hand's sizes and side, and the forearm's sections. */
  private built: { key: string; forearm: string } | null = null;
  private skin = new MeshStandardMaterial({ color: '#c9916e', roughness: 0.78, vertexColors: true });
  private boneMaterial = new MeshStandardMaterial({ color: BONE, roughness: 0.55 });
  /** Writes the skin's depth and nothing else, so a see-through skin shows only its nearest surface. */
  private depthOnly = new MeshBasicMaterial({ colorWrite: false });
  private assets: HandAssets | null = null;
  private body: { fitted: FittedBody; positions: Float32Array; skin: Mesh; nearest: Mesh; bones: Mesh[] } | null = null;
  private disposed = false;
  /** Drawn afresh at every moment; the lines' materials and the cup and table are kept and only moved. */
  private lines: Line2[] = [];
  private cup: { mesh: Mesh; size: string } | null = null;
  private table: Mesh | null = null;
  private root = document.createElement('div');
  private width = 1;
  private height = 1;

  constructor(private canvas: HTMLCanvasElement) {
    // The hand is drawn in arm coordinates; worn on the lifelike body, the group's matrix takes them to the body's wrist.
    this.group.matrixAutoUpdate = false;
    this.root.className = 'measure-labels hand-labels';
    this.root.setAttribute('aria-hidden', 'true');
    canvas.after(this.root);
    loadHandAssets().then(assets => {
      if (this.disposed) return;
      this.assets = assets;
      this.set(this.view);
    }, error => {
      console.error('The hand assets did not load', error);
      this.canvas.dataset.handShown = 'failed';
    });
  }

  private clearBody(): void {
    this.group.traverse(object => {
      if (!(object instanceof Mesh)) return;
      object.geometry.dispose();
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

  private build(view: HandView, assets: HandAssets): void {
    this.clearBody();
    const fitted = fitBody(assets, view.model, view.forearm);
    const geometry = new BufferGeometry();
    const positions = new Float32Array(fitted.vertexCount * 3);
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('color', new BufferAttribute(skinColors(fitted), 3));
    geometry.setIndex(new BufferAttribute(fitted.indices, 1));
    const skin = new Mesh(geometry, this.skin), nearest = new Mesh(geometry, this.depthOnly);
    skin.renderOrder = 2;
    // After the lines (5), so cables, strips and straps behind the skin still show through it.
    nearest.renderOrder = 6;
    for (const mesh of [skin, nearest]) { mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; this.group.add(mesh); }
    const bones = fitted.bones.map(bone => {
      const boneGeometry = new BufferGeometry();
      boneGeometry.setAttribute('position', new BufferAttribute(bone.local, 3));
      boneGeometry.setIndex(new BufferAttribute(bone.indices, 1));
      boneGeometry.computeVertexNormals();
      const mesh = new Mesh(boneGeometry, this.boneMaterial);
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.name = bone.name;
      this.group.add(mesh);
      return mesh;
    });
    this.body = { fitted, positions, skin, nearest, bones };
    this.built = { key: bodyKey(view.model), forearm: JSON.stringify(view.forearm) };
  }

  /** Where the arm coordinates the hand is drawn in are in the world: at the lifelike body's wrist, or where they are.
   * It takes effect with the next `set`. */
  setFrame(frame: Matrix4 | null): void {
    this.group.matrix.copy(frame ?? new Matrix4());
    this.group.matrixWorldNeedsUpdate = true;
    if (frame) this.canvas.dataset.handWorn = 'wrist';
    else delete this.canvas.dataset.handWorn;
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
    if (this.assets && (!this.built || this.built.key !== bodyKey(view.model) || this.built.forearm !== JSON.stringify(view.forearm))) this.build(view, this.assets);

    const body = this.body;
    if (body) {
      this.skin.color.set(view.skin);
      // Over the bones the skin is plainly see-through. Beside a design it is too, but only its nearest surface is
      // drawn, so where the skin folds over itself at a joint it is not darker.
      const opacity = view.showBones ? Math.min(view.opacity, BONES_SHOWN_OPACITY) : view.opacity;
      this.skin.transparent = opacity < 1;
      this.skin.opacity = opacity;
      this.skin.depthWrite = opacity >= 1;
      this.skin.needsUpdate = true;
      body.nearest.visible = opacity < 1 && !view.showBones;
      // With no forearm the forearm's points are all on the crease plane, so its bones would draw as a flat plate.
      body.bones.forEach((mesh, i) => { mesh.visible = view.showBones && (view.forearm !== null || body.fitted.bones[i]!.group !== 0); });
      const frames = groupFrames(view.posed);
      poseSkin(body.fitted, frames, body.positions);
      const geometry = body.skin.geometry;
      geometry.getAttribute('position').needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.boundingBox = null;
      geometry.boundingSphere = null;
      body.bones.forEach((mesh, i) => {
        mesh.matrix.copy(frames[body.fitted.bones[i]!.group]!);
        mesh.matrixWorldNeedsUpdate = true;
      });
    }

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
    // Until the assets are in, the view is fitted to the hand's reach: the forearm's end, the knuckles and the tips.
    if (!body) {
      const { model, posed } = view;
      for (const finger of FINGERS) this.bounds.expandByPoint(fingertip(model, posed, finger));
      this.bounds.expandByPoint(at(posed.hand, model.palm.knuckleX)).expandByPoint(at(posed.forearm, view.forearm ? view.forearm.at(-1)!.atMm : 0));
      this.bounds.applyMatrix4(this.group.matrix);
    }
    if (body) this.canvas.dataset.handShown = view.forearm ? 'person' : 'hand';
    else delete this.canvas.dataset.handShown;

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

  /** Puts each label beside what it names, leaving out one that would cover another or something already over the
   * view (`taken`). After the view is drawn. Answers the boxes they took, for names drawn after them. */
  place(camera: Camera, taken: readonly { x: number; y: number; width: number; height: number }[] = []): { x: number; y: number; width: number; height: number }[] {
    if (!this.view) return [];
    const placed: { x: number; y: number; width: number; height: number }[] = [...taken];
    const looking = camera.getWorldDirection(new Vector3());
    this.view.labels.forEach((label, i) => {
      const element = this.root.children[i] as HTMLElement;
      const at = label.at.clone().applyMatrix4(this.group.matrix).project(camera);
      const x = (at.x + 1) * this.width / 2, y = (1 - at.y) * this.height / 2;
      element.hidden = false;
      const width = element.offsetWidth, height = element.offsetHeight;
      const box = { x: x - width / 2, y: y - height - 6, width, height };
      // Edge on, a side's label still sits on the outline it names; past that it is seen through the arm.
      const away = label.facing !== undefined && label.facing.clone().transformDirection(this.group.matrix).dot(looking) > FACING_AWAY;
      element.hidden = at.z > 1 || away || placed.some(other => box.x < other.x + other.width && box.x + width > other.x && box.y < other.y + other.height && box.y + height > other.y);
      if (element.hidden) return;
      placed.push(box);
      element.style.left = `${x}px`;
      element.style.top = `${y - 6}px`;
    });
    return placed.slice(taken.length);
  }

  dispose(): void {
    this.disposed = true;
    this.clearBody();
    this.skin.dispose();
    this.boneMaterial.dispose();
    this.depthOnly.dispose();
    this.root.remove();
  }
}
