/* Seal sizes, the groove each one wants and whether a ring is squeezed and stretched within limits.
 * The expected figures are read from the two cited documents, not from the code. */
import { describe, expect, it } from 'vitest';
import { newPart, type GroovePlacement, type SealReference } from '../precision/documents';
import { draftOf, fittingSeal, grooveSpec, type GrooveDraft } from '../precision/featureDraft';
import { componentSources } from './standards';
import { as568Sizes, glandFor, grooveOf, grooveProblem, judgeGroove, measureText, sealForSurface, sealName, sealSize } from './seals';

const dash = (value: string): SealReference => ({ series: 'as568', dash: value });
const metric = (crossSectionMm: number, insideDiameterMm: number): SealReference => ({ series: 'metric', crossSectionMm, insideDiameterMm });
const face: GroovePlacement = { on: 'face', at: [0, 0], path: { shape: 'circle' }, pressure: 'internal' };
const round: GroovePlacement = { on: 'round', offsetMm: 10 };
const measures = (spec: Parameters<typeof judgeGroove>[0], surface: Parameters<typeof judgeGroove>[1] = null) =>
  Object.fromEntries(judgeGroove(spec, surface)!.measures.map(item => [item.id, item]));

describe('seal sizes', () => {
  it('lists AS568 rings with the published inside diameter and cross-section', () => {
    expect(as568Sizes).toHaveLength(346);
    expect(sealSize(dash('214'))).toEqual({ insideDiameterMm: 24.994, crossSectionMm: 3.53 });
    expect(sealSize(dash('004'))).toEqual({ insideDiameterMm: 1.778, crossSectionMm: 1.78 });
    expect(sealSize(dash('475'))).toEqual({ insideDiameterMm: 658.876, crossSectionMm: 6.99 });
    expect(sealSize(dash('999'))).toBeNull();
    expect(sealSize(metric(4, 20))).toBeNull();
  });

  it('cites a source for every published groove', () => {
    for (const seal of [dash('214'), metric(2.65, 20)]) {
      const gland = glandFor(seal, 'face')!;
      expect(componentSources.find(source => source.id === gland.sourceId)?.url).toMatch(/^https:/);
    }
  });

  it('names what to buy', () => {
    expect(sealName(dash('214'))).toBe('AS568-214 O-ring');
    expect(sealName(metric(2.65, 20))).toBe('O-ring 20 × 2.65 mm');
    expect(sealName({ series: 'cord', crossSectionMm: 3.55 })).toBe('O-ring cord Ø3.55 mm');
  });
});

describe('the published groove', () => {
  it('follows the Parker face seal chart for an AS568 ring on a face', () => {
    // 201 to 284: depth .101-.107 in, width .177-.187 in, squeeze 20-30%.
    expect(glandFor(dash('214'), 'face')).toMatchObject({ depthMm: 2.642, widthMm: 4.623, gasWidthMm: 4.089, gapMm: 0, squeezePct: [20, 30] });
  });

  it('follows the Parker static radial chart round a shaft or bore', () => {
    // Depth .111 in, width .187 in, clearance .003 in on the diameter, squeeze 16-23%.
    expect(glandFor(dash('214'), 'round')).toMatchObject({ depthMm: 2.819, widthMm: 4.75, gapMm: 0.038, squeezePct: [16, 23] });
    expect(grooveOf({ seal: dash('214'), placement: round })!.depthMm).toBe(2.781);
  });

  it('follows Trelleborg table 23 and figure 18 for a metric ring', () => {
    expect(glandFor(metric(2.65, 20), 'face')).toMatchObject({ depthMm: 2, widthMm: 3.8, cornerRadiusMm: 0.3 });
    expect(glandFor(metric(2.65, 20), 'round')).toMatchObject({ depthMm: 2, widthMm: 3.6 });
    expect(glandFor(metric(5.3, 50), 'face')!.depthMm).toBe(4.3);
    // Between the tabulated 2.62 (19-30) and 3.53 (17-26) curves.
    expect(glandFor(metric(2.65, 20), 'face')!.squeezePct).toEqual([18.9, 29.9]);
  });

  it('squeezes every standard ring within its own limits and leaves room in the groove', () => {
    const seals: SealReference[] = [...as568Sizes.map(size => dash(size.dash)), ...[1.8, 2.65, 3.55, 5.3, 7].map(section => metric(section, 100))];
    for (const seal of seals) {
      for (const placement of [face, round]) {
        const groove = grooveOf({ seal, placement })!;
        const section = groove.size.crossSectionMm, height = groove.depthMm + groove.gapMm;
        const squeeze = (section - height) / section * 100, fill = Math.PI / 4 * section ** 2 / (groove.widthMm * height) * 100;
        expect([sealName(seal), placement.on, squeeze >= groove.squeezePct[0], squeeze <= groove.squeezePct[1], fill <= 90]).toEqual([sealName(seal), placement.on, true, true, true]);
      }
    }
  });
});

describe('checking a groove', () => {
  it('passes a standard face groove and gives the margin of each limit', () => {
    const judged = judgeGroove({ seal: dash('214'), placement: face }, null)!;
    expect(judged.state).toBe('pass');
    // (3.53 - 2.642) / 3.53 = 25.2%, 4.8 points under the 30% limit.
    expect(measureText(judged.measures[0])).toBe('Squeeze 25.2%, within 20–30% (4.8 points to spare).');
    expect(judged.measures.map(item => item.id)).toEqual(['squeeze', 'fill', 'fit']);
  });

  it('fails a groove typed too deep, and says by how much and what to change', () => {
    const judged = judgeGroove({ seal: dash('214'), placement: face, depthMm: 3.2 }, null)!;
    expect(judged.state).toBe('fail');
    const squeeze = judged.measures[0];
    expect(measureText(squeeze)).toBe('Squeeze 9.3%, outside 20–30% by 10.7 points.');
    expect(squeeze.fix).toBe('Make the groove shallower, or use a thicker ring.');
  });

  it('fails a groove too narrow to hold the ring', () => {
    expect(measures({ seal: dash('214'), placement: face, widthMm: 3.8 }).fill).toMatchObject({ ok: false, percent: 97.5, max: 90 });
  });

  it('judges against limits the designer typed', () => {
    expect(judgeGroove({ seal: dash('214'), placement: face, squeeze: { minPercent: 28, maxPercent: 35 } }, null)!.state).toBe('fail');
  });

  it('keeps a blank squeeze limit on the standard of whatever seal is chosen', () => {
    // Parker's face seal is 20-30%; Trelleborg's 7 mm ring 13-20%.
    const squeeze = { minPercent: 12 };
    expect(grooveOf({ seal: dash('214'), placement: face, squeeze })!.squeezePct).toEqual([12, 30]);
    expect(grooveOf({ seal: metric(7, 100), placement: face, squeeze })!.squeezePct).toEqual([12, 20]);
    expect(grooveProblem({ seal: dash('214'), placement: face, squeeze: { minPercent: 35 } })).toBe('The least squeeze must be under the most.');
  });

  it('passes a ring in a groove left at the diameter that suits it, whatever its width', () => {
    for (const pressure of ['internal', 'external'] as const) {
      for (const widthIn of [0.1825, 0.1875, 0.19]) {
        const judged = measures({ seal: dash('214'), placement: { ...face, pressure }, widthMm: widthIn * 25.4 });
        expect([pressure, widthIn, judged.fit.ok, Math.abs(judged.fit.percent)]).toEqual([pressure, widthIn, true, 0]);
      }
    }
  });

  it('checks the stretch over a shaft against its diameter', () => {
    // A 30 mm shaft: the floor is 30 - 2 x 2.781 = 24.438, under the 24.994 ring.
    const loose = measures({ seal: dash('214'), placement: round }, { diameterMm: 30, internal: false });
    expect(loose.stretch).toMatchObject({ ok: false, percent: -2.2 });
    const fits = measures({ seal: dash('214'), placement: round }, { diameterMm: 31, internal: false });
    expect(fits.stretch).toMatchObject({ ok: true, percent: 1.8, max: 5 });
    expect(measures({ seal: dash('214'), placement: round }, { diameterMm: 33, internal: false }).stretch.ok).toBe(false);
  });

  it('fails a metric ring under the 2% Trelleborg asks for on a shaft', () => {
    // Catalog B.2.3: 2 to 8% for a static piston seal. A 58.3 shaft cut 2 deep has a 54.3 floor, 0.6% over the 54 ring.
    const spec = { seal: metric(2.65, 54), placement: round };
    const judged = judgeGroove(spec, { diameterMm: 58.3, internal: false })!;
    expect(judged).toMatchObject({ state: 'fail', cautions: [] });
    expect(measureText(judged.measures.find(item => item.id === 'stretch')!)).toBe('Ring stretch on the shaft 0.6%, outside 2–8% by 1.4 points.');
    // Floors of 55.2 and 58.2 stretch it 2.2% and 7.8%; one of 58.5 8.3%.
    expect([59.2, 62.2, 62.5].map(diameterMm => judgeGroove(spec, { diameterMm, internal: false })!.state)).toEqual(['pass', 'pass', 'fail']);
  });

  it('holds a metric ring under outside pressure 1 to 3% over its inside diameter', () => {
    const at = (diameterMm?: number) => judgeGroove({ seal: metric(2.65, 100), placement: { ...face, pressure: 'external', path: { shape: 'circle', diameterMm } } }, null)!;
    // The groove is 3.8 wide, so its inner wall is 3.8 under the center line.
    expect([104.3, 105.3, 106.3, 107.3].map(diameterMm => at(diameterMm).state)).toEqual(['fail', 'pass', 'pass', 'fail']);
    expect(at().state).toBe('pass');
    expect(at().measures.find(item => item.id === 'fit')).toMatchObject({ percent: 2, min: 1, max: 3 });
  });

  it('checks the ring is held in a bore groove', () => {
    const spec = { seal: dash('214'), placement: round };
    // Ring outside 32.054; floor 25 + 5.562 = 30.562.
    expect(measures(spec, { diameterMm: 25, internal: true }).stretch).toMatchObject({ ok: true, percent: 4.9, max: 5 });
    expect(measures(spec, { diameterMm: 30, internal: true }).stretch.ok).toBe(false);
  });

  it('still fails a small ring over the usual stretch, and says the makers allow more without a figure', () => {
    const judged = judgeGroove({ seal: metric(1.8, 5), placement: round }, { diameterMm: 8.2, internal: false })!;
    expect(judged.state).toBe('fail');
    expect(judged.cautions[0]).toContain('under 20 mm');
    // Under the usual 2% a small ring fails with the same words, but one the floor does not even fill is only loose.
    const barely = judgeGroove({ seal: metric(1.8, 10), placement: round }, { diameterMm: 12.7, internal: false })!;
    expect(barely.measures.find(item => item.id === 'stretch')).toMatchObject({ ok: false, percent: 1 });
    expect(barely.cautions[0]).toContain('allows a wider range there without giving a figure');
    expect(judgeGroove({ seal: metric(1.8, 11), placement: round }, { diameterMm: 12.7, internal: false })).toMatchObject({ state: 'fail', cautions: [] });
    // However small the ring, one far too small for its shaft never passes.
    expect(judgeGroove({ seal: dash('114'), placement: round }, { diameterMm: 60, internal: false })!.state).toBe('fail');
  });

  it('needs the shaft or bore before it judges a round groove', () => {
    expect(judgeGroove({ seal: dash('214'), placement: round }, null)).toBeNull();
  });

  it('gives the length of cord a rectangular gasket takes', () => {
    const judged = judgeGroove({ seal: { series: 'cord', crossSectionMm: 3.55 }, placement: { ...face, path: { shape: 'rectangle', lengthMm: 40, widthMm: 30, cornerRadiusMm: 6 } } }, null)!;
    // 2 x (40 + 30) less the four corners: 140 - (8 - 2 pi) x 6.
    expect(judged.cordLengthMm).toBe(129.7);
    expect(judged.measures.map(item => item.id)).toEqual(['squeeze', 'fill']);
  });
});

describe('choosing a ring for a shaft or bore', () => {
  it('picks the size whose fit passes', () => {
    for (const surface of [{ diameterMm: 60, internal: false }, { diameterMm: 41, internal: true }]) {
      for (const seal of [dash('214'), metric(3.55, 1)]) {
        const chosen = sealForSurface(seal, surface);
        expect(judgeGroove({ seal: chosen, placement: round }, surface)!.state).toBe('pass');
      }
    }
  });
});

it('suggests metric rings that still pass once rounded to a tenth', () => {
  for (const internal of [false, true]) {
    for (let diameterMm = 10; diameterMm <= 300; diameterMm += 0.37) {
      const surface = { diameterMm, internal };
      const judged = judgeGroove({ seal: sealForSurface(metric(2.65, 20), surface), placement: round }, surface)!;
      expect([diameterMm, internal, judged.state]).toEqual([diameterMm, internal, 'pass']);
    }
  }
});

it('picks the ring for the depth and gap typed, not the published ones', () => {
  // A 60 mm shaft grooved 4 deep has a 52 mm floor: -227 (53.57) is loose on it, -226 (50.39) is stretched 3.2%.
  const surface = { diameterMm: 60, internal: false };
  expect(sealForSurface(dash('227'), surface)).toEqual(dash('227'));
  expect(sealForSurface(dash('227'), surface, { depthMm: 4 })).toEqual(dash('226'));
});

describe('what the groove panel saves', () => {
  const draft = (patch: Partial<GrooveDraft>): GrooveDraft => ({ ...draftOf('seal-groove', newPart('Plate'), undefined, 'mm') as GrooveDraft, series: 'as568', dash: '214', ...patch });

  it('keeps only the squeeze limit that was typed, and shows the other blank again', () => {
    const spec = grooveSpec(draft({ squeezeMin: '25' }), 'mm');
    expect(spec.squeeze).toEqual({ minPercent: 25 });
    const saved = { ...spec, id: 'seal', kind: 'seal-groove' as const, name: 'Seal groove 1', face: { featureId: 'base', face: 'end' }, metadata: {} };
    expect(draftOf('seal-groove', newPart('Plate'), saved, 'mm')).toMatchObject({ squeezeMin: '25', squeezeMax: '' });
    expect(grooveSpec(draft({ squeezeMax: '28' }), 'mm').squeeze).toEqual({ maxPercent: 28 });
    expect(grooveSpec(draft({}), 'mm')).not.toHaveProperty('squeeze');
    expect(() => grooveSpec(draft({ squeezeMin: '120' }), 'mm')).toThrow('squeeze limits in percent');
  });

  it('suggests a ring for the depth as typed', () => {
    const surface = { diameterMm: 60, internal: false };
    expect(fittingSeal(draft({ depth: '' }), 'mm', surface)).toEqual(dash('227'));
    expect(fittingSeal(draft({ depth: '4' }), 'mm', surface)).toEqual(dash('226'));
  });
});

describe('a shaft or bore between two ring sizes', () => {
  it('gives a ring over 250 mm that passes the 3% it may be squeezed into a bore', () => {
    // A 432 bore's floor is 443.4 across: -464 (443.4 inside, 457.3 outside) is 3.2% over it and -463 (430.7 inside) 0.3%.
    const surface = { diameterMm: 432, internal: true };
    const chosen = sealForSurface(dash('425'), surface);
    expect(chosen).toEqual(dash('463'));
    expect(measures({ seal: chosen, placement: round }, surface).stretch).toMatchObject({ ok: true, max: 3 });
  });

  it('never gives a failing ring where another of its thickness passes', () => {
    const thick = as568Sizes.filter(size => size.crossSectionMm === 6.99).map(size => dash(size.dash));
    for (const internal of [false, true]) {
      for (let diameterMm = 120; diameterMm <= 660; diameterMm += 3) {
        const surface = { diameterMm, internal };
        const fits = (seal: SealReference) => measures({ seal, placement: round }, surface).stretch.ok;
        expect([diameterMm, internal, fits(sealForSurface(thick[0], surface))]).toEqual([diameterMm, internal, thick.some(fits)]);
      }
    }
  });

  it('gives the nearest ring and lets the check say it is outside', () => {
    const surface = { diameterMm: 40, internal: true };
    const chosen = sealForSurface(dash('214'), surface);
    expect(chosen).toEqual(dash('223'));
    expect(measures({ seal: chosen, placement: round }, surface).stretch).toMatchObject({ ok: false, percent: 5.2, max: 5 });
  });
});

describe('a groove that cannot be cut', () => {
  it('says why', () => {
    const cord: SealReference = { series: 'cord', crossSectionMm: 3.55 };
    expect(grooveProblem({ seal: cord, placement: face })).toBe('Give the groove a diameter.');
    expect(grooveProblem({ seal: cord, placement: round })).toBe('A cord gasket sits on a flat face. Choose a ring size for a shaft or bore.');
    expect(grooveProblem({ seal: dash('214'), placement: { ...face, path: { shape: 'rectangle', lengthMm: 40, widthMm: 30, cornerRadiusMm: 6 } } })).toContain('takes cord');
    expect(grooveProblem({ seal: cord, placement: { ...face, path: { shape: 'rectangle', lengthMm: 40, widthMm: 30, cornerRadiusMm: 2 } } })).toContain('corner radius');
    expect(grooveProblem({ seal: cord, placement: { ...face, path: { shape: 'circle', diameterMm: 4 } } })).toContain('no inner wall');
    expect(grooveProblem({ seal: dash('214'), placement: face })).toBeNull();
  });
});
