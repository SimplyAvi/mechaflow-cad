import { describe, expect, it } from 'vitest';
import { mf1 } from './design';
import { carModel, drawing, viewOf, type Drawn, type Face, type Solid, type Vec } from './modelSketch';

/* The car lab was asked for a "linked model thumbnail": pick a part and "the model on the left lights its system" and
 * "shows where it sits". These hold that every system of the parts list has a place in the model, that the places
 * follow the MF-1's own dimensions and layout, and that turning the model turns what is drawn. */

const model = carModel(mf1.car);
const named = (name: string): Solid => model.solids.find(solid => solid.name === name)!;
const span = (solid: Solid, axis: 0 | 1 | 2): number => solid.max[axis] - solid.min[axis];
const middle = (solid: Solid, axis: 0 | 1 | 2): number => (solid.max[axis] + solid.min[axis]) / 2;

describe('the model’s places', () => {
  it('has one for every system of the parts list, the body being the skin itself, and for nothing else', () => {
    const placed = new Set(['body', ...model.solids.map(solid => solid.system)]);
    expect(placed).toEqual(new Set(mf1.systems.map(system => system.id)));
    expect(model.shell.length).toBeGreaterThan(0);
  });

  it('keeps every block and wheel inside the car’s length, width and height', () => {
    // 4,300 mm long, 1,790 mm wide, 1,450 mm high.
    for (const solid of model.solids) {
      expect([solid.name, solid.min[0] >= 0, solid.max[0] <= 4300]).toEqual([solid.name, true, true]);
      expect([solid.name, solid.min[1] >= -895, solid.max[1] <= 895]).toEqual([solid.name, true, true]);
      expect([solid.name, solid.min[2] >= 0, solid.max[2] <= 1450]).toEqual([solid.name, true, true]);
    }
  });

  it('draws the body as long, as wide and as far off the road as the design says', () => {
    const points = model.shell.flatMap(face => face.points);
    const reach = (axis: 0 | 1 | 2): [number, number] => [Math.min(...points.map(point => point[axis])), Math.max(...points.map(point => point[axis]))];
    // The skin is drawn from 1 % to 99 % of the 4,300 mm length.
    expect(reach(0)[0]).toBeCloseTo(43, 0);
    expect(reach(0)[1]).toBeCloseTo(4257, 0);
    expect(reach(1)).toEqual([-895, 895]);
    // 140 mm of ground clearance; the roof crowns within 1 % of the 1,450 mm height.
    expect(reach(2)[0]).toBeCloseTo(140, 0);
    expect(Math.abs(reach(2)[1] - 1450)).toBeLessThan(14.5);
  });

  it('stands a 205/55 R16 wheel on the road at each end of each axle', () => {
    // 16 in × 25.4 + 2 × 55 % of 205 mm = 631.9 mm; axles 880 mm and 880 + 2,640 mm back; tracks 1,550 and 1,545 mm.
    const wheels = ['front left wheel', 'front right wheel', 'rear left wheel', 'rear right wheel'].map(named);
    expect(wheels.map(wheel => [middle(wheel, 0), middle(wheel, 1)])).toEqual([[880, 775], [880, -775], [3520, 772.5], [3520, -772.5]]);
    for (const wheel of wheels) {
      expect(span(wheel, 2)).toBeCloseTo(631.9, 1);
      expect(span(wheel, 1)).toBeCloseTo(205, 6);
      expect(wheel.min[2]).toBeCloseTo(0, 6);
    }
  });

  it('gives the brake discs the design’s sizes: 280 by 25 mm in front, 272 by 10 mm behind', () => {
    expect([span(named('front left brake disc'), 2), span(named('front left brake disc'), 1)]).toEqual([280, 25]);
    expect([span(named('rear right brake disc'), 2), span(named('rear right brake disc'), 1)]).toEqual([272, 10]);
  });

  it('turns the panels of the body’s skin to face away from the body: the roof’s up, the floor’s down, each side’s outward', () => {
    // The two ends of the skin have a corner for every point of a cross-section; a panel has four.
    const panels = model.shell.filter(face => face.points.length === 4);
    const where = (axis: 0 | 1 | 2, test: (at: number) => boolean): Face[] => panels.filter(face => face.points.every(point => test(point[axis])));
    // Within 50 mm of the 1,450 mm height, at the 140 mm ground clearance, and at half the 1,790 mm width on each side.
    const roof = where(2, z => z > 1400), floor = where(2, z => z < 141), left = where(1, y => y === 895), right = where(1, y => y === -895);
    for (const group of [roof, floor, left, right]) expect(group.length).toBeGreaterThan(0);
    for (const face of roof) expect(face.normal[2]).toBeGreaterThan(0.9);
    for (const face of floor) expect(face.normal[2]).toBeLessThan(-0.9);
    for (const face of left) expect(face.normal[1]).toBeGreaterThan(0.9);
    for (const face of right) expect(face.normal[1]).toBeLessThan(-0.9);
  });

  it('lays the engine across the car over the front axle, with the drive shafts on that axle', () => {
    expect(mf1.car.layout).toBe('Transverse front engine, front-wheel drive');
    const engine = named('engine block'), shafts = named('drive shafts');
    expect(engine.min[0] < 880 && engine.max[0] > 880).toBe(true);
    expect(span(engine, 1)).toBeGreaterThan(span(engine, 0));
    expect(shafts.min[0] < 880 && shafts.max[0] > 880).toBe(true);
  });
});

describe('the model as drawn', () => {
  const nose: Vec = [0, 0, 700], tail: Vec = [4300, 0, 700], left: Vec = [2150, 895, 700], right: Vec = [2150, -895, 700];
  const order = (yaw: number): string[] => drawing(model, yaw, 216, 122).solids.map(solid => solid.name);

  it('shows the car from its left side, nose to the left, before it is turned', () => {
    const { place } = viewOf(model, 0, 216, 122);
    expect(place(nose)[0]).toBeLessThan(place(tail)[0]);
    expect(place(left)[2]).toBeGreaterThan(place(right)[2]);
  });

  it('shows the other side once it is turned half way round', () => {
    const { place } = viewOf(model, 180, 216, 122);
    expect(place(nose)[0]).toBeGreaterThan(place(tail)[0]);
    expect(place(right)[2]).toBeGreaterThan(place(left)[2]);
  });

  it('keeps the whole car inside the drawing at every turn', () => {
    const corners: Vec[] = [0, 4300].flatMap(x => [-895, 895].flatMap(y => [0, 1450].map((z): Vec => [x, y, z])));
    for (let yaw = 0; yaw < 360; yaw += 15) {
      const { place } = viewOf(model, yaw, 216, 122);
      for (const corner of corners) {
        const [across, down] = place(corner);
        expect([yaw, across >= 0 && across <= 216, down >= 0 && down <= 122]).toEqual([yaw, true, true]);
      }
    }
  });

  it('draws what is farther from the eye first, so what is nearer covers it', () => {
    expect(order(0).indexOf('front right wheel')).toBeLessThan(order(0).indexOf('front left wheel'));
    expect(order(180).indexOf('front left wheel')).toBeLessThan(order(180).indexOf('front right wheel'));
  });

  it('draws the three faces of a block that face the eye: seen from the front left, its top, its left and its front', () => {
    const engine = drawing(model, 40, 216, 122).solids.find(solid => solid.name === 'engine block')!;
    expect(engine.faces.map(face => face.tone).sort()).toEqual(['end', 'side', 'top']);
  });

  it('splits the body’s skin into the part behind everything and the part in front, each panel in one of them', () => {
    const drawn = drawing(model, 40, 216, 122);
    expect(drawn.far.length + drawn.near.length).toBe(model.shell.length);
    expect(drawn.far.length).toBeGreaterThan(0);
    expect(drawn.near.length).toBeGreaterThan(0);
  });

  it('puts the end of the skin that faces the eye in the part in front: from ahead of the car the nose’s, drawn lower than the tail’s', () => {
    const drawn = drawing(model, 90, 216, 122);
    // How far down the drawing each end of the skin is. An end has more corners than the four of a panel.
    const ends = (faces: readonly Drawn[]): number[] => faces.map(face => face.points.split(' ').map(point => Number(point.split(',')[1])))
      .filter(downs => downs.length > 4).map(downs => downs.reduce((sum, down) => sum + down, 0) / downs.length);
    expect([ends(drawn.near).length, ends(drawn.far).length]).toEqual([1, 1]);
    // An eye above the car sees what is nearer to it lower in the picture.
    expect(ends(drawn.near)[0]).toBeGreaterThan(ends(drawn.far)[0]!);
  });
});
