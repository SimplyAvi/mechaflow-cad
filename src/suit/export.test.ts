// @vitest-environment node
/* What leaves the suit standard (docs/suit-standard.md). Intent, from the ask's plan: one suit code, one parts list and one
 * export name the configuration. */
import { describe, expect, it } from 'vitest';
import { partsCsv, suitData, suitFileName, suitFiles, suitSheet } from './export';
import { ARM_AND_LEG, suitOf } from './fixtures';

const suit = suitOf(ARM_AND_LEG);

describe('the suit’s export', () => {
  it('is named for the limbs and the suit code', () => {
    expect(suit.name).toBe('Right arm and right leg suit');
    expect(suitFileName(suit)).toBe(`right-arm-and-right-leg-suit-${suit.code}.zip`);
    expect(suitFiles(suit).map(file => file.path)).toEqual(['suit-sheet.md', 'parts.csv', 'suit.json']);
  });

  it('names the limbs, each module’s own code and every whole-suit check on the sheet', () => {
    const sheet = suitSheet(suit);
    expect(sheet.split('\n')[0]).toBe(`# Right arm and right leg suit ${suit.code}`);
    expect(sheet).toContain('Worn: the core, an arm module on the right arm, a leg module on the right leg.');
    for (const module of suit.modules) expect(sheet).toContain(`| ${module.name} | ${module.standard} | ${module.code} |`);
    for (const check of suit.checks) expect(sheet).toContain(`| ${check.number}. ${check.label} |`);
    expect(sheet).toContain('Design draft, not a medical device.');
  });

  it('lists every part once in one parts list, core and modules together', () => {
    const rows = partsCsv(suit).trim().split('\n');
    expect(rows[0]).toBe('module,part,grams');
    expect(rows).toHaveLength(suit.parts.length + 1);
    expect(rows).toContain('"Core","Battery pack",560');
    expect(rows.some(row => row.startsWith('"Right arm module","Hand end",'))).toBe(true);
    expect(rows.some(row => row.startsWith('"Right leg module",'))).toBe(true);
  });

  it('gives the same limbs, wearer and code as data', () => {
    expect(suitData(suit)).toMatchObject({ standard: 'SU-1', code: suit.code, limbs: { arms: ['right'], legs: ['right'] }, wearer: 'middling' });
    expect(suitData(suit).checks.map(check => check.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
