/* What leaves at the end of the suit standard: one ZIP named for the limbs and the suit code, holding the suit sheet (every
 * step, every module's own code and verdict, every whole-suit check and what would make a failure pass), one parts list
 * and the same as data. It holds nothing but the suit: no file name, no date. Each module's print files leave from its own
 * standard. See docs/suit-standard.md. */
import { cell, stepSections } from '../measure/hand/standardExport';
import { WORN_NOTE } from '../measure/worn';
import type { ZipEntry } from '../print/zip';
import { SUIT_STANDARD, type CheckState, type SuitDesign } from './standard';

const RESULT: Readonly<Record<CheckState, string>> = { pass: 'Pass', fail: 'Fail', 'not-run': 'Not run yet', 'not-part': 'Not part of this suit' };

/** The limbs in a file name: `right-arm-and-both-legs-suit`. */
export const suitSlug = (design: SuitDesign): string => design.name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
/** The export's name: the limbs, then the suit code. */
export const suitFileName = (design: SuitDesign): string => `${suitSlug(design)}-${design.code}.zip`;

export function verdict(design: SuitDesign): string {
  const moduleFails = design.modules.filter(module => module.passes === false);
  if (design.passes) return 'every module passes its own standard and every whole-suit check passes, so the suit is to the standard.';
  if (design.failures.length || moduleFails.length) return `${[...design.failures.map(check => check.label), ...moduleFails.map(module => module.name)].join('; ')} ${design.failures.length + moduleFails.length === 1 ? 'fails' : 'fail'}, so the suit is not to the standard.`;
  return `nothing fails, and ${design.open.map(check => check.label.toLowerCase()).join('; ')} cannot be run yet, so the suit is not to the standard yet.`;
}

export function suitSheet(design: SuitDesign): string {
  const lines: string[] = [
    `# ${design.name} ${design.code}`,
    '',
    `Made to the ${SUIT_STANDARD.name}, ${SUIT_STANDARD.id}, in MechaFlow CAD, for the ${design.inputs.wearer} simulated wearer. The same limbs, wearer and arm sizes always give this suit and this code.`,
    '',
    `**${WORN_NOTE}**`,
    '',
    `Worn: the core${design.config.arms.map(side => `, an arm module on the ${side} arm`).join('')}${design.config.legs.map(side => `, a leg module on the ${side} leg`).join('')}. Sides are the wearer’s own.`,
    '',
    `Result: ${verdict(design)}`,
    '',
    '## Modules', '', '| Module | Standard | Design code | Result |', '| --- | --- | --- | --- |',
    ...design.modules.map(module => `| ${cell(module.name)} | ${module.standard} | ${module.code ?? ''} | ${module.passes === null ? 'Not sized' : module.passes ? 'Pass' : `Fail: ${cell(module.failing.join('; '))}`} |`),
    '',
    ...stepSections(design.steps),
    '## The whole suit, checked', '', '| Check | Result | Figure | Reading | Limit from | To pass |', '| --- | --- | --- | --- | --- | --- |',
    ...design.checks.map(check => `| ${check.number}. ${cell(check.label)} | ${RESULT[check.state]} | ${cell(check.value)} | ${cell(check.text)} | ${cell(check.basis)} | ${cell(check.state === 'fail' && check.fix ? check.fix[0]!.toUpperCase() + check.fix.slice(1) : '')} |`),
    '',
    '## Parts', '', '| Of | Part | Mass |', '| --- | --- | --- |',
    ...design.parts.map(part => `| ${cell(part.module)} | ${cell(part.name)} | ${part.grams === null ? 'not weighed' : `${Math.round(part.grams)} g`} |`),
    `| | The whole suit | ${design.mass.totalKg.toFixed(2)} kg |`,
    '',
  ];
  return lines.join('\n');
}

const quoted = (text: string) => `"${text.replace(/"/g, '""')}"`;
export const partsCsv = (design: SuitDesign): string =>
  ['module,part,grams', ...design.parts.map(part => `${quoted(part.module)},${quoted(part.name)},${part.grams === null ? '' : Math.round(part.grams)}`)].join('\n') + '\n';

/** The suit as data: what names it, and what it was found to be. */
export const suitData = (design: SuitDesign) => ({
  standard: SUIT_STANDARD.id, code: design.code, name: design.name, limbs: design.config, wearer: design.inputs.wearer, passes: design.passes,
  modules: design.modules.map(({ name, standard, code, passes }) => ({ name, standard, code, passes })),
  checks: design.checks.map(({ number, id, label, state, value }) => ({ number, id, label, state, value })),
  massKg: Number(design.mass.totalKg.toFixed(3)),
});

export function suitFiles(design: SuitDesign): ZipEntry[] {
  const text = (value: string) => new TextEncoder().encode(value);
  return [
    { path: 'suit-sheet.md', bytes: text(suitSheet(design)) },
    { path: 'parts.csv', bytes: text(partsCsv(design)) },
    { path: 'suit.json', bytes: text(`${JSON.stringify(suitData(design), null, 2)}\n`) },
  ];
}
