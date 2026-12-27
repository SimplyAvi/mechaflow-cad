/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Matrix4, Vector3, type Mesh, Quaternion, type MeshBasicMaterial, type Scene } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadBodySkin } from '../body/bodySkin';
import { personBrief, withPerson } from '../body/person';
import { wearerOf } from '../measure/arm/wearer';
import { newAssembly } from './documents';
import { SceneController, type ViewOrientation } from './SceneController';
import type { SolidPart } from './model';
import type { SketchFeature } from './documents';
import { emptyPresentation } from './SketchScene';
import { addPoint, finishSketch, newDraft, newSketch } from './sketchDraft';
import { newPart } from './documents';
import { extrudeSketch, sketchOf } from './partAuthoring';
import { kernelPart } from '../kernel/types';
import { inProcessKernel } from '../test/inProcessKernel';
import { noHighlight } from './TopologyScene';
import type { Aim } from './placement';

const rendered = vi.hoisted(() => ({ scene: null as unknown }));
// Only the GPU is unavailable in jsdom: real controls, projection and raycasting run.
vi.mock('three', async importOriginal => {
  const three = await importOriginal<typeof import('three')>();
  return { ...three, WebGLRenderer: class {
    shadowMap = {};
    setPixelRatio() {}
    setSize() {}
    render(scene: InstanceType<typeof three.Scene>, camera: InstanceType<typeof three.Camera>) { rendered.scene = scene; scene.updateMatrixWorld(true); camera.updateMatrixWorld(true); }
    dispose() {}
  } };
});

const plate = (id: string, x: number): SolidPart => ({ id, name: id, feature: { kind: 'box', size: [40, 30, 10] }, position: [x, 0, 5], rotation: [0, 0, 0], color: '#aabbcc', separation: [0, 0, 50] });

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

function workspace({ reducedMotion = false } = {}) {
  let frame = 0, width = 1200, height = 800;
  const frames = new Map<number, FrameRequestCallback>(), observers: ResizeObserverCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++frame, callback); return frame; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('ResizeObserver', class { constructor(callback: ResizeObserverCallback) { observers.push(callback); } observe() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
  const flush = () => { while (frames.size) { const batch = [...frames.values()]; frames.clear(); batch.forEach(callback => callback(performance.now() + 1000)); } };
  const host = document.createElement('div'), canvas = document.createElement('canvas');
  host.append(canvas);
  document.body.append(host);
  canvas.setPointerCapture = vi.fn();
  canvas.releasePointerCapture = vi.fn();
  Object.defineProperties(canvas, { clientWidth: { get: () => width }, clientHeight: { get: () => height } });
  vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, width, height));
  const events = { onSelect: vi.fn(), onError: vi.fn(), onViewChange: vi.fn<(orientation: ViewOrientation) => void>(), onPlanePick: vi.fn(), onSketchPoint: vi.fn(),
    // Only the right plate hangs from a joint.
    onDragStart: vi.fn((id: string) => id === 'right' ? { dofs: ['tz' as const], origin: [40, 0, 5] as const, axis: [1, 0, 0] as const, xAxis: [0, 1, 0] as const } : null),
    onDrag: vi.fn(), onDragEnd: vi.fn() };
  const scene = new SceneController(canvas, events);
  scene.setParts([plate('left', -40), plate('right', 40)]);
  scene.fit();
  flush();
  const screen = (point: [number, number, number]) => {
    const camera = scene.snapshot().camera;
    const p = new Vector3(...point).applyMatrix4(new Matrix4().fromArray(camera.view)).applyMatrix4(new Matrix4().fromArray(camera.projection));
    return { clientX: (p.x + 1) * width / 2, clientY: (1 - p.y) * height / 2 };
  };
  const click = (from: { clientX: number; clientY: number }, to = from) => {
    canvas.dispatchEvent(new MouseEvent('pointerdown', { ...from, button: 0 }));
    canvas.dispatchEvent(new MouseEvent('pointerup', { ...to, button: 0 }));
  };
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, code: key, cancelable: true, ...init });
    canvas.dispatchEvent(event);
    flush();
    return event;
  };
  const resize = (w: number, h: number) => { width = w; height = h; observers.forEach(callback => callback([], {} as ResizeObserver)); flush(); };
  return { scene, canvas, host, events, flush, screen, click, press, resize };
}

describe('scene controller', () => {
  it('picks the clicked solid, clears on empty space and ignores drags', () => {
    const w = workspace();
    w.click(w.screen([40, 0, 10]));
    expect(w.events.onSelect).toHaveBeenLastCalledWith('right');
    w.click(w.screen([0, 0, 0]));
    expect(w.events.onSelect).toHaveBeenLastCalledWith(null);
    w.events.onSelect.mockClear();
    const start = w.screen([40, 0, 10]);
    w.click(start, { clientX: start.clientX + 60, clientY: start.clientY });
    expect(w.events.onSelect).not.toHaveBeenCalled();
    w.scene.dispose();
  });

  it('keeps a face click made before the exact solid is built, and takes it once it is', async () => {
    // A 40 x 30 x 10 plate from the origin: shown from its dimensions first, then as the kernel's solid.
    const empty = newPart('Plate');
    const drawn = [[0, 0], [40, 30]].reduce((draft, uv) => addPoint(draft, uv as [number, number], 'rectangle'), newDraft(newSketch(empty.datumPlanes.find(item => item.plane === 'XY')!.id)));
    const sketched = finishSketch(empty, drawn.sketch);
    const part = extrudeSketch(sketched, sketchOf(sketched)!.id, 10);
    const { solid } = await inProcessKernel().evaluate(kernelPart(part));
    const early: SolidPart = { ...plate('plate', 20), position: [20, 15, 5] };
    const exact: SolidPart = { ...early, position: [0, 0, 0], feature: { kind: 'mesh', revision: 'built', solid: solid!, history: part } };
    const onPickFace = vi.fn(), w = workspace();
    Object.assign(w.events, { onPickFace });
    w.scene.setParts([early]);
    w.scene.fit();
    w.flush();

    w.scene.setPicking('face', noHighlight, false);
    w.click(w.screen([12, 8, 10]));
    expect(w.events.onSelect).not.toHaveBeenCalled();
    expect(onPickFace).not.toHaveBeenCalled();
    // The view may be turned while waiting; the click stays where it was made.
    w.scene.setView('top');
    w.flush();
    w.scene.setParts([exact]);
    w.scene.setPicking('face', noHighlight, true);
    expect(onPickFace).toHaveBeenCalledTimes(1);
    const [face, at] = onPickFace.mock.lastCall!;
    expect(solid!.faces.find(item => item.ref.face === face.face)!.normal![2]).toBeCloseTo(1);
    [12, 8, 10].forEach((value, i) => expect(at[i]).toBeCloseTo(value, 3));
    // It is taken once, and not at all when the tool was put away first.
    w.scene.setPicking('face', noHighlight, true);
    expect(onPickFace).toHaveBeenCalledTimes(1);
    w.scene.setPicking('face', noHighlight, false);
    w.click(w.screen([12, 8, 10]));
    w.scene.setPicking(null, noHighlight, false);
    w.scene.setPicking('face', noHighlight, true);
    expect(onPickFace).toHaveBeenCalledTimes(1);
    expect(w.events.onSelect).not.toHaveBeenCalled();
    w.scene.dispose();
  });

  it('never picks or steps onto a proposed solid, which is not part of the model yet', () => {
    const w = workspace();
    w.scene.setParts([plate('left', -40), { ...plate('right', 40), proposed: true }]);
    w.scene.fit();
    w.flush();
    w.click(w.screen([40, 0, 10]));
    expect(w.events.onSelect).toHaveBeenLastCalledWith(null);
    for (const key of [']', ']', '[']) {
      w.press(key);
      expect(w.events.onSelect).toHaveBeenLastCalledWith('left');
      w.scene.setSelected('left');
    }
    // Nor its faces or edges, by pointer or by stepping.
    for (const filter of ['face', 'edge'] as const) {
      w.scene.setFilter(filter);
      w.click(w.screen([40, 0, 10]));
      expect(w.events.onSelect).toHaveBeenLastCalledWith(null);
      w.scene.setSelected(null);
      w.press('[');
      expect(w.events.onSelect.mock.lastCall![0]).toBe('left');
    }
    w.scene.dispose();
  });

  it('never picks an earlier solid standing in while its new version is built, whose faces may be gone', () => {
    const w = workspace();
    w.scene.setParts([plate('left', -40), { ...plate('right', 40), rebuilding: true }]);
    w.scene.fit();
    w.flush();
    w.click(w.screen([40, 0, 10]));
    expect(w.events.onSelect).toHaveBeenLastCalledWith(null);
    for (const key of [']', ']', '[']) {
      w.press(key);
      expect(w.events.onSelect).toHaveBeenLastCalledWith('left');
      w.scene.setSelected('left');
    }
    for (const filter of ['face', 'edge'] as const) {
      w.scene.setFilter(filter);
      w.click(w.screen([40, 0, 10]));
      expect(w.events.onSelect).toHaveBeenLastCalledWith(null);
      w.scene.setSelected(null);
      w.press('[');
      expect(w.events.onSelect.mock.lastCall![0]).toBe('left');
    }
    // Once built it is picked like any other.
    w.scene.setFilter('body');
    w.scene.setParts([plate('left', -40), plate('right', 40)]);
    w.click(w.screen([40, 0, 10]));
    expect(w.events.onSelect).toHaveBeenLastCalledWith('right');
    w.scene.dispose();
  });

  it('never reports where the previous selection can be grabbed once the selection has changed', () => {
    const w = workspace();
    w.scene.setSelected('left');
    w.flush();
    const left = w.canvas.dataset.grabPoint;
    expect(left).toMatch(/^[\d.]+,[\d.]+$/);
    // Until the scene is drawn again the readout is absent, not the old part's point.
    w.scene.setSelected('right');
    expect(w.canvas.dataset.grabPoint).toBeUndefined();
    w.flush();
    expect(w.canvas.dataset.grabPoint).toMatch(/^[\d.]+,[\d.]+$/);
    expect(w.canvas.dataset.grabPoint).not.toBe(left);
    // The same goes for a view that is about to change.
    w.resize(900, 700);
    w.scene.setSelected('right');
    w.scene.fit();
    expect(w.canvas.dataset.grabPoint).toBeUndefined();
    w.scene.dispose();
  });

  it('steps through solids from either end and clears with Escape', () => {
    const w = workspace();
    w.press(']');
    expect(w.events.onSelect).toHaveBeenLastCalledWith('left');
    w.press('[');
    expect(w.events.onSelect).toHaveBeenLastCalledWith('right');
    w.scene.setSelected('right');
    w.press(']');
    expect(w.events.onSelect).toHaveBeenLastCalledWith('left');
    w.scene.dispose();
  });

  it('picks faces and visible edges when the filter asks for them', () => {
    const w = workspace();
    w.scene.setView('top');
    w.flush();
    w.scene.setFilter('face');
    w.click(w.screen([40, 0, 10]));
    expect(w.events.onSelect).toHaveBeenLastCalledWith('right', 'face-5');
    w.scene.setFilter('edge');
    // Looking down, the top edge hides the bottom one directly beneath it.
    w.click(w.screen([60, 0, 10]));
    const [id, element] = w.events.onSelect.mock.lastCall!;
    expect(id).toBe('right');
    w.scene.setSelected(id, element);
    expect(w.scene.snapshot()).toMatchObject({ selectedId: 'right', selectedElement: element });
    w.click(w.screen([40, 0, 10]));
    expect(w.events.onSelect).toHaveBeenLastCalledWith(null);
    w.scene.dispose();
  });

  it('steps through the faces of each solid in turn', () => {
    const w = workspace();
    w.scene.setFilter('face');
    w.press(']');
    expect(w.events.onSelect).toHaveBeenLastCalledWith('left', 'face-0');
    w.press('[');
    expect(w.events.onSelect).toHaveBeenLastCalledWith('right', 'face-5');
    w.scene.setSelected('left', 'face-5');
    w.press(']');
    expect(w.events.onSelect).toHaveBeenLastCalledWith('right', 'face-0');
    w.scene.dispose();
  });

  it('pans with the arrows and orbits with Shift plus the arrows', () => {
    const w = workspace();
    const before = w.scene.snapshot().camera;
    w.press('ArrowLeft');
    const panned = w.scene.snapshot().camera;
    expect(panned.target).not.toEqual(before.target);
    w.press('ArrowLeft', { shiftKey: true });
    const orbited = w.scene.snapshot().camera;
    orbited.target.forEach((v, i) => expect(v).toBeCloseTo(panned.target[i], 8));
    expect(orbited.view).not.toEqual(panned.view);
    w.scene.dispose();
  });

  it('leaves browser shortcuts alone', () => {
    const w = workspace();
    const before = w.scene.snapshot().camera;
    for (const key of ['f', '+', '-']) for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      expect(w.press(key, modifier).defaultPrevented).toBe(false);
    }
    expect(w.scene.snapshot().camera).toEqual(before);
    w.scene.dispose();
  });

  it('refits on resize until the user navigates, then keeps their view', () => {
    const w = workspace();
    const fitted = w.scene.snapshot().camera;
    w.resize(400, 800);
    expect(w.scene.snapshot().camera.projection).not.toEqual(fitted.projection);
    expect(w.screen([60, 0, 5]).clientX).toBeLessThan(400);
    w.press('+');
    const zoomed = w.scene.snapshot().camera;
    expect(zoomed.zoom).toBeGreaterThan(1);
    w.resize(1200, 800);
    expect(w.scene.snapshot().camera.zoom).toBe(zoomed.zoom);
    expect(w.scene.snapshot().camera.position).toEqual(zoomed.position);
    w.press('f');
    expect(w.scene.snapshot().camera.zoom).toBe(1);
    w.press('-');
    expect(w.scene.snapshot().camera.zoom).toBeLessThan(1);
    w.scene.dispose();
  });

  it('turns to a standard view and reports the camera basis', () => {
    const w = workspace();
    w.scene.setView('top');
    w.flush();
    const orientation = w.events.onViewChange.mock.lastCall![0];
    expect(orientation.forward[2]).toBeCloseTo(-1, 6);
    expect(orientation.up[1]).toBeCloseTo(1, 3);
    w.scene.dispose();
  });

  it('explodes instantly with reduced motion and restores exact positions', () => {
    const w = workspace({ reducedMotion: true });
    w.scene.setExploded(true);
    expect(w.scene.snapshot().parts.map(part => part.position[2])).toEqual([55, 55]);
    w.scene.setExploded(false);
    expect(w.scene.snapshot().parts.map(part => part.position[2])).toEqual([5, 5]);
    w.scene.dispose();
  });

  it('keeps exploded solids in frame until the user has navigated', () => {
    const w = workspace({ reducedMotion: true });
    w.resize(1200, 300);
    w.scene.fit();
    w.scene.setExploded(true);
    w.flush();
    expect(w.screen([40, 0, 60]).clientY).toBeGreaterThan(0);
    w.scene.setExploded(false);
    w.press('+');
    const zoomed = w.scene.snapshot().camera;
    w.scene.setExploded(true);
    w.flush();
    expect(w.scene.snapshot().camera).toEqual(zoomed);
    w.scene.dispose();
  });

  it('takes plane and point clicks while sketching, without selecting solids', () => {
    const w = workspace();
    w.scene.setParts([]);
    w.scene.setSketch({ ...emptyPresentation, mode: 'pick-plane', planes: ['XY'], activePlane: null, sketches: [], selection: [], pending: null });
    w.scene.setView('top');
    w.flush();
    expect(w.canvas.style.cursor).toBe('crosshair');
    w.click(w.screen([10, 10, 0]));
    expect(w.events.onPlanePick).toHaveBeenLastCalledWith('XY');

    const sketch: SketchFeature = {
      id: 's', kind: 'sketch', name: 'Sketch', planeId: 'p', dimensions: [], constraints: [], metadata: {},
      points: [{ id: 'a', uv: [0, 0] }, { id: 'b', uv: [40, 0] }], entities: [{ id: 'ab', kind: 'line', start: 'a', end: 'b' }],
    };
    w.scene.setSketch({ ...emptyPresentation, mode: 'draw', planes: ['XY'], activePlane: 'XY', sketches: [{ plane: 'XY', sketch, highlighted: false, states: {} }], selection: [], pending: null });
    w.flush();
    // The click reports where it landed on the plane and how close counts as a hit.
    w.click(w.screen([40.3, 19.8, 0]));
    const [uv, tolerance] = w.events.onSketchPoint.mock.lastCall!;
    expect(uv).toEqual([expect.closeTo(40.3, 6), expect.closeTo(19.8, 6)]);
    expect(tolerance).toBeGreaterThan(0);
    expect(tolerance).toBeLessThan(10);
    w.events.onSketchPoint.mockClear();
    const arcPoints: [number, number][] = [];
    w.events.onSketchPoint.mockImplementation(uv => arcPoints.push(uv));
    w.scene.setSketch({ ...emptyPresentation, mode: 'draw', planes: ['XY'], activePlane: 'XY', sketches: [{ plane: 'XY', sketch, highlighted: false, states: {} }], selection: [], pending: { tool: 'arc', anchors: [] }, tool: 'arc' });
    const arcStart = w.screen([0, 0, 0]), arcEnd = w.screen([20, 20, 0]);
    w.canvas.dispatchEvent(new MouseEvent('pointerdown', { ...arcStart, button: 0 }));
    w.canvas.dispatchEvent(new MouseEvent('pointermove', { ...arcEnd, buttons: 1 }));
    w.canvas.dispatchEvent(new MouseEvent('pointerup', { ...arcEnd, button: 0 }));
    w.click(w.screen([10, 25, 0]));
    expect(arcPoints).toHaveLength(3);
    const drawn = arcPoints.reduce((draft, point) => addPoint(draft, point, 'arc'), newDraft(sketch));
    expect(drawn.sketch.entities.filter(entity => entity.kind === 'arc')).toHaveLength(1);
    // A polygon drags from its center to a corner, like the other tools.
    w.events.onSketchPoint.mockClear();
    w.scene.setSketch({ ...emptyPresentation, mode: 'draw', planes: ['XY'], activePlane: 'XY', sketches: [{ plane: 'XY', sketch, highlighted: false, states: {} }], selection: [], pending: { tool: 'polygon', anchors: [] }, tool: 'polygon' });
    w.canvas.dispatchEvent(new MouseEvent('pointerdown', { ...arcStart, button: 0 }));
    w.canvas.dispatchEvent(new MouseEvent('pointermove', { ...arcEnd, buttons: 1 }));
    w.canvas.dispatchEvent(new MouseEvent('pointerup', { ...arcEnd, button: 0 }));
    expect(w.events.onSketchPoint).toHaveBeenCalledTimes(2);
    w.events.onSelect.mockClear();
    w.press('Escape');
    w.press(']');
    expect(w.events.onSelect).not.toHaveBeenCalled();
    w.scene.dispose();
  });

  it('frames a sketch with no solid, and a displayed sketch leaves solids selectable', () => {
    const w = workspace();
    const sketch: SketchFeature = {
      id: 's', kind: 'sketch', name: 'Sketch', planeId: 'p', dimensions: [], constraints: [], metadata: {},
      points: [{ id: 'a', uv: [0, 0] }, { id: 'b', uv: [900, 0] }], entities: [{ id: 'ab', kind: 'line', start: 'a', end: 'b' }],
    };
    w.scene.setSketch({ ...emptyPresentation, mode: 'view', planes: ['XY'], activePlane: null, sketches: [], selection: [], pending: null });
    w.click(w.screen([40, 0, 10]));
    expect(w.events.onSelect).toHaveBeenLastCalledWith('right');
    expect(w.events.onSketchPoint).not.toHaveBeenCalled();
    w.scene.setParts([]);
    w.scene.setSketch({ ...emptyPresentation, mode: 'view', planes: [], activePlane: null, sketches: [{ plane: 'XY', sketch, highlighted: true, states: {} }], selection: [], pending: null });
    w.scene.setView('top');
    w.flush();
    expect(w.screen([900, 0, 0]).clientX).toBeLessThan(1200);
    expect(w.screen([0, 0, 0]).clientX).toBeGreaterThan(0);
    w.scene.dispose();
  });

  it('reports a lost graphics context and removes its DOM on dispose', () => {
    const w = workspace();
    const event = new Event('webglcontextlost', { cancelable: true });
    w.canvas.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(w.events.onError).toHaveBeenCalledWith(expect.stringContaining('context was lost'));
    w.scene.dispose();
    expect(w.host.querySelector('.projected-dimensions')).toBeNull();
  });

  const pointer = (canvas: HTMLCanvasElement, type: string, at: { clientX: number; clientY: number }, init: MouseEventInit = {}) =>
    canvas.dispatchEvent(new MouseEvent(type, { ...at, button: 0, ...init }));

  it('drags a jointed solid along its joint without moving the camera or picking', () => {
    const w = workspace();
    const camera = () => JSON.stringify(w.scene.snapshot().camera);
    const before = camera(), start = w.screen([40, 0, 10]), end = { clientX: start.clientX + 90, clientY: start.clientY };
    pointer(w.canvas, 'pointerdown', start);
    pointer(w.canvas, 'pointermove', end, { buttons: 1 });
    expect(w.events.onDrag).toHaveBeenLastCalledWith('right', expect.objectContaining({ tz: expect.any(Number) }));
    expect(w.events.onDrag.mock.lastCall![1].tz).toBeGreaterThan(0);
    pointer(w.canvas, 'pointerup', end);
    expect(w.events.onDragEnd).toHaveBeenLastCalledWith(true);
    expect(w.events.onSelect).not.toHaveBeenCalled();
    expect(camera()).toBe(before);
    w.scene.dispose();
  });

  /** Touches as a browser reports them: a finger is primary only if no other was down when it landed. */
  const fingers = (canvas: HTMLCanvasElement) => {
    const down = new Map<number, boolean>();
    return (type: 'pointerdown' | 'pointermove' | 'pointerup', pointerId: number, clientX: number, clientY = 400) => {
      if (type === 'pointerdown') down.set(pointerId, down.size === 0);
      const isPrimary = down.get(pointerId)!;
      if (type === 'pointerup') down.delete(pointerId);
      canvas.dispatchEvent(new PointerEvent(type, { pointerId, isPrimary, pointerType: 'touch', clientX, clientY, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true }));
    };
  };

  it.each(['geometry in a sketch', 'a jointed part'])('pinches when the second finger lands on %s and the first on nothing', target => {
    const w = workspace();
    const onSketchDragStart = vi.fn(([u]: [number, number]) => Math.abs(u - 40) < 5), onSketchDragEnd = vi.fn();
    Object.assign(w.events, { onSketchDragStart, onSketchDragEnd });
    if (target !== 'a jointed part') w.scene.setSketch({ ...emptyPresentation, mode: 'draw', planes: ['XY'], activePlane: 'XY', tool: 'select' });
    w.scene.setView('top');
    w.flush();
    const touch = fingers(w.canvas);
    const scale = () => w.screen([10, 0, 0]).clientX - w.screen([0, 0, 0]).clientX;
    const before = scale(), on = w.screen([40, 0, 10]).clientX, away = w.screen([0, 0, 0]).clientX;
    touch('pointerdown', 21, away);
    touch('pointerdown', 22, on);
    touch('pointermove', 22, on + (on - away));
    w.flush();
    const spread = scale();
    expect(spread).toBeGreaterThan(before * 1.5);
    // The second finger lifted and put down on it again still joins the first.
    touch('pointerup', 22, on + (on - away));
    const again = w.screen([40, 0, 10]).clientX;
    touch('pointerdown', 23, again);
    touch('pointermove', 23, again + (again - away));
    touch('pointerup', 23, again + (again - away));
    touch('pointerup', 21, away);
    w.flush();
    expect(scale()).toBeGreaterThan(spread * 1.2);
    expect(onSketchDragEnd).not.toHaveBeenCalledWith(true);
    expect(w.events.onDrag).not.toHaveBeenCalled();
    expect(w.events.onSelect).not.toHaveBeenCalled();
    // One finger alone still takes hold of it.
    w.scene.fit();
    w.flush();
    const alone = w.screen([40, 0, 10]);
    touch('pointerdown', 24, alone.clientX, alone.clientY);
    touch('pointermove', 24, alone.clientX + 40, alone.clientY);
    touch('pointerup', 24, alone.clientX + 40, alone.clientY);
    expect(target === 'a jointed part' ? w.events.onDragEnd : onSketchDragEnd).toHaveBeenLastCalledWith(true);
    w.scene.dispose();
  });

  it('gives two fingers to the camera while drawing, and ignores a second one once a shape is under way', () => {
    const w = workspace();
    w.scene.setSketch({ ...emptyPresentation, mode: 'draw', planes: ['XY'], activePlane: 'XY', pending: { tool: 'line', anchors: [] }, tool: 'line' });
    w.scene.setView('top');
    w.flush();
    const touch = fingers(w.canvas);
    const scale = () => w.screen([10, 0, 0]).clientX - w.screen([0, 0, 0]).clientX;
    const before = scale();
    touch('pointerdown', 11, 500);
    touch('pointerdown', 12, 600);
    touch('pointermove', 11, 400);
    touch('pointermove', 12, 700);
    touch('pointerup', 12, 700);
    touch('pointerup', 11, 400);
    w.flush();
    expect(w.events.onSketchPoint).not.toHaveBeenCalled();
    // The fingers ended three times as far apart.
    expect(scale()).toBeGreaterThan(before * 1.5);

    const zoomed = scale();
    touch('pointerdown', 13, 500);
    touch('pointermove', 13, 540);
    touch('pointerdown', 14, 700);
    touch('pointermove', 14, 800);
    touch('pointerup', 14, 800);
    touch('pointermove', 13, 560);
    touch('pointerup', 13, 560);
    w.flush();
    expect(w.events.onSketchPoint).toHaveBeenCalledTimes(2);
    expect(scale()).toBeCloseTo(zoomed, 6);
    const [[from], [to]] = w.events.onSketchPoint.mock.calls as [[number, number]][];
    expect((to[0] - from[0]) * zoomed / 10).toBeCloseTo(60, 3);
    w.scene.dispose();
  });

  it('abandons a drag with Escape, and leaves a click or an unjointed solid alone', () => {
    const w = workspace();
    const start = w.screen([40, 0, 10]);
    pointer(w.canvas, 'pointerdown', start);
    pointer(w.canvas, 'pointermove', { clientX: start.clientX + 40, clientY: start.clientY }, { buttons: 1 });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(w.events.onDragEnd).toHaveBeenLastCalledWith(false);
    pointer(w.canvas, 'pointerup', start);
    w.events.onDragEnd.mockClear();
    w.click(start);
    expect(w.events.onSelect).toHaveBeenLastCalledWith('right');
    const left = w.screen([-40, 0, 10]);
    pointer(w.canvas, 'pointerdown', left);
    pointer(w.canvas, 'pointermove', { clientX: left.clientX + 40, clientY: left.clientY }, { buttons: 1 });
    pointer(w.canvas, 'pointerup', { clientX: left.clientX + 40, clientY: left.clientY });
    expect(w.events.onDragEnd).not.toHaveBeenCalled();
    w.scene.dispose();
  });

  it('moves solids to new poses without rebuilding them', () => {
    const w = workspace();
    const ids = w.scene.snapshot().parts.map(part => part.id);
    w.scene.setPoses([{ id: 'right', position: [70, 10, 5], rotation: [0, 0, 1], separation: [0, 0, 0] }]);
    w.flush();
    expect(w.scene.snapshot().parts.map(part => part.id)).toEqual(ids);
    expect(w.scene.snapshot().parts[1].position).toEqual([70, 10, 5]);
    expect(w.scene.snapshot().parts[0].position).toEqual([-40, 0, 5]);
    w.scene.dispose();
  });

  it('moves a selected joint marker with its exploded child and restores it on collapse', () => {
    const w = workspace();
    w.scene.setJoint({ dofs: ['rz'], origin: [40, 0, 5], axis: [0, 0, 1], xAxis: [1, 0, 0], followPartId: 'right' });
    expect(w.scene.snapshot().joint).toEqual([40, 0, 5]);
    w.scene.setExploded(true);
    w.flush();
    expect(w.scene.snapshot().parts[1].position).toEqual([40, 0, 55]);
    expect(w.scene.snapshot().joint).toEqual([40, 0, 55]);
    w.scene.setExploded(false);
    w.flush();
    expect(w.scene.snapshot().parts[1].position).toEqual([40, 0, 5]);
    expect(w.scene.snapshot().joint).toEqual([40, 0, 5]);
    w.scene.dispose();
  });

  const colors = (scene: SceneController) => Object.fromEntries((scene as unknown as { meshes: { userData: { partId: string }; material: { color: { getHexString(): string } } }[] }).meshes
    .map(mesh => [mesh.userData.partId, mesh.material.color.getHexString()]));
  const move = (canvas: HTMLCanvasElement, at: { clientX: number; clientY: number }) => canvas.dispatchEvent(new MouseEvent('pointermove', at));

  const markedParts = (w: ReturnType<typeof workspace>) => {
    w.flush();
    const found: string[] = [];
    (rendered.scene as Scene).traverse(item => {
      if ((item as Mesh).isMesh && item.parent?.userData.partId && ((item as Mesh).material as MeshBasicMaterial).opacity === 0.85) found.push(item.parent.userData.partId as string);
    });
    return found.sort();
  };

  it('marks both faces of the mate a part in hand is held to, until it is held to none', () => {
    const w = workspace(), aims: Aim[] = [];
    Object.assign(w.events, { onPlaceAim: (aim: Aim) => aims.push(aim) });
    const marked = () => markedParts(w);
    const parts = [plate('left', -40), { ...plate('right', 40), carried: true }];
    w.scene.setParts(parts);
    w.scene.setPlacing({ id: 'right', turn: [0, 0, 0, 1], snap: null, aimed: true });
    expect(marked()).toEqual([]);
    w.canvas.dispatchEvent(new MouseEvent('pointermove', w.screen([-40, 0, 10])));
    const { snap } = aims.at(-1)!;
    expect(snap!.base.instanceId).toBe('left');
    w.scene.setPlacing({ id: 'right', turn: [0, 0, 0, 1], snap, aimed: true });
    expect(marked()).toEqual(['left', 'right']);
    w.scene.setPlacing({ id: 'right', turn: [0, 0, 0, 1], snap: null, aimed: true });
    expect(marked()).toEqual([]);
  });

  it('keeps the crosshair for a part in hand while the other tools say they are off', () => {
    const w = workspace();
    w.scene.setPlacing({ id: 'right', turn: [0, 0, 0, 1], snap: null, aimed: true });
    w.scene.setMatePicking(undefined);
    w.scene.setPinning(false);
    w.scene.setSketch(emptyPresentation);
    expect(w.canvas.style.cursor).toBe('crosshair');
    w.scene.setPlacing(null);
    expect(w.canvas.style.cursor).toBe('');
  });

  it('drags a layout point with any tool, and takes a press that does not move as a click', () => {
    const w = workspace(), onLayoutClick = vi.fn(), onLayoutDrag = vi.fn(), onLayoutDragEnd = vi.fn();
    Object.assign(w.events, { onLayoutClick, onLayoutDrag, onLayoutDragEnd });
    w.scene.setLayout({
      points: [{ id: 'a', at: [0, 0, 60], axis: [0, 1, 0], slides: false, fixed: true }],
      links: [], boxes: [], cables: [], labels: [], selected: null, preview: null,
    }, { editable: true, drawing: true, through: null });
    w.flush();
    const at = w.screen([0, 0, 60]);
    w.canvas.dispatchEvent(new MouseEvent('pointerdown', { ...at, button: 0 }));
    w.canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: at.clientX + 40, clientY: at.clientY, buttons: 1 }));
    w.canvas.dispatchEvent(new MouseEvent('pointerup', { clientX: at.clientX + 40, clientY: at.clientY, button: 0 }));
    expect(onLayoutDrag).toHaveBeenLastCalledWith('a', expect.any(Array));
    expect(onLayoutDragEnd).toHaveBeenLastCalledWith(true);
    expect(onLayoutClick).not.toHaveBeenCalled();
    w.click(at);
    expect(onLayoutClick).toHaveBeenLastCalledWith(expect.objectContaining({ pointId: 'a' }));
    w.scene.dispose();
  });

  it('stands a motor in hand on a joint by its shaft however it was turned, and another part by its middle', () => {
    const w = workspace(), aims: Aim[] = [];
    Object.assign(w.events, { onPlaceAim: (aim: Aim) => aims.push(aim) });
    w.scene.setParts([plate('left', -40), { ...plate('right', 40), carried: true }]);
    w.scene.setLayout({
      points: [{ id: 'a', at: [0, 0, 60], axis: [0, 1, 0], slides: false, fixed: true }],
      links: [], boxes: [], cables: [], labels: [], selected: null, preview: null,
    }, { editable: true, drawing: false, through: null });
    const aimed = (mounts: 'shaft' | 'middle') => {
      w.scene.setPlacing({ id: 'right', turn: [1, 0, 0, 0], snap: null, aimed: true, mounts });
      w.flush();
      move(w.canvas, w.screen([0, 0, 60]));
      return aims.at(-1)!;
    };
    const shaft = aimed('shaft');
    expect(shaft).toMatchObject({ positionMm: [0, 0, 60], mount: { pointId: 'a' } });
    const along = new Vector3(0, 0, 1).applyQuaternion(new Quaternion(...shaft.mount!.turn));
    [0, 1, 0].forEach((value, i) => expect(along.getComponent(i)).toBeCloseTo(value, 6));
    expect(aimed('middle').mount).toEqual({ pointId: 'a', turn: [1, 0, 0, 0] });
    w.scene.dispose();
  });

  it('offers a layout joint to a placed part dragged over it, and not while Alt is held', () => {
    const w = workspace(), onFreeDrag = vi.fn();
    Object.assign(w.events, { onFreeDrag });
    w.events.onDragStart.mockReturnValue({ free: true, carried: ['right'], mounts: ['a'] } as never);
    w.scene.setLayout({
      points: [{ id: 'a', at: [0, 0, 60], axis: [0, 1, 0], slides: false, fixed: true }],
      links: [], boxes: [], cables: [], labels: [], selected: null, preview: null,
    }, { editable: false, drawing: false, through: null });
    w.flush();
    const over = w.screen([0, 0, 60]);
    w.canvas.dispatchEvent(new MouseEvent('pointerdown', { ...w.screen([40, 0, 10]), button: 0 }));
    w.canvas.dispatchEvent(new MouseEvent('pointermove', { ...over, buttons: 1 }));
    expect(onFreeDrag).toHaveBeenLastCalledWith('right', expect.objectContaining({ mount: 'a', snap: null }));
    w.canvas.dispatchEvent(new MouseEvent('pointermove', { ...over, buttons: 1, altKey: true }));
    expect(onFreeDrag.mock.lastCall![1].mount).toBeUndefined();
    w.scene.dispose();
  });

  it('snaps a carried part to where another one is now, not to where it was when the drag began', () => {
    const w = workspace(), onFreeDrag = vi.fn();
    Object.assign(w.events, { onFreeDrag });
    w.events.onDragStart.mockImplementation(() => ({ free: true, carried: ['right'] }) as never);
    w.scene.setView('top');
    w.flush();
    const from = w.screen([40, 0, 10]), to = w.screen([41, 0, 10]);
    w.canvas.dispatchEvent(new MouseEvent('pointerdown', { ...from, button: 0 }));
    // The left plate's far side comes to x = 21, just short of the right plate's near side once that has moved.
    w.scene.setPoses([{ id: 'left', position: [1, 0, 5], rotation: [0, 0, 0], separation: [0, 0, 50] }]);
    w.flush();
    w.canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: to.clientX + 8, clientY: to.clientY }));
    const { base } = onFreeDrag.mock.lastCall![1].snap;
    expect(base).toMatchObject({ instanceId: 'left', kind: 'face' });
    expect(base.center[0]).toBeCloseTo(21);
    w.scene.dispose();
  });

  it('marks the snap of a carried part only while letting go would join it', () => {
    const w = workspace(), onFreeDrag = vi.fn();
    Object.assign(w.events, { onFreeDrag });
    w.events.onDragStart.mockImplementation(() => ({ free: true, carried: ['right'] }) as never);
    w.scene.setView('top');
    w.flush();
    const from = w.screen([40, 0, 10]), to = w.screen([1, 0, 10]);
    w.canvas.dispatchEvent(new MouseEvent('pointerdown', { ...from, button: 0 }));
    for (const joins of [false, true, false]) {
      onFreeDrag.mockReturnValue(joins);
      move(w.canvas, to);
      expect(onFreeDrag.mock.lastCall![1].snap.base.instanceId).toBe('left');
      expect(markedParts(w)).toEqual(joins ? ['left', 'right'] : []);
    }
    w.scene.dispose();
  });

  it('tries a mounted part’s joint until it is over another one, and says whether joints are in view', () => {
    const w = workspace(), onFreeDrag = vi.fn();
    Object.assign(w.events, { onFreeDrag });
    const hinge = { dofs: ['tz'], origin: [40, 0, 5], axis: [1, 0, 0], xAxis: [0, 1, 0], mounts: ['b'] };
    w.events.onDragStart.mockReturnValue(hinge as never);
    const joint = (id: string, at: [number, number, number]) => ({ id, at, axis: [0, 1, 0] as const, slides: false, fixed: false });
    w.scene.setLayout({ points: [joint('own', [0, 0, 60]), joint('b', [-60, 0, 60])], links: [], boxes: [], cables: [], labels: [], selected: null, preview: null },
      { editable: false, drawing: false, through: null });
    w.flush();
    w.canvas.dispatchEvent(new MouseEvent('pointerdown', { ...w.screen([40, 0, 10]), button: 0 }));
    expect(w.events.onDragStart).toHaveBeenLastCalledWith('right', true);
    w.canvas.dispatchEvent(new MouseEvent('pointermove', { ...w.screen([0, 0, 60]), buttons: 1 }));
    expect(w.events.onDrag).toHaveBeenCalledTimes(1);
    expect(onFreeDrag).not.toHaveBeenCalled();
    w.canvas.dispatchEvent(new MouseEvent('pointermove', { ...w.screen([-60, 0, 60]), buttons: 1 }));
    expect(onFreeDrag).toHaveBeenLastCalledWith('right', expect.objectContaining({ mount: 'b' }));
    expect(w.events.onDrag).toHaveBeenCalledTimes(1);
    w.canvas.dispatchEvent(new MouseEvent('pointermove', { ...w.screen([20, 0, 10]), buttons: 1 }));
    expect(w.events.onDrag).toHaveBeenCalledTimes(2);
    w.press('Escape');
    w.scene.setLayout(null, { editable: false, drawing: false, through: null });
    w.canvas.dispatchEvent(new MouseEvent('pointerdown', { ...w.screen([40, 0, 10]), button: 0 }));
    expect(w.events.onDragStart).toHaveBeenLastCalledWith('right', false);
    w.scene.dispose();
  });

  it('picks an envelope by an edge of its box', () => {
    const w = workspace(), onLayoutClick = vi.fn();
    Object.assign(w.events, { onLayoutClick });
    w.scene.setLayout({
      points: [{ id: 'a', at: [0, 0, 100], axis: null, slides: false, fixed: true }],
      links: [], boxes: [{ id: 'bay', center: [0, 0, 100], size: [80, 60, 40] }], cables: [], labels: [], selected: null, preview: null,
    }, { editable: true, drawing: false, through: null });
    w.flush();
    // The middle of the top edge at +X.
    w.click(w.screen([40, 0, 120]));
    expect(onLayoutClick).toHaveBeenLastCalledWith(expect.objectContaining({ pointId: null, lineId: 'bay' }));
    w.scene.dispose();
  });

  it('says which part is under the pointer once, and none off the parts', () => {
    const w = workspace(), onHover = vi.fn();
    Object.assign(w.events, { onHover });
    move(w.canvas, w.screen([40, 0, 10]));
    move(w.canvas, w.screen([42, 0, 10]));
    expect(onHover.mock.calls).toEqual([['right']]);
    move(w.canvas, w.screen([0, 0, 0]));
    move(w.canvas, w.screen([-40, 0, 10]));
    w.canvas.dispatchEvent(new MouseEvent('pointerleave'));
    expect(onHover.mock.calls).toEqual([['right'], [null], ['left'], [null]]);
    // Stepping by key looks at the part stepped to, and Escape lets go.
    w.press(']');
    expect(onHover).toHaveBeenLastCalledWith('left');
    w.press('Escape');
    expect(onHover).toHaveBeenLastCalledWith(null);
    // While mates are picked, a part under the pointer means a click, not a look.
    w.scene.setMatePicking(null);
    onHover.mockClear();
    move(w.canvas, w.screen([40, 0, 10]));
    expect(onHover).not.toHaveBeenCalled();
    w.scene.dispose();
  });

  it('tints the group, leaving the selected part its amber, and draws the joint and the link', () => {
    const w = workspace();
    w.scene.setJoint({ dofs: ['rz'], origin: [0, 0, 5], axis: [0, 0, 1], xAxis: [1, 0, 0] });
    w.scene.setSelected('right');
    const at = { instanceId: 'left', atMm: [20, 0, 0] as const, axis: [0, 0, 1] as const };
    w.scene.setRelations({
      moves: ['left', 'right'],
      freedom: { dofs: ['rz'], origin: [0, 0, 5], axis: [0, 0, 1], xAxis: [1, 0, 0], turn: { from: -1, to: 1, at: 0 }, slides: {} },
      links: [{ id: 'm', round: false, ends: [at, { ...at, instanceId: 'right', atMm: [-20, 0, 0] }] }],
    });
    w.flush();
    expect(colors(w.scene)).toEqual({ left: '9a83e6', right: 'e09a2b' });
    expect(w.canvas.dataset).toMatchObject({ relationParts: '2', relationFreedom: 'rz', relationLinks: '1' });
    // New solids keep the look.
    w.scene.setParts([plate('left', -40), plate('right', 40)]);
    expect(colors(w.scene)).toEqual({ left: '9a83e6', right: 'e09a2b' });
    w.scene.setRelations(null);
    expect(colors(w.scene)).toEqual({ left: 'aabbcc', right: 'e09a2b' });
    expect(w.canvas.dataset.relationParts).toBeUndefined();
    w.scene.dispose();
  });
});

describe('the person standing in the view', () => {
  /** The body's skin as the app serves it, for a fetch that would otherwise find no server under test; nothing else is served. */
  const serveSkin = () => {
    const bytes = readFileSync(resolve(process.cwd(), 'public/body/skin-32-groups.bin'));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === '/body/skin-32-groups.bin'
      ? { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }
      : { ok: false, status: 404 }));
  };
  /** A design for a person's whole left arm, before an arm is measured: the body 1750 mm tall, soles on the floor. */
  const standing = () => {
    const wearer = wearerOf(withPerson(newAssembly('Arm'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')), null)!;
    return { body: { posed: wearer.posed, side: wearer.side, trim: null }, armFrame: null };
  };
  /** A box the canvas's host holds, at a place on screen. */
  const over = (w: ReturnType<typeof workspace>, className: string, box: DOMRect) => {
    const element = document.createElement('div');
    element.className = className;
    vi.spyOn(element, 'getBoundingClientRect').mockImplementation(() => box);
    w.host.append(element);
  };

  it('leaves the view of a design with no person where the user moved it when the body could have arrived', async () => {
    serveSkin();
    const w = workspace();
    // Panned well to the side, the two plates are out of view.
    for (let i = 0; i < 12; i++) w.press('ArrowLeft');
    const moved = w.scene.snapshot().camera;
    await loadBodySkin();
    await Promise.resolve();
    w.flush();
    expect(w.scene.snapshot().camera).toEqual(moved);
    expect(w.canvas.dataset.bodyShown).toBeUndefined();
    w.scene.dispose();
  });

  it('frames the person above a sheet that leaves too little room under the notes, leaving the notes over them', async () => {
    serveSkin();
    const w = workspace();
    // A short window, 500 px tall: the inspector as a sheet over its bottom 300 px, the notes reaching 150 px down.
    w.resize(1200, 500);
    over(w, 'task-panel', new DOMRect(0, 200, 1200, 300));
    over(w, 'person-chip', new DOMRect(12, 12, 320, 138));
    w.scene.setHand(null, standing());
    await loadBodySkin();
    await Promise.resolve();
    expect(w.canvas.dataset.bodyShown).toBe('standing');
    w.scene.fit();
    w.flush();
    // Framed in the 200 px above the sheet, not the 50 px that would be left under the notes, which could not hold them.
    const crown = w.screen([0, 0, 1750]).clientY, soles = w.screen([0, 0, 0]).clientY;
    expect(crown).toBeGreaterThanOrEqual(0);
    expect(soles).toBeLessThanOrEqual(200);
    expect(soles - crown).toBeGreaterThan(50);
    w.scene.dispose();
  });

  it('does not say a hand is worn at the wrist when the person has a worn arm frame but no hand is drawn', () => {
    // Intent: an arm measured without hand sizes is worn on the person, who keeps the body's own hand; the view must
    // not report a lifelike hand at the wrist that it does not draw.
    const w = workspace();
    w.scene.setHand(null, { ...standing(), armFrame: new Matrix4().makeTranslation(593, 0, 1432) });
    expect(w.canvas.dataset.handWorn).toBeUndefined();
    w.scene.dispose();
  });
});
