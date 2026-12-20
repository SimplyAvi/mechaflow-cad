/* The end-to-end test over the sample arms. Every arm goes from three drawn photos to a measured
 * table and an accepted forearm cuff. Building the cuff's solids in the kernel takes a few times as
 * long as the rest, so only the arms in `BUILT` are built unless `SAMPLE_ARMS_ALL` is set, which
 * builds every one and prints the rows of the table in docs/sample-arms.md. The set is split over
 * several test files, which run side by side and are spread over the CI jobs. */
/// <reference types="node" />
import { beforeAll, describe, expect, it } from 'vitest';
import { SAMPLE_ARMS, type SampleArm } from '../measure/sample/arms';
import { buildSampleCuff, loadKernel, loadOpenCv, measureSampleArm, proposeSampleCuff, type MeasuredArm } from './sampleArmRun';

/** How far a filled size may be from the true one. */
const WIDTH_OFF_MM = 1.5, AROUND_OFF_MM = 6;
/** The shell stands off the true arm, and the soft liner lies on it, pressing in no more than this. */
const SHELL_CLEAR_MM = 1.5, LINER_IN_MM = 1.5;

export const ARMS_PER_FILE = 6;
const all = Boolean(process.env.SAMPLE_ARMS_ALL);
/** The smallest arm, an average one, one with a relief opening and the largest. */
const BUILT = ['arm-01', 'arm-12', 'arm-15', 'arm-24'];

/** Building one cuff takes about half a minute on a busy machine, and a slow runner has several at once. */
const SLOWEST_MS = 180_000;

const runs = new Map<string, Promise<MeasuredArm>>();
/** An arm is measured once, however many tests read it. */
function measured(arm: SampleArm): Promise<MeasuredArm> {
  const run = runs.get(arm.id) ?? measureSampleArm(arm);
  runs.set(arm.id, run);
  return run;
}

const named = (arms: readonly SampleArm[]) => arms.map(arm => [arm.id, arm.name, arm] as const);

export function sampleArmSuite(part: number): void {
  const arms = SAMPLE_ARMS.slice(part * ARMS_PER_FILE, (part + 1) * ARMS_PER_FILE);
  describe(`sample arms ${arms[0]!.id} to ${arms.at(-1)!.id}, from photos to a forearm cuff`, () => {
    beforeAll(async () => { await loadOpenCv(); });

    it.each(named(arms))('%s is measured and given a cuff: %s', async (_id, _name, arm) => {
      const run = await measured(arm);
      expect(run.problems).toEqual([]);
      // Each photo is one the live guidance would take by itself.
      expect(run.guidance).toEqual(['still', 'still', 'still']);
      expect(run.moved).toBe(false);
      const filled = run.lines.filter(line => line.aroundMm !== null);
      expect(filled.length).toBeGreaterThanOrEqual(3);
      for (const line of filled) {
        expect(Math.abs(line.widthMm! - line.trueWidthMm)).toBeLessThan(WIDTH_OFF_MM);
        expect(Math.abs(line.aroundMm! - line.trueAroundMm)).toBeLessThan(AROUND_OFF_MM);
      }
      expect(run.drawn!.aroundOffMm).toBeLessThan(AROUND_OFF_MM);

      const { assembly, layout } = proposeSampleCuff(arm, run.reference);
      expect(assembly.instances.map(instance => instance.name)).toEqual(['Forearm cuff shell', 'Cuff liner']);
      // It covers what was read and no further.
      expect([layout.fromMm, layout.toMm]).toEqual([filled[0]!.distanceMm, filled.at(-1)!.distanceMm]);
      expect(layout.straps).toHaveLength(2);
      // A marked bony spot well inside the cuff gets a relief opening; the wrist bone lies before it starts.
      const within = run.reference.points.filter(point => point.distanceMm! > layout.fromMm && point.distanceMm! < layout.toMm);
      expect(layout.reliefs).toHaveLength(within.length);
    }, SLOWEST_MS);

    const built = arms.filter(arm => all || BUILT.includes(arm.id));
    it.each(named(built))('%s has a cuff that builds and clears the true arm: %s', async (_id, _name, arm) => {
      const run = await measured(arm);
      await loadKernel();
      const proposed = proposeSampleCuff(arm, run.reference);
      const { pieces, checks } = await buildSampleCuff(arm, proposed);
      const [shell, liner] = pieces;
      expect(shell!.clearanceMm).toBeGreaterThan(SHELL_CLEAR_MM);
      expect(liner!.clearanceMm).toBeGreaterThan(-LINER_IN_MM);
      expect(checks.find(check => check.id === 'cuff-pressure')?.state).toBe('not-checked');
      expect(checks.filter(check => check.title.endsWith('fits the printer')).map(check => check.state)).toEqual(['pass', 'pass']);
      // Both curved pieces need support on a printer, which the printing rules say. Nothing else fails.
      expect(checks.filter(check => check.state === 'fail').map(check => check.why)).toEqual(['1 rule to fix: overhangs.', '1 rule to fix: overhangs.']);
      if (all) console.log(tableRow(arm, run, proposed.layout, shell!.clearanceMm, liner!.clearanceMm));
    }, SLOWEST_MS);
  });
}

function tableRow(arm: SampleArm, run: MeasuredArm, layout: ReturnType<typeof proposeSampleCuff>['layout'], shellMm: number, linerMm: number): string {
  const filled = run.lines.filter(line => line.aroundMm !== null);
  const worst = (off: (line: (typeof filled)[number]) => number) => Math.max(...filled.map(line => Math.abs(off(line)))).toFixed(1);
  return `| ${[arm.id, arm.name, `${arm.forearmLengthMm} / ${arm.forearmCircumferenceMm}`, `${filled.length} of ${run.lines.length}`,
    worst(line => line.widthMm! - line.trueWidthMm), worst(line => line.aroundMm! - line.trueAroundMm), run.drawn!.aroundOffMm.toFixed(1),
    `${layout.fromMm}-${layout.toMm}${layout.reliefs.length ? ', 1 relief' : ''}`, shellMm.toFixed(1), linerMm.toFixed(1)].join(' | ')} |`;
}
