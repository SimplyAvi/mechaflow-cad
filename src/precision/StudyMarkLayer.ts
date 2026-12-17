import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, Quaternion, Vector3, type Object3D, type OrthographicCamera,
} from 'three';
import type { StudyMark } from '../solver/studyMarks';
import { heldMarker, loadArrowMarker } from './markers';

/* What a study holds and loads, drawn on the part it belongs to: an arrow for every load,
 * with its value and direction beside it, gravity included, and a mark on every held face.
 * The marks are children of the part, so they follow the component's pose. The words are
 * HTML over the canvas, hidden from assistive technology because the study panel says the
 * same in its list of fixtures and loads. */

/** Dark arrows with a white edge read on the blue solid and on every result color. */
const LOAD = '#17202b';
const HELD = '#0b6e63';
const ARROW_PIXELS = 70;
const HELD_PIXELS = 30;

interface Placed {
  group: Group;
  label: HTMLElement;
  /** The point the label sits at, in the part's axes, for a unit scale. */
  anchor: (scale: number) => Vector3;
  /** Where the group sits, in the part's axes, for a scale. */
  position: (scale: number) => Vector3;
  pixels: number;
}

export class StudyMarkLayer {
  private root = document.createElement('div');
  private placed: Placed[] = [];
  private tints: Mesh[] = [];

  constructor(private parent: HTMLElement) {
    this.root.className = 'study-marks';
    this.root.setAttribute('aria-hidden', 'true');
    parent.append(this.root);
  }

  /** Draw `marks` on `part`, or nothing for none. A tint on a held face would change the
   * colors of a result drawn there, so it is only drawn when no result is. */
  show(part: Object3D | undefined, marks: StudyMark[], tint: boolean): void {
    this.clear();
    if (!part) return;
    for (const mark of marks) {
      const origin = new Vector3(...mark.origin);
      const label = document.createElement('div');
      label.className = `study-mark-label is-${mark.kind}`;
      label.textContent = mark.text;
      this.root.append(label);
      if (mark.kind === 'fixture') {
        const group = heldMarker(HELD);
        // The hatching goes into the part: +Z is the face's outward normal.
        if (mark.normal) group.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...mark.normal));
        part.add(group);
        this.placed.push({ group, label, pixels: HELD_PIXELS, position: () => origin, anchor: () => origin });
        if (tint) this.tint(part, mark.triangles);
        continue;
      }
      const direction = new Vector3(...mark.direction);
      const group = loadArrowMarker(mark.kind, LOAD);
      group.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), direction));
      // A force that presses into its face ends on it; one that pulls or slides starts on it.
      const into = mark.kind === 'force' && mark.normal !== null && direction.dot(new Vector3(...mark.normal)) < -0.2;
      const length = (scale: number) => direction.clone().multiplyScalar(ARROW_PIXELS * scale);
      part.add(group);
      this.placed.push({
        group, label, pixels: ARROW_PIXELS,
        position: scale => into ? origin.clone().sub(length(scale)) : origin,
        anchor: scale => into ? origin.clone().sub(length(scale)) : origin.clone().add(length(scale)),
      });
    }
  }

  private tint(part: Object3D, triangles: Float32Array): void {
    const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(triangles, 3));
    const mesh = new Mesh(geometry, new MeshBasicMaterial({
      color: HELD, transparent: true, opacity: 0.4, side: DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    mesh.renderOrder = 2;
    part.add(mesh);
    this.tints.push(mesh);
  }

  /** Keep the marks the same size on screen, and their words beside them. */
  update(camera: OrthographicCamera, millimetresPerPixel: number, width: number, height: number): void {
    for (const item of this.placed) {
      item.group.scale.setScalar(millimetresPerPixel * item.pixels);
      item.group.position.copy(item.position(millimetresPerPixel));
      const parent = item.group.parent;
      if (!parent) continue;
      const at = parent.localToWorld(item.anchor(millimetresPerPixel).clone()).project(camera);
      const x = (at.x + 1) * width / 2, y = (1 - at.y) * height / 2;
      // Beside the end of the arrow, clear of its head.
      item.label.style.transform = `translate(${Math.round(x + 10)}px, ${Math.round(y - item.label.offsetHeight / 2)}px)`;
    }
  }

  private clear(): void {
    for (const item of this.placed) {
      item.group.removeFromParent();
      item.group.traverse(object => {
        if (!(object instanceof Mesh)) return;
        object.geometry.dispose();
        (object.material as MeshBasicMaterial).dispose();
      });
    }
    for (const mesh of this.tints) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
    }
    this.placed = [];
    this.tints = [];
    this.root.replaceChildren();
  }

  dispose(): void {
    this.clear();
    this.root.remove();
  }
}
