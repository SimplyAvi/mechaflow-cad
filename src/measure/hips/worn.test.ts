/* The suit as the 3D view draws it on the lifelike body, against what the captain asked of it: that it is never in the way,
 * and that what is shown is the suit the standard checked. */
import { describe, expect, it } from 'vitest';
import { sectionOf } from '../../body/lifelike/body';
import { METRIC, US_CUSTOMARY, type Units } from '../../units/units';
import { hipsDesign, WEARERS } from './design';
import { play } from './scenarios';
import { wornAt, type WornSuit } from './worn';

const length = (points: readonly number[][]) => points.slice(1).reduce((sum, q, i) => sum + Math.hypot(q[0]! - points[i]![0]!, q[1]! - points[i]![1]!, q[2]! - points[i]![2]!), 0);
const line = (suit: WornSuit, id: string) => suit.lines.find(item => item.id === id)!;

describe.each(WEARERS.map(wearer => [wearer.name, hipsDesign(wearer)] as const))('the hip assist drawn on the %s wearer', (_, design) => {
  const seated = design.moves.rise.samples[0]!, standing = design.moves.rise.samples.at(-1)!;

  // The captain: "make sure the stuff isn't in the way".
  it('leaves the seat free: seated on the front of the chair, nothing of the suit is between the wearer and the seat', () => {
    const suit = wornAt(design, seated, [0, 0], ['loose', 'loose'], { chair: true, suit: true }, METRIC);
    const seat = suit.boxes.find(box => box.id === 'chair-seat')!;
    const top = seat.at[2] + seat.sizeMm[2] / 2, front = seat.at[0] + seat.sizeMm[0] / 2, back = seat.at[0] - seat.sizeMm[0] / 2;
    const over = [...suit.lines.flatMap(item => item.points), ...suit.boxes.filter(box => box.kind === 'part').map(box => box.at)]
      .filter(point => point[0] >= back && point[0] <= front);
    expect(over.length).toBeGreaterThan(0);
    // The hip arc's 15 mm over the seat is the standard's own seat check (design.ts SEAT_CLEARANCE_MM).
    expect(Math.min(...over.map(point => point[2])) - top).toBeGreaterThanOrEqual(15);
  });

  it('leaves the front and top of the thighs to the hands: every cord and frame runs outside the thigh', () => {
    const suit = wornAt(design, standing, [0, 0], ['loose', 'loose'], { chair: false, suit: true }, METRIC);
    const thigh = sectionOf(design.skeleton, 'thigh');
    const outside = Math.abs(thigh.atMm[1]) + thigh.widthMm / 2;
    // Where each cord and frame crosses the height of the thigh's widest cut.
    const z = thigh.atMm[2];
    const crossing = suit.lines.filter(item => item.kind === 'cord' || item.kind === 'frame').flatMap(item => item.points.slice(1).flatMap((b, i) => {
      const a = item.points[i]!;
      if ((a[2] - z) * (b[2] - z) > 0 || a[2] === b[2]) return [];
      return [a[1] + (b[1] - a[1]) * (z - a[2]) / (b[2] - a[2])];
    }));
    // Both cords and both knee frames' bars.
    expect(crossing.length).toBeGreaterThanOrEqual(4);
    for (const y of crossing) expect(Math.abs(y)).toBeGreaterThan(outside);
  });

  // The scenario without the suit shows what happens with none worn; drawing the suit there would show the opposite.
  it('draws only the body and the chair where no suit is worn', () => {
    const bare = wornAt(design, standing, [0, 0], ['loose', 'loose'], { chair: true, suit: false }, METRIC);
    expect([bare.lines.length, bare.labels.length]).toEqual([0, 0]);
    const ids = bare.boxes.map(box => box.id);
    expect(ids).toContain('chair-seat');
    expect(ids.filter(id => !id.startsWith('chair-'))).toEqual([]);
  });

  // Asked: the wearer's flesh presses onto the seat. It is pressed onto the seat that is drawn, with or without the suit,
  // or the wearer would be drawn sitting in the chair's seat or over it.
  it('gives the top of the chair’s seat as drawn for the wearer’s flesh to be pressed onto, and none without a chair', () => {
    const suit = wornAt(design, seated, [0, 0], ['loose', 'loose'], { chair: true, suit: true }, METRIC);
    const drawn = suit.boxes.find(box => box.id === 'chair-seat')!;
    const top = [drawn.at[0] - drawn.sizeMm[0] / 2, drawn.at[1] - drawn.sizeMm[1] / 2, drawn.at[0] + drawn.sizeMm[0] / 2, drawn.at[1] + drawn.sizeMm[1] / 2, drawn.at[2] + drawn.sizeMm[2] / 2];
    const given = (seat: WornSuit['seat']) => [...seat!.low, ...seat!.high, seat!.topMm];
    given(suit.seat).forEach((value, i) => expect(value).toBeCloseTo(top[i]!, 6));
    expect(given(wornAt(design, seated, [0, 0], ['loose', 'loose'], { chair: true, suit: false }, METRIC).seat)).toEqual(given(suit.seat));
    expect(wornAt(design, seated, [0, 0], ['loose', 'loose'], { chair: false, suit: true }, METRIC).seat).toBeUndefined();
  });

  // The stair is drawn where the wearer walks it: a foot standing on a step stands on the step drawn under it.
  it('draws the stair under each foot standing on it, going up and going down', () => {
    for (const way of ['up', 'down'] as const) {
      for (const sample of design.stairs[way].move.samples.filter((_, i) => i % 10 === 0)) {
        const stair = wornAt(design, sample, [0, 0], ['loose', 'loose'], { chair: false, suit: true, stairs: way }, METRIC).boxes.filter(box => box.kind === 'stair');
        sample.legs.forEach((leg, i) => {
          if (!leg.grounded) return;
          const [x, z] = sample.points.legs[i].sole.ball.map(v => v * 1000) as [number, number];
          const under = stair.find(box => Math.abs(x - box.at[0]) <= box.sizeMm[0] / 2);
          expect(Math.abs(z - (under ? under.at[2] + under.sizeMm[2] / 2 : 0))).toBeLessThan(1);
        });
      }
    }
  });

  it('draws each cord lengthening seated by what the standard reckons: its levers times the joints’ bends', () => {
    const drawn = (sample: typeof seated) => length(line(wornAt(design, sample, [0, 0], ['loose', 'loose'], { chair: false, suit: true }, METRIC), 'cord-L').points);
    const { lumbar, hip, knee } = design.levers;
    const expected = (lumbar * seated.lumbar + hip * seated.legs[0].hip + knee * seated.legs[0].knee) * 1000;
    expect(Math.abs(drawn(seated) - drawn(standing) - expected)).toBeLessThan(0.01 * expected);
  });
});

// Asked: in a US customary project the cords' labels in the view read pounds-force, as the overseer's tablet beside them
// does: rounded to the newton, as in metric, then 4.4482216152605 N to the lbf.
it('labels each cord with its pull in the project’s units', () => {
  const design = hipsDesign(WEARERS[1]);
  const shown = play(design, 'stand-up').frames.find(frame => frame.t >= 2)!;
  const labels = (units: Units) => wornAt(design, shown.sample, shown.tension, shown.state, { chair: true, suit: true }, units).labels
    .map(label => label.text).filter(text => text.includes(' cord '));
  const newtons = shown.tension.map(Math.round);
  expect(Math.min(...newtons), 'both cords pull as the wearer rises').toBeGreaterThan(0);
  expect(labels(METRIC)).toEqual([`Left cord ${newtons[0]} N`, `Right cord ${newtons[1]} N`]);
  const pounds = labels(US_CUSTOMARY).map(text => /^(Left|Right) cord ([\d.]+) lbf$/.exec(text));
  expect(pounds.map(match => match?.[1])).toEqual(['Left', 'Right']);
  pounds.forEach((match, i) => expect(Number(match?.[2])).toBeCloseTo(newtons[i]! / 4.4482216152605, 1));
});
