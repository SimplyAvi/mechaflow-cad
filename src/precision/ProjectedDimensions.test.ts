import { BoxGeometry, Mesh, MeshBasicMaterial, OrthographicCamera } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectedDimensions } from './ProjectedDimensions';

// DOM layout is a fixture here; actual CSS pixels are checked in a browser.
const box = (x: number, y: number, width: number, height: number) => new DOMRect(x, y, width, height);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('selected solid size callout', () => {
  it('anchors to a transformed vertex, hides when occluded and leaves no DOM behind', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.className === 'dimension-annotation' ? box(0, 0, 200, 30) : box(0, 0, 1000, 700);
    });
    const host = document.createElement('main'), canvas = document.createElement('canvas');
    host.append(canvas);
    document.body.append(host);
    const layer = new ProjectedDimensions(canvas, vi.fn());
    layer.set({ owner: 'part-1', text: '20 × 20 × 20 mm' });
    const owner = new Mesh(new BoxGeometry(20, 20, 20), new MeshBasicMaterial());
    owner.position.set(10, 0, 0);
    owner.rotation.z = Math.PI / 2;
    const camera = new OrthographicCamera(-50, 50, 35, -35, 0.1, 1000);
    camera.position.set(0, 0, 100);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    layer.update(owner, [owner], camera, 1000, 700);
    expect(canvas.dataset.dimensionState).toBe('visible');
    const line = host.querySelector('line')!;
    // Rotation and +10 X translation give world X = 0 or 20, screen X = 500 or 700.
    expect(Math.min(...[500, 700].map(v => Math.abs(v - Number(line.getAttribute('x1')))))).toBeLessThan(1e-8);
    expect(Math.min(...[250, 450].map(v => Math.abs(v - Number(line.getAttribute('y1')))))).toBeLessThan(1e-8);
    expect(host.querySelector('.projected-dimensions')).toHaveAttribute('aria-hidden', 'true');

    const occluder = new Mesh(new BoxGeometry(60, 60, 10), new MeshBasicMaterial());
    occluder.position.z = 30;
    layer.update(owner, [owner, occluder], camera, 1000, 700);
    expect(canvas.dataset.dimensionState).toBe('occluded or offscreen');
    expect(host.querySelector('.projected-dimensions')).toHaveAttribute('hidden');
    owner.position.x = 10000;
    layer.update(owner, [owner], camera, 1000, 700);
    expect(canvas.dataset.dimensionState).toBe('occluded or offscreen');
    layer.set(null);
    layer.update(null, [], camera, 1000, 700);
    expect(canvas.dataset.dimensionState).toBe('inactive');
    layer.dispose();
    expect(host.querySelector('.projected-dimensions')).toBeNull();
    for (const mesh of [owner, occluder]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  });
});
