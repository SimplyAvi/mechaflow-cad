/* The wearer of the hip assist as the 3D view draws them: the lifelike body at their height and weight, posed by the
 * scenario playing, with the suit on it (worn.ts) and the chair or the stair. Each cord is coloured by what it is doing:
 * grey loose, amber pulling and brighter the harder, blue in Steady, dashed where it is let go and red where a link
 * opened. Like the hand assist's person it is a reference, not geometry: it casts no shadow and cannot be picked. The
 * labels repeat what the tablet says, so they are hidden from assistive technology. Until the body has loaded nothing is
 * drawn, as the suit alone would hang in the air. On a chair the flesh is pressed onto the seat (seat.ts), and the canvas
 * says how deep the seat pressed and how far the skin drawn is still under its top, in millimetres. */
import { Box3, BoxGeometry, BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, Vector3, type Camera } from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { bodyFrames, fitBody, loadBodySkin, poseBody, type BodySize, type BodySkin, type FittedBody } from '../../body/lifelike/body';
import { pressOntoSeat, sunkInto } from '../../body/lifelike/seat';
import type { CordState } from './suit';
import { feetOf, soleAbove, type WornKind, type WornSuit } from './worn';

export interface HipsView {
  size: BodySize;
  suit: WornSuit;
  /** 1 for a solid wearer, less to see the cords behind them. */
  opacity: number;
}

const STRAP = '#3b4350', PANEL = '#56606c', FRAME = '#8a96a3', PART = '#2b323c', CHAIR = '#b98d62', STAIR = '#a59d92', SKIN = '#c9916e';
const CORD: Readonly<Record<CordState, string>> = { loose: '#9aa7b4', pulling: '#f0a800', steady: '#2f8fd8', released: '#9aa7b4', open: '#e5484d', snapped: '#e5484d' };
const WIDTH: Readonly<Record<WornKind, number>> = { strap: 6, panel: 11, frame: 5, cord: 3, cable: 3 };
/** An arm module's cables, and a stop the wearer or a helper presses. */
const CABLE = '#1c6dd0', STOP = '#d62828';
/** A cord pulling this hard, N, is drawn at its widest. */
const FULL_PULL_N = 160;

/** Whether the wearer's lifelike body is drawn: its skin loading, drawn, or not loaded. */
export type HipsBody = 'loading' | 'shown' | 'failed';
const sizeKey = (size: BodySize) => `${size.heightMm} ${size.massKg}`;

export class HipsLayer {
  readonly group = new Group();
  /** The space the wearer and the chair take up, for fitting the view. */
  readonly bounds = new Box3();
  private view: HipsView | null = null;
  private skin: BodySkin | null = null;
  private loading = false;
  /** The wearer whose body last failed to load: it is tried again when a wearer is next shown, not at each frame. */
  private failedFor: string | null = null;
  private reported: HipsBody | null = null;
  private body: { key: string; fitted: FittedBody; positions: Float32Array; mesh: Mesh; feet: [number[], number[]] } | null = null;
  private skinMaterial = new MeshStandardMaterial({ color: SKIN, roughness: 0.75 });
  private boxMaterials = { part: new MeshStandardMaterial({ color: PART, roughness: 0.5 }), chair: new MeshStandardMaterial({ color: CHAIR, roughness: 0.8 }), stair: new MeshStandardMaterial({ color: STAIR, roughness: 0.9 }), stop: new MeshStandardMaterial({ color: STOP, roughness: 0.5 }) };
  private lines: Line2[] = [];
  private boxes = new Map<string, Mesh>();
  /** A material for each colour a box has of its own: few, as a light has three. */
  private coloured = new Map<string, MeshStandardMaterial>();
  private disposed = false;
  private root = document.createElement('div');
  private width = 1;
  private height = 1;

  /** `redraw` asks the view to draw again: the skin arrives after the view that asked for it was drawn. `onBody` hears
   * whether the body is drawn, each time that changes. */
  constructor(private canvas: HTMLCanvasElement, private redraw: () => void, private onBody: (state: HipsBody) => void = () => {}) {
    this.root.className = 'measure-labels hips-labels';
    this.root.setAttribute('aria-hidden', 'true');
    canvas.after(this.root);
  }

  private report(state: HipsBody): void {
    if (state === this.reported) return;
    this.reported = state;
    this.onBody(state);
  }

  /** The body's skin is fetched the first time a wearer is shown, not with every view. */
  private load(key: string): void {
    if (this.loading || this.failedFor === key) return;
    this.loading = true;
    this.report('loading');
    loadBodySkin().then(skin => {
      this.loading = false;
      if (this.disposed) return;
      this.skin = skin;
      this.set(this.view);
      this.redraw();
    }, error => {
      this.loading = false;
      if (this.disposed) return;
      console.error('The lifelike body did not load', error);
      this.failedFor = key;
      this.set(this.view);
      this.redraw();
    });
  }

  private seated(on: { pressMm: number; inMm: number } | null): void {
    if (!on) {
      delete this.canvas.dataset.hipsSeatPress;
      delete this.canvas.dataset.hipsInSeat;
      return;
    }
    this.canvas.dataset.hipsSeatPress = on.pressMm.toFixed(1);
    this.canvas.dataset.hipsInSeat = on.inMm.toFixed(1);
  }

  private clear(): void {
    this.body?.mesh.geometry.dispose();
    for (const line of this.lines) { line.geometry.dispose(); line.material.dispose(); }
    for (const box of this.boxes.values()) box.geometry.dispose();
    this.group.clear();
    this.body = null;
    this.lines = [];
    this.boxes.clear();
  }

  private line(index: number, points: Vector3[], color: string, pixels: number, dashed: boolean): void {
    let line = this.lines[index];
    if (!line) {
      line = new Line2(new LineGeometry(), new LineMaterial({ color, linewidth: pixels, worldUnits: false }));
      line.material.resolution.set(this.width, this.height);
      line.renderOrder = 5;
      this.lines[index] = line;
      this.group.add(line);
    }
    line.material.color.set(color);
    line.material.linewidth = pixels;
    line.material.dashed = dashed;
    line.material.dashSize = 12;
    line.material.gapSize = 8;
    // A new geometry rather than new points in the old one, whose buffers would otherwise stay on the GPU.
    line.geometry.dispose();
    line.geometry = new LineGeometry().setPositions(points.flatMap(point => point.toArray()));
    if (dashed) line.computeLineDistances();
    line.visible = points.length > 1;
  }

  private colouredMaterial(color: string): MeshStandardMaterial {
    let material = this.coloured.get(color);
    if (!material) {
      // Lit from within as well as by the room, so a light reads as its colour from the side the room's light misses.
      material = new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, roughness: 0.4 });
      this.coloured.set(color, material);
    }
    return material;
  }

  private fit(size: BodySize, skin: BodySkin): void {
    const key = sizeKey(size);
    if (this.body?.key === key) return;
    this.body?.mesh.geometry.dispose();
    if (this.body) this.group.remove(this.body.mesh);
    const fitted = fitBody(skin, size);
    const geometry = new BufferGeometry();
    const positions = new Float32Array(fitted.vertexCount * 3);
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setIndex(new BufferAttribute(fitted.indices, 1));
    const mesh = new Mesh(geometry, this.skinMaterial);
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    this.group.add(mesh);
    this.body = { key, fitted, positions, mesh, feet: feetOf(fitted) };
  }

  set(view: HipsView | null): void {
    this.view = view;
    this.bounds.makeEmpty();
    if (!view) {
      this.clear();
      this.root.replaceChildren();
      delete this.canvas.dataset.hipsShown;
      delete this.canvas.dataset.hipsSoles;
      delete this.canvas.dataset.hipsMarks;
      delete this.canvas.dataset.hipsLight;
      this.seated(null);
      this.failedFor = null;
      return;
    }
    if (this.skin) this.fit(view.size, this.skin);
    else this.load(sizeKey(view.size));
    const body = this.body;
    if (!body) {
      for (const line of this.lines) line.visible = false;
      for (const mesh of this.boxes.values()) mesh.visible = false;
      this.root.replaceChildren();
      const failed = this.failedFor === sizeKey(view.size);
      this.canvas.dataset.hipsShown = failed ? 'failed' : 'loading';
      delete this.canvas.dataset.hipsSoles;
      this.seated(null);
      this.report(failed ? 'failed' : 'loading');
      return;
    }
    this.report('shown');
    this.skinMaterial.transparent = view.opacity < 1;
    this.skinMaterial.opacity = view.opacity;
    this.skinMaterial.depthWrite = view.opacity >= 1;
    this.skinMaterial.needsUpdate = true;
    poseBody(body.fitted, bodyFrames(body.fitted, view.suit.pose), body.positions, {}, view.suit.toes);
    // Before the normals are worked out, so the light falls on the skin as it lies on the seat.
    const seat = view.suit.seat;
    if (seat) {
      const pressMm = pressOntoSeat(body.fitted, body.positions, seat).deepestMm;
      this.seated({ pressMm, inMm: sunkInto(body.positions, body.fitted.indices, seat) });
    } else this.seated(null);
    const geometry = body.mesh.geometry;
    geometry.getAttribute('position').needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.boundingSphere = null;
    this.bounds.union(geometry.boundingBox!);

    view.suit.lines.forEach((item, i) => {
      const color = item.kind === 'cord' ? CORD[item.state ?? 'loose'] : item.kind === 'cable' ? CABLE : item.kind === 'strap' ? STRAP : item.kind === 'panel' ? PANEL : FRAME;
      const pixels = item.kind === 'cord' ? WIDTH.cord + 3 * Math.min(1, (item.pullN ?? 0) / FULL_PULL_N) : WIDTH[item.kind];
      this.line(i, item.points.map(point => new Vector3(...point)), color, pixels, item.state === 'released');
    });
    for (const line of this.lines.slice(view.suit.lines.length)) line.visible = false;

    const seen = new Set<string>();
    for (const box of view.suit.boxes) {
      seen.add(box.id);
      const size = box.sizeMm.join(' ');
      let mesh = this.boxes.get(box.id);
      if (!mesh || mesh.userData.size !== size) {
        if (mesh) { this.group.remove(mesh); mesh.geometry.dispose(); }
        mesh = new Mesh(new BoxGeometry(...box.sizeMm), this.boxMaterials[box.kind]);
        mesh.userData.size = size;
        this.boxes.set(box.id, mesh);
        this.group.add(mesh);
      }
      mesh.material = box.color ? this.colouredMaterial(box.color) : this.boxMaterials[box.kind];
      mesh.position.set(...box.at);
      mesh.visible = true;
    }
    for (const [id, mesh] of this.boxes) if (!seen.has(id)) mesh.visible = false;
    this.group.updateMatrixWorld(true);
    for (const mesh of this.boxes.values()) if (mesh.visible) this.bounds.expandByObject(mesh);
    for (const item of view.suit.lines) for (const point of item.points) this.bounds.expandByPoint(new Vector3(...point));
    this.canvas.dataset.hipsShown = 'wearer';
    // Rounded before it is written, so a sole a hair under its step reads 0.0 and not -0.0.
    this.canvas.dataset.hipsSoles = body.feet.map(foot => (Math.round(soleAbove(body.positions, foot, view.suit.boxes) * 10) / 10).toFixed(1)).join(' ');

    // The same elements are kept from view to view, so a label stays where it was placed until the next draw moves it.
    // The labels come first, then each numbered mark.
    const labels = view.suit.labels, marks = view.suit.marks ?? [], count = labels.length + marks.length;
    while (this.root.children.length > count) this.root.lastElementChild!.remove();
    while (this.root.children.length < count) this.root.append(document.createElement('div'));
    labels.forEach((label, i) => {
      const element = this.root.children[i] as HTMLElement;
      element.className = 'measure-label is-hand';
      delete element.dataset.state;
      delete element.dataset.selected;
      if (element.textContent !== label.text) element.textContent = label.text;
    });
    marks.forEach((mark, i) => {
      const element = this.root.children[labels.length + i] as HTMLElement;
      element.className = 'suit-mark';
      element.dataset.state = mark.state;
      if (mark.selected) element.dataset.selected = 'true';
      else delete element.dataset.selected;
      element.hidden = false;
      if (element.textContent !== String(mark.number)) element.textContent = String(mark.number);
    });
    this.canvas.dataset.hipsMarks = marks.map(mark => `${mark.number}:${mark.state}`).join(' ');
    if (view.suit.light) this.canvas.dataset.hipsLight = view.suit.light;
    else delete this.canvas.dataset.hipsLight;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    for (const line of this.lines) line.material.resolution.set(width, height);
  }

  /** Puts each label beside what it names, leaving out one that would cover another. After the view is drawn. */
  place(camera: Camera): void {
    if (!this.view || !this.body) return;
    const placed: { x: number; y: number; width: number; height: number }[] = [];
    this.view.suit.labels.forEach((label, i) => {
      const element = this.root.children[i] as HTMLElement;
      const at = new Vector3(...label.at).project(camera);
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
    // A mark sits on its place, whatever is beside it: its number is how the list is read against the body.
    const labelled = this.view.suit.labels.length;
    (this.view.suit.marks ?? []).forEach((mark, i) => {
      const element = this.root.children[labelled + i] as HTMLElement;
      const at = new Vector3(...mark.at).project(camera);
      element.hidden = at.z > 1;
      element.style.left = `${(at.x + 1) * this.width / 2}px`;
      element.style.top = `${(1 - at.y) * this.height / 2}px`;
    });
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
    this.skinMaterial.dispose();
    this.boxMaterials.part.dispose();
    this.boxMaterials.chair.dispose();
    this.boxMaterials.stair.dispose();
    this.boxMaterials.stop.dispose();
    for (const material of this.coloured.values()) material.dispose();
    this.root.remove();
  }
}
