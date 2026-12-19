/* Standard keys and retaining rings, and the checks of them: the tables against the published figures,
 * and the arithmetic against the same worked by hand. */
import { describe, expect, it } from 'vitest';
import { unitsFor } from '../units/units';
import { judgeKey, judgeRing, partYield } from './shaftCheck';
import { keyName, keyProblem, keySeat, keyYieldMpa, ringDiametersMm, ringName, ringProblem, ringSize } from './shaftStandards';
import { newShaftPart } from '../precision/partAuthoring';

const units = unitsFor('metric');

describe('parallel keys', () => {
  it('takes the DIN 6885 section from the shaft diameter, a band ending at its upper size', () => {
    expect(keySeat('din6885', 20)).toMatchObject({ widthMm: 6, heightMm: 6, shaftDepthMm: 3.5, hubDepthMm: 2.8, shaftFloorMm: 6.5, hubFloorMm: 12.8 });
    expect(keySeat('din6885', 22)).toMatchObject({ widthMm: 6 });
    expect(keySeat('din6885', 22.5)).toMatchObject({ widthMm: 8, heightMm: 7 });
    expect(keySeat('din6885', 6)).toBeUndefined();
    expect(keyProblem('din6885', 120)).toBe('DIN 6885 has no key for a 120 mm diameter: its keys are for over 6 mm up to 110 mm.');
    expect(keySeat('din6885', 20)!.lengthsMm).toEqual([14, 16, 18, 20, 22, 25, 28, 32, 36, 40, 45, 50, 56, 63, 70]);
  });

  it('sits a B17.1 inch keyseat half the key below the chord', () => {
    const seat = keySeat('asme-b17.1', 25.4)!;
    const chord = 12.7 - Math.sqrt(12.7 ** 2 - (6.35 / 2) ** 2);
    expect(seat.widthMm).toBeCloseTo(6.35, 4);
    expect(12.7 - seat.shaftFloorMm).toBeCloseTo(chord + 3.175, 3);
    expect(seat.hubFloorMm - seat.shaftFloorMm).toBeCloseTo(6.35 + 0.127, 3);
    expect(seat.lengthsMm).toBeUndefined();
    expect(keyName({ standard: 'asme-b17.1', form: 'B', lengthMm: 25.4 }, seat)).toBe('0.25 × 0.25 × 1 in parallel key, ASME B17.1 form B');
  });

  it('takes key steel by the height of the key', () => {
    expect(keyYieldMpa('C45+C', 6)).toBe(565);
    expect(keyYieldMpa('C45+C', 12)).toBe(500);
    expect(keyYieldMpa('S235JRC+C', 6)).toBe(355);
  });

  const reference = { component: 'key', standard: 'din6885', form: 'A', lengthMm: 25, grade: 'C45+C' } as const;
  const own = { mpa: 250, from: 'Low-carbon steel' };
  const key = (check: Parameters<typeof judgeKey>[0]['check'], part: typeof own | null = own, factor = 2) =>
    judgeKey({ units, factor, diameterMm: 20, material: [{ fromMm: 0, toMm: 100 }], atMm: 20, internal: false, reference, check, own: part ?? undefined })!;

  it('judges shear and the bearing on both keyseats as torques', () => {
    const result = key({ torqueNm: 40, matingStrengthMpa: 250 });
    const length = 25 - 6, chord = 10 - Math.sqrt(100 - 9);
    const shear = 0.577 * 565 * 6 * length * 10 / 1000, shaft = (3.5 - chord) * length * 250 * 10 / 1000, hub = 2.5 * length * 250 * 10 / 1000;
    expect(result.state).toBe('pass');
    expect(result.caution).toBeUndefined();
    expect(result.figures!.rows.map(row => row.name)).toEqual(['Key shear', 'Shaft keyseat bearing', 'Hub keyseat bearing']);
    result.figures!.rows.forEach((row, i) => expect(row.share).toBeCloseTo(80 / [shear, shaft, hub][i], 9));
    expect(result.why).toContain('times the load');
    expect(result.figures!.rows[0].note).toContain('19 mm of key, all of it in the hub');
  });

  it('fails inside the factor and past the limit, and says which limit is weakest', () => {
    expect(key({ torqueNm: 40 }, own, 4)).toMatchObject({ state: 'fail', why: expect.stringContaining('Inside the safety factor of 4') });
    expect(key({ torqueNm: 200 })).toMatchObject({ state: 'fail', why: expect.stringContaining('The key fails: shaft keyseat bearing'), fix: expect.any(String) });
  });

  it('is cautious about a hub whose strength was not stated, and unchecked with no strength at all', () => {
    expect(key({ torqueNm: 40 })).toMatchObject({ state: 'pass', caution: 'The hub is not checked: state its yield strength.' });
    expect(key({ torqueNm: 40 }, null)).toMatchObject({ state: 'not-checked' });
    // A shear failure is still a failure with the shaft's strength unknown.
    expect(key({ torqueNm: 900 }, null)).toMatchObject({ state: 'fail' });
    expect(key({ torqueNm: 0 })).toBeUndefined();
  });
});

describe('a key longer than its hub', () => {
  it('carries load over the hub only', () => {
    const judged = (hubMm: number) => judgeKey({
      units, factor: 1, diameterMm: 20, material: [{ fromMm: 0, toMm: hubMm }], atMm: 0, internal: true, own: { mpa: 250, from: 'Low-carbon steel' }, check: { torqueNm: 150 },
      reference: { component: 'key', standard: 'din6885', form: 'B', lengthMm: 100, grade: 'C45+C' },
    })!;
    // 2.5 mm of key on a 15 mm hub at 250 MPa and a 10 mm radius: 93.75 N·m. On 100 mm it is 625.
    expect(judged(15)).toMatchObject({ state: 'fail', fix: expect.stringContaining('longer hub') });
    expect(judged(15).figures!.rows.find(row => row.name === 'Hub keyseat bearing')!.share).toBeCloseTo(150 / 93.75, 9);
    expect(judged(100).state).toBe('pass');
    expect(judged(100).figures!.rows[0].note).not.toContain('hub');
  });
});

describe('retaining rings', () => {
  it('holds DIN 471 as published', () => {
    expect(ringDiametersMm[0]).toBe(3);
    expect(ringDiametersMm.at(-1)).toBe(100);
    expect(ringSize(20)).toEqual({
      diameterMm: 20, ringThicknessMm: 1.2, grooveDiameterMm: 19, grooveWidthMm: 1.3, edgeMarginMm: 1.5,
      grooveLoadN: 5060, ringLoadN: 17100, chamferMm: 1.5, ringLoadChamferedN: 3850,
    });
    expect(ringName(20)).toBe('DIN 471 - 20 × 1.2 retaining ring');
    expect(ringProblem(23)).toBe('DIN 471 has no ring for a 23 mm shaft in this table. The nearest sizes are 22 mm and 24 mm.');
  });

  const ring = (axialN: number, more: Partial<Parameters<typeof judgeRing>[0]> = {}, abutment: 'sharp' | 'chamfered' = 'sharp') =>
    judgeRing({ units, factor: 2, diameterMm: 20, material: [{ fromMm: 0, toMm: 100 }], atMm: 1.5, check: { axialN, abutment }, own: { mpa: 250, from: 'Low-carbon steel' }, ...more });

  it('scales the groove to the shaft it is cut in and takes the chamfered figure for a chamfer', () => {
    const sharp = ring(2000)!;
    expect(sharp.state).toBe('pass');
    expect(sharp.figures!.rows.map(row => [row.name, row.share])).toEqual([['Ring', 4000 / 17100], ['Groove', 4000 / (5060 * 250 / 200)]]);
    expect(ring(2000, {}, 'chamfered')).toMatchObject({ state: 'fail', why: expect.stringContaining('ring takes') });
  });

  it('fails a groove too near the end, whether or not a load is stated', () => {
    expect(ring(100, { atMm: 1 })).toMatchObject({ state: 'fail', why: expect.stringContaining('DIN 471 asks for at least') });
    expect(judgeRing({ units, factor: 2, diameterMm: 20, material: [{ fromMm: 0, toMm: 100 }], atMm: 1, check: undefined, own: undefined })).toMatchObject({ state: 'fail' });
    expect(judgeRing({ units, factor: 2, diameterMm: 20, material: [{ fromMm: 0, toMm: 100 }], atMm: 1.5, check: undefined, own: undefined })).toBeUndefined();
    // 98 along a 100 mm shaft, a 1.3 mm groove leaves 0.7 mm at the far end; at 97.2 it leaves the 1.5 asked for.
    expect(ring(100, { atMm: 98 })).toMatchObject({ state: 'fail', why: expect.stringContaining('0.7 mm') });
    expect(ring(100, { atMm: 97.2 })).toMatchObject({ state: 'pass' });
    expect(ring(2000, { own: undefined })).toMatchObject({ state: 'not-checked' });
  });
});

it('reads a part’s yield strength from its material', () => {
  expect(partYield(newShaftPart('Shaft'))).toEqual({ mpa: 250, from: 'Low-carbon steel' });
});
