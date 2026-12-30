/* What leaves at the end of the hand assist standard: one ZIP with a print file for every printed part as the design
 * holds it, and a design sheet with every decision, its reason, every check and the design code. The sheet is in
 * millimetres whatever the units on screen, so two sheets of one design are the same text. */

import { isBought, resolvePart, type AssemblyDocument, type CadDocument, type PartDocument } from '../../precision/documents';
import type { KernelEvaluation, KernelPart, MeshTolerance } from '../../kernel/types';
import { stlBytes } from '../../print/formats';
import { exportMesh, fileStem, printFile } from '../../print/printFile';
import type { ZipEntry } from '../../print/zip';
import { placedCuff } from '../cuff';
import { WORN_HEADER, WORN_NOTE } from '../worn';
import { LINING_CARE, placedHandAssist } from './parts';
import { checksInOrder, STANDARD, type Decided, type StandardDesign, type Table, type Value } from './standard';

/** A printed part of the design, as placed, and how many of it are worn. */
export interface MadePart { part: PartDocument; count: number; edited: boolean }

/** The printed parts of the cuff and the hand assist in an assembly, each once, in the order they were made. */
export function madeParts(assembly: AssemblyDocument, documents: readonly CadDocument[]): MadePart[] {
  const reference = assembly.measuredReference;
  if (!reference) return [];
  // The forearm piece is both the cuff's shell and a piece of the hand assist: each component is counted once.
  const seen = new Set<string>();
  const placed = [...placedCuff(assembly, reference.id, documents), ...placedHandAssist(assembly, reference.id, documents)]
    .filter(item => !seen.has(item.instance.id) && seen.add(item.instance.id));
  const byVersion = new Map<string, MadePart>();
  for (const item of placed) {
    const part = resolvePart(assembly, item.instance.reference);
    if (isBought(part)) continue;
    const known = byVersion.get(part.versionId);
    if (known) known.count++;
    else byVersion.set(part.versionId, { part, count: 1, edited: item.edited });
  }
  return [...byVersion.values()];
}

export const valueText = (value: Value): string => {
  const mm = (amount: number, digits = 1) => `${Number(amount.toFixed(digits))} mm`;
  if ('mm' in value) return mm(value.mm, value.digits);
  if ('mmRange' in value) return `${Number(value.mmRange[0].toFixed(value.digits ?? 1))} to ${mm(value.mmRange[1], value.digits)}`;
  return value.shown ?? value.text;
};
export const cell = (text: string) => text.replace(/\|/g, '\\|');

/** The design sheet's section for each step: what it decided, in tables, and why. Both assist standards' sheets read the same. */
export function stepSections(steps: readonly { number: number; title: string; aim: string; decided: readonly Decided[]; tables: readonly Table[]; why: readonly string[] }[]): string[] {
  const lines: string[] = [];
  for (const step of steps) {
    lines.push(`## ${step.number}. ${step.title}`, '', step.aim, '', '| Decided | |', '| --- | --- |');
    for (const item of step.decided) lines.push(`| ${cell(item.label)} | ${cell(valueText(item.value))} |`);
    for (const table of step.tables) {
      lines.push('', `**${table.caption}**`, '', `| | ${table.columns.map(cell).join(' | ')} |`, `| --- |${table.columns.map(() => ' --- |').join('')}`);
      for (const row of table.rows) lines.push(`| ${cell(row.label)} | ${row.cells.map(item => cell(valueText(item))).join(' | ')} |`);
    }
    lines.push('', 'Why:', '', ...step.why.map(line => `- ${line}`), '');
  }
  return lines;
}

/** Each printed part's file in the ZIP, in the parts' order: `print/<name>.stl`, and a number after it where two names agree. */
export function printPaths(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map(name => {
    // "Index finger, first ring" as "Index finger first ring", not with the comma made a dash.
    const stem = fileStem(name.replace(/,\s*/g, ' '));
    let path = `print/${stem}.stl`;
    for (let n = 2; used.has(path); n++) path = `print/${stem} ${n}.stl`;
    used.add(path);
    return path;
  });
}

/** A print file for each printed part, meshed by the kernel and named as `printPaths` names it. The entries are placed in
 * `folder`; the files are the sheet's rows, in the same order as `items`. */
export async function printEntries(
  items: readonly { name: string; part: PartDocument; count: number }[], folder: string,
  meshSolid: (part: KernelPart, tolerance: MeshTolerance) => Promise<KernelEvaluation>,
  onProgress: (done: number, of: number) => void,
): Promise<{ entries: ZipEntry[]; files: { path: string; part: string; count: number }[] }> {
  const paths = printPaths(items.map(item => item.name));
  const entries: ZipEntry[] = [];
  const files: { path: string; part: string; count: number }[] = [];
  onProgress(0, items.length);
  for (const [index, item] of items.entries()) {
    const path = paths[index]!;
    const file = printFile(item.part, await exportMesh(item.part, meshSolid));
    entries.push({ path: `${folder}/${path}`, bytes: stlBytes(file.mesh, file.placement, item.name, WORN_HEADER) });
    files.push({ path, part: item.name, count: item.count });
    onProgress(index + 1, items.length);
  }
  return { entries, files };
}

/** A print file in the ZIP, and how many of its part are worn. */
export interface SheetFile { path: string; part: string; count: number; edited: boolean }

/** The design sheet: every step's decisions and reasons, the checks, the files and the care of the linings. It holds
 * nothing but the design, not even the name of the file it came from, so the same design gives the same sheet. */
export function designSheet(design: StandardDesign, files: readonly SheetFile[]): string {
  const lines: string[] = [
    `# Hand assist ${design.code}`,
    '',
    `Made to the ${STANDARD.name}, ${STANDARD.id}, in MechaFlow CAD. The same measurements and figures always give this design and this code.`,
    '',
    `**${WORN_NOTE}**`,
    '',
    'Nothing is powered: no motor, no battery, no sensor. A constant-force spring on each cable, on the back of the forearm piece, pulls it back through a pulley to open the finger, and the wearer grips to close the hand.',
    '',
  ];
  lines.push(...stepSections(design.steps));
  lines.push('## Every check', '', '| Check | Result | Figure | Limit from |', '| --- | --- | --- | --- |');
  for (const check of checksInOrder(design.figures)) lines.push(`| ${cell(check.label)} | ${check.pass ? 'Pass' : 'Fail'} | ${cell(check.text)} | ${cell(check.basis)} |`);
  lines.push('', '## Files', '', '| File | Part | Print |', '| --- | --- | --- |');
  for (const file of files) lines.push(`| ${cell(file.path)} | ${cell(file.part)}${file.edited ? ' (edited by hand after the standard drew it)' : ''} | ${file.count} |`);
  lines.push('', 'Each print file is in millimetres and stands the part the way it is to be printed. Buy the springs, the pulleys’ bearings, the small pulleys’ pins and the cable; they are not printed.', '');
  lines.push('## Linings: washing and replacing', '', ...LINING_CARE.map(line => `- ${line}`), '');
  return lines.join('\n');
}

/** The ZIP's files, each meshed by the kernel as the design holds it. */
export async function standardFiles(
  design: StandardDesign, assembly: AssemblyDocument, documents: readonly CadDocument[],
  meshSolid: (part: KernelPart, tolerance: MeshTolerance) => Promise<KernelEvaluation>,
  onProgress: (done: number, of: number) => void,
): Promise<ZipEntry[]> {
  const made = madeParts(assembly, documents);
  const folder = `hand-assist-${design.code}`;
  const { entries, files: printed } = await printEntries(made.map(item => ({ name: item.part.name, part: item.part, count: item.count })), folder, meshSolid, onProgress);
  const files: SheetFile[] = printed.map((file, i) => ({ ...file, edited: made[i]!.edited }));
  const sheet = designSheet(design, files);
  return [{ path: `${folder}/design-sheet.md`, bytes: new TextEncoder().encode(sheet) }, ...entries];
}
