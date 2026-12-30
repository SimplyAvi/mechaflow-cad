/* The hip assist standard on its simulated wearers. The captain asked for a suit that helps a person stand up by lifting
 * the chest, engaging the core, hips and legs, keeps the legs stable, and lets a person see, stop and repair a fault; then
 * asked that it use no motors, low cable tension and light parts, stay out of the way, and follow how people stand up, so
 * that with some training the wearer gets up by themselves; then asked for cords that press under 4.2 kPa seated upright
 * while still giving the rise its help. */
import { describe, expect, it } from 'vitest';
import { itemById } from '../../library/catalog';
import { unitsFor } from '../../units/units';
import { gramsPerMetre, PULL_CAP_N, TUBE, TUBE_EA, WEARERS } from './design';
import { peakEffort, type Run } from './sim';
import { hipsStandard } from './standard';

const standards = WEARERS.map(wearer => hipsStandard(wearer));

describe('the hip assist standard', () => {
  it('passes every check for each simulated wearer', () => {
    for (const standard of standards) {
      expect(standard.failures.map(check => check.id)).toEqual([]);
      expect(standard.code).toMatch(/^HU2-[0-9A-F]{4}-[0-9A-F]{4}$/);
    }
  });

  it('holds the checks the captain’s words ask for', () => {
    // Standing up by themselves, and again after training without the suit; a low pull and a light suit; out of the way of
    // sitting, a table, a chair's arms and walking; steady legs; each fault drilled through the monitor; and stairs up and
    // down.
    const ids = standards[1]!.checks.map(check => check.id);
    expect(ids).toEqual(expect.arrayContaining([
      'stands', 'sits', 'weaned', 'core', 'no-false-alerts', 'low-pull', 'mass', 'seat', 'table', 'armrests', 'walking', 'hook-on', 'catch',
      'drill-cord-off', 'drill-tube-tears', 'drill-second-tube-tears', 'drill-breakaway', 'drill-let-go', 'drill-fall-back', 'drill-fall-forward', 'drill-tries',
      'stairs-quiet', 'stairs-links',
    ]));
  });

  it('names each band grade of the training table in words', () => {
    // The clinician and the wearer read these grades, so each is named as people say it, never as a count of thirds.
    const training = standards[1]!.steps.find(step => step.id === 'training')!;
    expect(training.tables[0]!.rows.map(row => row.label)).toEqual(['The band as fitted', 'Two thirds of its stiffness', 'One third of its stiffness', 'No suit']);
  });

  it('gives one design code to one wearer, and another to another', () => {
    expect(hipsStandard(WEARERS[1]).code).toBe(standards[1]!.code);
    expect(standards[0]!.code).not.toBe(standards[1]!.code);
  });
});

describe('one knee weaker than the other', () => {
  // Each leg is worked on its own, so a wearer with one knee weaker (Christiansen et al. 2013: 49% of the other's strength a
  // month after a knee replacement) uses more of that knee's strength, and putting less weight on its foot moves the work
  // to the other leg. Shared equally, both knees would carry the same moment and the shift would change neither.
  const { weak } = standards[1]!.design;
  const knee = (run: Run, leg: 0 | 1) => peakEffort(run, 'knee', leg);

  it('works the weaker knee harder than the stronger one with the weight even, and shifting weight off it eases it and loads the other', () => {
    expect(knee(weak.even, 0)).toBeGreaterThan(knee(weak.even, 1));
    expect(knee(weak.shifted, 0)).toBeLessThan(knee(weak.even, 0));
    expect(knee(weak.shifted, 1)).toBeGreaterThan(knee(weak.even, 1));
  });
});

describe('the suit’s rope', () => {
  // A rope with no weight in the library would add no mass to the worn body and let the suit pass its mass check unweighed.
  const rope = itemById('cable-amsteel-blue-7-64')!;

  it('weighs its rope by the weight a metre its library entry gives', () => {
    expect(gramsPerMetre(rope)).toBeCloseTo(4.5, 9);
  });

  it('will not weigh a rope whose library entry gives no weight', () => {
    expect(() => gramsPerMetre({ ...rope, facts: rope.facts!.filter(([name]) => name !== 'Weight') })).toThrow('AmSteel-Blue, 7/64 in gives no weight a metre');
  });
});

describe('sitting hooked on', () => {
  // Sitting upright with the cords hooked on lasts as long as the wearer sits, and a band round the waist is tolerated all
  // day at only 4.2 kPa (Lee et al. 2020), so the cords are fitted to keep every strap under it seated upright.
  const standard = standards[1]!;
  const shank = standard.design.fitting.find(piece => piece.id === 'shank-cuff')!;

  it('checks each strap’s pressure seated', () => {
    expect(standard.checks.filter(check => check.id.startsWith('seated-')).map(check => check.id)).toEqual(['seated-hip-belt', 'seated-thigh-cuff', 'seated-shank-cuff']);
  });

  it('loads the shank cuff with one cord’s seated pull, over its half girth', () => {
    // One cord ends at each shank cuff, and a strap's force is taken over half its girth.
    expect(shank.seatedN).toBeCloseTo(standard.design.pulls.seated, 9);
    expect(shank.seatedKPa).toBeCloseTo(standard.design.pulls.seated / ((shank.girthMm! / 2) * shank.widthMm!) * 1000, 9);
  });

  it('keeps every strap under 4.2 kPa seated upright for each wearer while the cords still pull their most to stand', () => {
    // The ask: cords that press under 4.2 kPa seated upright while still giving the rise its help, so the wearer sits a
    // while hooked on instead of pulling the tabs.
    for (const { design } of standards) {
      for (const piece of design.fitting.filter(item => item.seatedKPa !== null)) expect(piece.seatedKPa, `${design.wearer.heightMm} mm wearer, ${piece.id}`).toBeLessThan(4.2);
      expect(design.pulls.peak).toBeCloseTo(PULL_CAP_N, 6);
    }
    const fitting = standard.steps.find(step => step.id === 'fitting')!;
    expect(fitting.decided).toContainEqual({ label: 'Sitting hooked on', value: { text: expect.stringMatching(/^As long as the wearer likes, seated upright: no waist or leg strap presses over 4\.2 kPa/) } });
  });

  // Found in a code review: the cords hang about 100 N leaning to a table (20 degrees), twice what they pull upright, and
  // the thigh cuffs then press 8 to 8.7 kPa, so "as long as they like" holds for sitting upright only.
  it('works the pressure leaning to a table and says the all-day claim is for sitting upright', () => {
    for (const { design } of standards) {
      expect(design.pulls.table, `${design.wearer.heightMm} mm wearer`).toBeGreaterThan(95);
      expect(design.pulls.table).toBeLessThan(105);
      const thigh = design.fitting.find(piece => piece.id === 'thigh-cuff')!;
      expect(thigh.tableKPa!).toBeGreaterThan(7.9);
      expect(thigh.tableKPa!).toBeLessThan(8.8);
      expect(thigh.tableKPa).toBeCloseTo(thigh.tableN! / ((thigh.girthMm! / 2) * thigh.widthMm!) * 1000, 9);
    }
    const fitting = standard.steps.find(step => step.id === 'fitting')!;
    expect(fitting.decided.find(item => item.label === 'Sitting hooked on')!.value).toEqual({ text: expect.stringMatching(/seated upright: no waist or leg strap presses over 4\.2 kPa; leaning to a table they press up to 8\.\d kPa/) });
    expect(JSON.stringify(fitting.why)).toContain('pulls the tabs before leaning to a table');
  });
});

describe('the bands cut to the stiffness the design simulates', () => {
  // Found in a code review: a band was cut to the length where one tube stretches its strain limit, so n tubes side by side
  // were n times stiffer than the design's k (the middling wearer's first band 845 N/m against 617). n tubes of cut length L
  // stiffen at n·E·A/L, E·A being 66.35 N a tube.
  it('takes one tube’s E·A as 66.35 N', () => {
    expect(TUBE_EA).toBeCloseTo(66.35, 2);
  });

  it('cuts every band to the length at which its tubes’ stiffness is the design’s, and no shorter than its strain limit allows', () => {
    for (const { design } of standards) {
      const { band, cords } = design;
      const bands = [
        { tubes: band.tubes, restMm: band.restMm, k: cords.stiffness },
        ...(cords.second && band.second ? [{ tubes: band.second.tubes, restMm: band.second.restMm, k: cords.second.stiffness }] : []),
        { tubes: band.steadyTubes, restMm: band.steadyRestMm, k: cords.steadyStiffness },
      ];
      for (const b of bands) {
        const label = `${design.wearer.heightMm} mm wearer, ${b.tubes} tubes ${b.restMm.toFixed(1)} mm`;
        expect(b.tubes * 66.35 / (b.restMm / 1000), label).toBeCloseTo(b.k, 0);
        // The band's link carries `limit`, at most n·E·A, so at stiffness k it stretches limit/k, within the tube's strain.
        expect((b.tubes * 66.35) / b.k / (b.restMm / 1000), label).toBeCloseTo(1, 4);
        expect(b.restMm * TUBE.maxStrain / 1000, label).toBeGreaterThanOrEqual(b.tubes * 66.35 / b.k - 1e-9);
      }
    }
  });

  it('cuts the middling wearer’s bands to 215, 126 and 59 mm at 617, 1054 and 4500 N/m', () => {
    const { band, cords } = standards[1]!.design;
    expect(band.tubes).toBe(2);
    expect(band.restMm).toBeCloseTo(2 * 66.35 / 616.7 * 1000, 0);
    expect(Math.round(cords.stiffness)).toBe(617);
    expect(Math.round(cords.second!.stiffness)).toBe(1054);
    expect(Math.round(band.second!.restMm)).toBe(126);
    expect(band.steadyTubes).toBe(4);
    expect(cords.steadyStiffness).toBe(4500);
    expect(Math.round(band.steadyRestMm)).toBe(59);
  });
});

describe('the stairs step in US customary', () => {
  // The captain asked that a US customary project show what each standard's step decided and why in inches and
  // pounds-force (docs/units.md). Each Why line is converted as the panel shows it, which turned only the first of two
  // per-kilogram knee moments, so one sentence compared 10.1 lbf·in a kilogram with a bare 0.95. The middling wearer's
  // knee strength is 0.95 N·m a kilogram and older adults make 1.14 going up this stair (Hood 2012): 120% of it.
  const stairs = standards[1]!.steps.find(step => step.id === 'stairs')!;

  it('compares older adults’ knee going up the stair with the wearer’s strength in a figure that needs no unit', () => {
    expect(stairs.why.map(unitsFor('us').prose)).toContain('Going up this stair, older adults’ knees make 120% of this wearer’s knee strength (Hood 2012).');
  });
});
