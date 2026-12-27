/* The lifelike whole body as the 3D view draws it: the posed skin, solid, standing on the floor. Like the measured arm and
 * the lifelike hand it is the person a design is for, not geometry: it casts no shadow, cannot be picked and has no
 * weight. The canvas says what is drawn, for the tests: whether the body stands there, how tall it is, its side's
 * shoulder and elbow joints, and the side whose forearm and hand another layer draws in its place. */
import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { loadBodySkin, type BodySkin } from './lifelike/body';
import { armJoints, crownOf, skinOf, trimmedIndices, type BodySide, type PosedBody } from './lifelike/joints';

export interface BodyView {
  posed: PosedBody;
  /** The side whose shoulder joint the canvas reports: the side a design is for. */
  side: BodySide;
  /** The forearm and hand left out, from `keepMm` past the elbow, where another forearm and hand are drawn instead. */
  trim: { side: BodySide; keepMm: number } | null;
}

/** The skin's colour, the lifelike hand's and the measured arm's. */
export const BODY_SKIN = '#c9916e';

const at = (point: readonly number[]) => point.map(value => Math.round(value * 10) / 10).join(',');

export class BodyLayer {
  readonly group = new Group();
  /** The space the body takes up, for fitting the view. */
  readonly bounds = new Box3();
  private view: BodyView | null = null;
  private skin: BodySkin | null = null;
  private mesh: Mesh | null = null;
  /** What the triangles were cut for, so they are cut again only when that changes. */
  private trimKey: string | null = null;
  private material = new MeshStandardMaterial({ color: BODY_SKIN, roughness: 0.78 });
  private loading = false;
  /** The last fetch failed and none has succeeded since: the canvas keeps saying so while a person waits to be drawn. */
  private failed = false;
  private disposed = false;

  /** `onReady` is called when the skin arrives with a person waiting to be drawn, who is drawn then. */
  constructor(private canvas: HTMLCanvasElement, private onReady: () => void) {}

  /** The skin once it has arrived, for what is drawn on it. */
  get loadedSkin(): BodySkin | null { return this.skin; }

  /** The skin is fetched the first time a person is to be drawn, so a design without one neither fetches it nor has its
   * view refitted when it arrives. A fetch that fails is tried again the next time a person is to be drawn, so one
   * dropped request does not leave the design without its person until the page is reloaded. */
  private load(): void {
    if (this.loading) return;
    this.loading = true;
    loadBodySkin().then(skin => {
      if (this.disposed) return;
      this.skin = skin;
      this.failed = false;
      if (!this.view) return;
      this.set(this.view);
      this.onReady();
    }, error => {
      console.error('The body did not load', error);
      this.loading = false;
      this.failed = true;
      if (!this.disposed && this.view) this.canvas.dataset.bodyShown = 'failed';
    });
  }

  set(view: BodyView | null): void {
    this.view = view;
    this.bounds.makeEmpty();
    for (const name of ['bodyShown', 'bodyHeight', 'bodyShoulder', 'bodyElbow', 'bodySide', 'bodyTrimmed'] as const) delete this.canvas.dataset[name];
    if (!view || !this.skin) {
      if (this.mesh) this.mesh.visible = false;
      if (view) {
        if (this.failed) this.canvas.dataset.bodyShown = 'failed';
        this.load();
      }
      return;
    }
    const skin = this.skin;
    if (!this.mesh) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(skin.positions.length), 3));
      this.mesh = new Mesh(geometry, this.material);
      // The skin is posed in the world, so its matrix stays the identity.
      this.mesh.matrixAutoUpdate = false;
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 1;
      this.group.add(this.mesh);
    }
    const geometry = this.mesh.geometry, position = geometry.getAttribute('position') as BufferAttribute;
    skinOf(skin, view.posed, position.array as Float32Array<ArrayBuffer>);
    position.needsUpdate = true;
    const trimKey = view.trim ? JSON.stringify([view.trim, view.posed.body.along]) : 'whole';
    if (trimKey !== this.trimKey) {
      geometry.setIndex(new BufferAttribute(view.trim ? trimmedIndices(skin, view.posed.body, view.trim.side, view.trim.keepMm) : skin.indices, 1));
      this.trimKey = trimKey;
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    this.mesh.visible = true;
    this.bounds.copy(geometry.boundingBox!);

    this.canvas.dataset.bodyShown = 'standing';
    this.canvas.dataset.bodyHeight = String(Math.round(crownOf(view.posed)[2]));
    const joints = armJoints(view.posed, view.side);
    this.canvas.dataset.bodyShoulder = at(joints.shoulder);
    this.canvas.dataset.bodyElbow = at(joints.elbow);
    this.canvas.dataset.bodySide = view.side;
    if (view.trim) this.canvas.dataset.bodyTrimmed = view.trim.side;
  }

  dispose(): void {
    this.disposed = true;
    this.mesh?.geometry.dispose();
    this.material.dispose();
    this.group.clear();
  }
}
