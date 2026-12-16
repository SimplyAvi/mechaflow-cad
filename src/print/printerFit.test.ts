/* A part against the printers the user has: fits, fits only rotated, does not fit, and
 * whether splitting is open when it does not. */

import { describe, expect, it } from 'vitest';
import { newPart, type MachineProfile, type PartDocument, type Study } from '../precision/documents';
import type { Mesh } from '../precision/printChecks';
import { setProcess } from '../precision/printing';
import { defaultProfile } from '../precision/processRules';
import type { SolveResult } from '../solver/api';
import { onePieceNeed, shopsThatTake, sizeOptions } from './oversize';
import { checkPrinters, excessText, onPrinter, partSize, sizeCheck, statusText } from './printerFit';

const IN = 25.4;

/** A box as twelve triangles, wound outwards. */
function block(x: number, y: number, z: number): Mesh {
  const positions = [0, 1, 2, 3, 4, 5, 6, 7].flatMap(i => [i & 1 ? x : 0, i & 2 ? y : 0, i & 4 ? z : 0]);
  const indices = [0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5];
  return { positions, indices };
}
const printer = (name: string, volume: [number, number, number] | null, process: MachineProfile['process'] = 'fdm'): MachineProfile => ({
  id: name, name, process, materials: [], limits: volume ? { buildVolumeMm: { value: volume, source: null } } : {},
});
const tiny = printer('Two inch printer', [2 * IN, 2 * IN, 2 * IN]);
const up = [0, 0, 1] as const;
const printed = (name = 'Panel'): PartDocument => setProcess({ ...newPart(), name }, 'fdm');

describe('one part against one build volume', () => {
  it('fits as set', () => {
    expect(sizeCheck(block(100, 50, 10), up, [220, 220, 250])).toMatchObject({ status: 'fits', restand: false, excess: [], pieces: 1 });
  });

  it('fits only turned on the bed', () => {
    const check = sizeCheck(block(300, 100, 10), up, [200, 320, 100]);
    expect(check).toMatchObject({ status: 'rotated', restand: false, how: 'turned 90° on the bed' });
    expect(check.sizeMm.map(Math.round)).toEqual([100, 300, 10]);
  });

  it('fits only stood another way up', () => {
    const check = sizeCheck(block(200, 20, 20), up, [50, 50, 250]);
    expect(check).toMatchObject({ status: 'rotated', restand: true });
    expect(check.how).toMatch(/^stood [+−]X up/);
  });

  it('does not fit a 2 ft square on a 2 in printer, and says which sides exceed it', () => {
    const check = sizeCheck(block(24 * IN, 24 * IN, 0.25 * IN), up, [2 * IN, 2 * IN, 2 * IN]);
    expect(check.status).toBe('no');
    expect(check.excess.map(excessText)).toEqual([
      'X is 610 mm, 559 mm over the 50.8 mm available',
      'Y is 610 mm, 559 mm over the 50.8 mm available',
    ]);
    expect(check.pieces).toBe(144);
  });

  it('names the sides of a part that fits no way as it is set, not as some other way up', () => {
    const check = sizeCheck(block(600, 600, 6), up, [30, 1, 30]);
    expect(check).toMatchObject({ status: 'no' });
    expect(check.sizeMm.map(Math.round)).toEqual([600, 600, 6]);
  });
});

describe('the part against the printers the user has', () => {
  const big = printer('Big printer', [400, 400, 400]);
  const resin = printer('Resin printer', [500, 500, 500], 'sla');
  const mill = printer('Mill', [900, 900, 900], 'cnc-milling');

  it('ranks printers by how readily they take it, and leaves out what is not a printer', () => {
    const fits = checkPrinters(block(300, 100, 10), up, [tiny, printer('Unmeasured', null), big, mill]);
    expect(fits.map(item => [item.printer.name, statusText(item.check)])).toEqual([
      ['Big printer', 'Fits'], ['Two inch printer', 'Does not fit'], ['Unmeasured', 'Build volume not stated'],
    ]);
  });

  it('checks a part with no printer chosen against the best of the user’s own, keeping the generic limits it does not state', () => {
    const part = printed(), size = partSize(part, block(300, 100, 10), [tiny, big])!;
    expect(size).toMatchObject({ source: 'yours', printer: { name: 'Big printer' }, check: { status: 'fits' } });
    expect(size.printer.limits.minWallMm).toEqual(defaultProfile('fdm').limits.minWallMm);
    expect(onPrinter(part, size).manufacturing).toMatchObject({ machine: { name: 'Big printer' } });
    // The stored part is untouched.
    expect(part.manufacturing).not.toHaveProperty('machine');
  });

  it('falls back to the generic printer when the user has none of that process', () => {
    expect(partSize(printed(), block(500, 400, 10), [{ ...resin, limits: { buildVolumeMm: { value: [600, 600, 600], source: null } } }])).toMatchObject({
      source: 'generic', check: { status: 'no' }, printers: [{ printer: { name: 'Resin printer' }, check: { status: 'fits' } }],
    });
  });
});

describe('what can be done about a part too large to print', () => {
  const panel = block(24 * IN, 24 * IN, 0.25 * IN);
  const check = sizeCheck(panel, up, [2 * IN, 2 * IN, 2 * IN]);
  const none = () => ({ faces: [], known: { keys: new Set<string>() }, solid: null });
  const study = (factor: number | null): Study => ({
    id: 'load', name: 'Bending', instanceId: null, fixtures: [], metadata: {},
    loads: [{} as Study['loads'][number]],
    ...factor === null ? {} : { solvedResult: {
      fingerprint: 'f', documentRevision: 1, geometryRevision: 'g', notes: [],
      result: { summary: { min_safety_factor: factor } } as SolveResult,
    } },
  });
  const options = (part: PartDocument) => sizeOptions({ check, need: onePieceNeed(part, [part], none), printers: [], shops: { total: 0, fitting: [] } });

  it('offers splitting, another process and a larger printer, assuming none', () => {
    const [split, other, larger] = options(printed());
    expect(split).toMatchObject({ title: 'Split it into printed pieces', ruledOut: false });
    expect(split.detail).toContain('At least 144 pieces');
    expect(split.detail).toContain('weaker and less stiff');
    expect(split.detail).toContain('No load on this part has been analyzed');
    expect(other.detail).toContain('shop directory is empty');
    expect(larger.detail).toContain('610 × 610 × 6.35 mm');
  });

  it('rules splitting out when the user requires one piece, and says why', () => {
    const [split] = options({ ...printed(), onePiece: { reason: 'It must stay rigid.' } });
    expect(split).toMatchObject({ title: 'Splitting is not suitable', ruledOut: true });
    expect(split.detail).toBe('You require it to be made in one piece: It must stay rigid.');
  });

  it('judges a solved study by whether its inputs still hold', () => {
    // The part's own study cannot be matched to these faces, so it counts as out of date.
    const part = { ...printed(), studies: [study(1.2)] };
    expect(onePieceNeed(part, [part], none)).toMatchObject({ verdict: 'unknown', reasons: [expect.stringContaining('has changed since it was solved')] });
    const unsolved = { ...printed(), studies: [study(null)] };
    expect(onePieceNeed(unsolved, [unsolved], none).reasons[0]).toContain('has not been solved');
  });

  it.each([[1.4, 'required', 'under the 2'], [9, 'margin', 'does not cover a seam']])('reads a design’s result of safety factor %s as %s', (factor, verdict, reason) => {
    const part = printed();
    const design = {
      id: 'design', kind: 'assembly', name: 'Frame', parts: [part], studies: [{ ...study(factor), instanceId: 'one' }],
      instances: [{ id: 'one', name: 'Panel', reference: { documentId: part.id, definitionId: part.definitionId, revision: part.revision, versionId: part.versionId } }],
    } as never;
    const need = onePieceNeed(part, [part, design], none);
    expect(need.verdict).toBe(verdict);
    expect(need.reasons[0]).toContain(reason);
  });

  it('names the shops whose stated sizes take it', () => {
    const machine = (name: string, sizeMm: [number, number, number] | null) => ({ id: name, name, process: 'cnc-milling' as const, sizeMm });
    const shops = [{ name: 'Small', machines: [machine('Mill', [100, 100, 100])] }, { name: 'Large', machines: [machine('Router', [1200, 1200, 100])] }, { name: 'Silent', machines: [machine('?', null)] }];
    expect(shopsThatTake(shops as never, panel, up)).toEqual(['Large (Router, CNC milling)']);
  });
});
