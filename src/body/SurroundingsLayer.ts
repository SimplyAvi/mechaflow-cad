/* The chair, table, doorway or bed round a person going through an everyday activity (surroundings.ts), as the 3D view
 * draws them: each a plain block in wood or cloth. Like the body they are a reference, not geometry: they cast no shadow,
 * cannot be picked and have no weight. The canvas says which are drawn, for the tests. */
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import type { SurroundingKind } from './activities';
import type { Slab } from './surroundings';

const COLOR: Readonly<Record<SurroundingKind, string>> = { chair: '#b98d62', armrests: '#a87c52', 'car-seat': '#5f6670', table: '#c9a77c', doorway: '#d8d2c8', bed: '#9fb4c8' };

export class SurroundingsLayer {
  readonly group = new Group();
  private materials = new Map<SurroundingKind, MeshStandardMaterial>();
  private key = '';

  constructor(private canvas: HTMLCanvasElement) {}

  private material(kind: SurroundingKind): MeshStandardMaterial {
    let material = this.materials.get(kind);
    if (!material) {
      material = new MeshStandardMaterial({ color: COLOR[kind], roughness: 0.8 });
      this.materials.set(kind, material);
    }
    return material;
  }

  set(slabs: readonly Slab[] | null): void {
    const key = JSON.stringify(slabs ?? []);
    if (key === this.key) return;
    this.key = key;
    for (const child of this.group.children) (child as Mesh).geometry.dispose();
    this.group.clear();
    delete this.canvas.dataset.surroundings;
    if (!slabs?.length) return;
    for (const slab of slabs) {
      const size = [0, 1, 2].map(i => Math.max(1, slab.high[i]! - slab.low[i]!));
      const mesh = new Mesh(new BoxGeometry(size[0], size[1], size[2]), this.material(slab.kind));
      mesh.position.set(...([0, 1, 2].map(i => (slab.low[i]! + slab.high[i]!) / 2) as [number, number, number]));
      mesh.name = slab.name;
      this.group.add(mesh);
    }
    this.group.updateMatrixWorld(true);
    this.canvas.dataset.surroundings = [...new Set(slabs.map(slab => slab.kind))].join(' ');
  }

  dispose(): void {
    for (const child of this.group.children) (child as Mesh).geometry.dispose();
    this.group.clear();
    for (const material of this.materials.values()) material.dispose();
  }
}
