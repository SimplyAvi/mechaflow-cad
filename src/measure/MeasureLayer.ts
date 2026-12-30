/* The measured arm as the 3D view draws it: a see-through skin between the first and last reading,
 * an outline at each reading, and the marked points. It is a reference, not geometry: it casts no
 * shadow, cannot be picked and writes no depth, so whatever is designed around it shows through.
 * The Measure panel says the same in words, so the labels are hidden from assistive technology. */
import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3, type Camera } from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { dot, draw } from '../precision/markers';
import type { MeasureView } from './view';

const SKIN = '#c9916e', EDGE = '#8a5a3d', FOCUS = '#225f9f', BONY = '#263444', SORE = '#c32a1b';
/** A marked point's size on screen, in pixels. */
const MARK_PIXELS = 10;

export class MeasureLayer {
  readonly group = new Group();
  /** The space the arm takes up, for fitting the view. */
  readonly bounds = new Box3();
  private view: MeasureView | null = null;
  private markers: Group[] = [];
  private lines: LineMaterial[] = [];
  private root = document.createElement('div');
  private width = 1;
  private height = 1;

  /** Worn on the lifelike body: from the arm coordinates the arm is drawn in to the body's forearm. */
  private worn: Matrix4 | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.group.matrixAutoUpdate = false;
    this.root.className = 'measure-labels';
    this.root.setAttribute('aria-hidden', 'true');
    canvas.after(this.root);
  }

  private clear(): void {
    this.group.traverse(object => {
      const mesh = object as Mesh;
      mesh.geometry?.dispose();
      (mesh.material as MeshStandardMaterial | undefined)?.dispose?.();
    });
    this.group.clear();
    this.markers = [];
    this.lines = [];
    this.bounds.makeEmpty();
  }

  /** Draws the measured arm on the lifelike body's forearm, or where its arm coordinates are. On the body a skin is
   * already there (the lifelike forearm fitted to the same readings, or the body's own forearm where no hand is drawn),
   * so only the outlines, marks and names are drawn, over it. */
  setFrame(frame: Matrix4 | null): void {
    this.worn = frame;
    this.group.matrix.copy(frame ?? new Matrix4());
    this.group.matrixWorldNeedsUpdate = true;
    this.set(this.view);
  }

  set(view: MeasureView | null): void {
    this.clear();
    this.view = view;
    this.root.replaceChildren();
    delete this.canvas.dataset.measuredSections;
    if (!view) return;
    this.canvas.dataset.measuredSections = String(view.sections.length);
    if (view.surface && !this.worn) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(view.surface.positions, 3));
      geometry.setAttribute('normal', new BufferAttribute(view.surface.normals, 3));
      geometry.setIndex(view.surface.indices);
      const skin = new Mesh(geometry, new MeshStandardMaterial({ color: SKIN, transparent: true, opacity: 0.38, depthWrite: false, side: DoubleSide, roughness: 0.9 }));
      // After the solids, so parts designed inside or round the arm are seen through it.
      skin.renderOrder = 2;
      this.group.add(skin);
    }
    for (const section of view.sections) {
      const material = new LineMaterial({ color: section.focused ? FOCUS : EDGE, linewidth: section.focused ? 4 : 1.6, transparent: true, depthWrite: false, depthTest: !this.worn });
      material.resolution.set(this.width, this.height);
      const line = new Line2(new LineGeometry().setPositions(section.line.flatMap(point => [...point])), material);
      line.renderOrder = section.focused ? 4 : 3;
      this.lines.push(material);
      this.group.add(line);
    }
    this.markers = view.marks.map(mark => {
      const group = draw([dot(new Vector3(), 0.5)], mark.sore ? SORE : BONY);
      group.position.set(...mark.at);
      return group;
    });
    if (this.markers.length) this.group.add(...this.markers);
    if (view.bounds) this.bounds.set(new Vector3(...view.bounds[0]), new Vector3(...view.bounds[1])).applyMatrix4(this.group.matrix);
    this.root.replaceChildren(...view.labels.map(label => {
      const element = document.createElement('div');
      element.className = `measure-label is-${label.tone}`;
      element.textContent = label.text;
      return element;
    }));
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    for (const material of this.lines) material.resolution.set(width, height);
  }

  /** Keeps the marked points the same size on screen. Before the view is drawn. */
  scale(millimetresPerPixel: number): void {
    for (const item of this.markers) item.scale.setScalar(millimetresPerPixel * MARK_PIXELS);
  }

  /** Puts each distance above its section and each point's name under its mark, leaving out one that
   * would cover an earlier one or something already over the view (`taken`). After the view is drawn. Answers the boxes
   * they took, for names drawn after them. */
  place(camera: Camera, taken: readonly { x: number; y: number; width: number; height: number }[] = []): { x: number; y: number; width: number; height: number }[] {
    if (!this.view) return [];
    const placed: { x: number; y: number; width: number; height: number }[] = [...taken];
    // The row in hand is placed first, so no other of the arm's names leaves it out.
    const order = this.view.labels.map((label, i) => ({ label, i })).sort((a, b) => Number(b.label.tone === 'focused') - Number(a.label.tone === 'focused'));
    for (const { label, i } of order) {
      const element = this.root.children[i] as HTMLElement;
      const at = new Vector3(...label.at).applyMatrix4(this.group.matrix).project(camera);
      // Names go under, so they do not fight the distances over the tops of the sections.
      const under = label.tone === 'point' || label.tone === 'sore';
      const x = (at.x + 1) * this.width / 2, y = (1 - at.y) * this.height / 2 + (under ? 8 : -4);
      element.hidden = false;
      const width = element.offsetWidth, height = element.offsetHeight;
      const box = { x: x - width / 2, y: under ? y : y - height, width, height };
      element.hidden = placed.some(other => box.x < other.x + other.width && box.x + width > other.x && box.y < other.y + other.height && box.y + height > other.y);
      if (element.hidden) continue;
      placed.push(box);
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
    }
    return placed.slice(taken.length);
  }

  dispose(): void {
    this.clear();
    this.root.remove();
  }
}
