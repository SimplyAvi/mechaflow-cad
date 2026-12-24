/* What leaves at the end of the arm assist standard: one ZIP with a print file for every printed part of the design and a design
 * sheet with every decision, its reason, every check, what would make a failure pass and the design code. The sheet is in
 * millimetres whatever the units on screen, so two sheets of one design are the same text. See docs/arm-assist-standard.md. */
import type { KernelEvaluation, KernelPart, MeshTolerance } from '../../kernel/types';
import { stlBytes } from '../../print/formats';
import { exportMesh, fileStem, printFile } from '../../print/printFile';
import type { ZipEntry } from '../../print/zip';
import { WORN_HEADER, WORN_NOTE } from '../worn';
import { LINING_CARE } from '../hand/parts';
import { ARM_STANDARD, type ArmDesign, type Value } from './standard';

const valueText = (value: Value): string => {
  const mm = (amount: number, digits = 1) => `${Number(amount.toFixed(digits))} mm`;
  if ('mm' in value) return mm(value.mm, value.digits);
  if ('mmRange' in value) return `${Number(value.mmRange[0].toFixed(value.digits ?? 1))} to ${mm(value.mmRange[1], value.digits)}`;
  return value.text;
};
const cell = (text: string) => text.replace(/\|/g, '\\|');

/** A print file in the ZIP, and how many of its part are worn. */
export interface SheetFile { path: string; part: string; count: number }

/** The design sheet. It holds nothing but the design, not even the name of the file it came from or when it was made. */
export function designSheet(design: ArmDesign, files: readonly SheetFile[]): string {
  const lines: string[] = [
    `# Arm assist ${design.code}`,
    '',
    `Made to the ${ARM_STANDARD.name}, ${ARM_STANDARD.id}, in MechaFlow CAD, for a simulated person. The same sizes and figures always give this design and this code.`,
    '',
    `**${WORN_NOTE}**`,
    '',
    `Result: ${design.passes ? 'every check passes, so the design is to the standard.' : `${design.failures.length} of ${design.checks.length} checks fail, so the design is not to the standard yet.`}`,
    '',
  ];
  for (const step of design.steps) {
    lines.push(`## ${step.number}. ${step.title}`, '', step.aim, '', '| Decided | |', '| --- | --- |');
    for (const item of step.decided) lines.push(`| ${cell(item.label)} | ${cell(valueText(item.value))} |`);
    for (const table of step.tables) {
      lines.push('', `**${table.caption}**`, '', `| | ${table.columns.map(cell).join(' | ')} |`, `| --- |${table.columns.map(() => ' --- |').join('')}`);
      for (const row of table.rows) lines.push(`| ${cell(row.label)} | ${row.cells.map(item => cell(valueText(item))).join(' | ')} |`);
    }
    lines.push('', 'Why:', '', ...step.why.map(line => `- ${line}`), '');
  }
  lines.push('## Every check', '', '| Check | Result | Figure | Limit from | To pass |', '| --- | --- | --- | --- | --- |');
  for (const check of design.checks) lines.push(`| ${cell(check.label)} | ${check.pass ? 'Pass' : 'Fail'} | ${cell(check.text)} | ${cell(check.basis)} | ${cell(check.fix ?? '')} |`);
  lines.push('', '## Files', '', '| File | Part | Print |', '| --- | --- | --- |');
  for (const file of files) lines.push(`| ${cell(file.path)} | ${cell(file.part)} | ${file.count} |`);
  if (design.bought.length) lines.push('', '## Bought, not printed', '', ...design.bought.map(item => `- ${item.name}, ${item.count}`));
  lines.push('', 'Each print file is in millimetres and stands the part the way it is to be printed. The motors, cables, pulleys and hardware of the machine are bought or made to the layout; they are in the checks above, not in these files.', '');
  if (design.hand) lines.push('## Linings: washing and replacing', '', ...LINING_CARE.map(line => `- ${line}`), '');
  return lines.join('\n');
}

/** The ZIP's files, each meshed by the kernel as the design draws it. */
export async function standardFiles(
  design: ArmDesign,
  meshSolid: (part: KernelPart, tolerance: MeshTolerance) => Promise<KernelEvaluation>,
  onProgress: (done: number, of: number) => void,
): Promise<ZipEntry[]> {
  const folder = `arm-assist-${design.code}`;
  const used = new Set<string>();
  const entries: ZipEntry[] = [];
  const files: SheetFile[] = [];
  onProgress(0, design.parts.length);
  for (const [index, item] of design.parts.entries()) {
    const stem = fileStem(item.name.replace(/,\s*/g, ' '));
    let path = `print/${stem}.stl`;
    for (let n = 2; used.has(path); n++) path = `print/${stem} ${n}.stl`;
    used.add(path);
    const file = printFile(item.part, await exportMesh(item.part, meshSolid));
    entries.push({ path: `${folder}/${path}`, bytes: stlBytes(file.mesh, file.placement, item.name, WORN_HEADER) });
    files.push({ path, part: item.name, count: item.count });
    onProgress(index + 1, design.parts.length);
  }
  return [{ path: `${folder}/design-sheet.md`, bytes: new TextEncoder().encode(designSheet(design, files)) }, ...entries];
}
