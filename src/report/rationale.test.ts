/* The rationale report: what it says, what it refuses to claim, and that its Markdown
 * cannot be turned into markup by what a user typed. */
import { describe, expect, it } from 'vitest';
import decided from '../../tests/fixtures/documents/decided.mfassembly.json';
import { openDocument } from '../precision/documentFile';
import { newPart, type AssemblyDocument } from '../precision/documents';
import { buildReport, toMarkdown, type Block, type Report, type ReportInput } from './rationale';

const design = () => openDocument(decided).document as AssemblyDocument;
const input = (overrides: Partial<ReportInput> = {}): ReportInput => ({
  project: 'Arm', purpose: 'A classroom arm', accepted: ['Region: European Union'], standards: [], documents: [design()], date: '2026-12-16',
  facesOf: () => ({ faces: [], known: { building: true } }), ...overrides,
});

/** The blocks under one level-2 heading. */
function section(report: Report, title: string): Block[] {
  const start = report.blocks.findIndex(block => block.kind === 'heading' && block.level === 2 && block.text === title);
  expect(start, title).toBeGreaterThanOrEqual(0);
  const end = report.blocks.findIndex((block, index) => index > start && block.kind === 'heading' && block.level === 2);
  return report.blocks.slice(start + 1, end < 0 ? undefined : end);
}
const tables = (blocks: Block[]) => blocks.filter(block => block.kind === 'table');
const words = (blocks: Block[]) => JSON.stringify(blocks);

describe('rationale report', () => {
  it('lists what was considered for each decision, chosen and rejected with reasons', () => {
    const report = buildReport(input());
    expect(report.title).toBe('Design rationale - Arm');
    const [options] = tables(section(report, 'Decisions and options considered'));
    expect(options.caption).toBe('Options considered for D1');
    expect(options.rows.map(row => row[row.length - 1])).toEqual(['Chosen', 'Rejected: Too flexible for the reach.']);
    expect(tables(section(report, 'Rejected alternatives'))[0].rows).toHaveLength(2);
  });

  it('never presents an estimate as a result', () => {
    const report = buildReport(input());
    const [material, sweep] = tables(section(report, 'Decisions and options considered'));
    expect(material.rows[0]).toContain('54 g (Estimate)');
    expect(material.rows[0]).toContain('3.2 MPa (Estimate)');
    expect(material.rows[1]).toContain('Not estimated');
    // The one figure that came from a run is labeled as such, with the run.
    expect(sweep.rows[1]).toContain('48 g (Result: study-run-1)');
    expect(words(section(report, 'About this report'))).not.toContain('No solver has run');

    const estimated = design();
    estimated.decisions = estimated.decisions!.slice(0, 1);
    expect(words(section(buildReport(input({ documents: [estimated] })), 'About this report'))).toContain('No solver has run');
  });

  it('shows which requirements decisions cover, without calling any satisfied', () => {
    const report = buildReport(input());
    const [coverage] = tables(section(report, 'Requirement coverage'));
    const covered = coverage.rows.filter(row => row[coverage.head.indexOf('Coverage')] === 'Decision recorded');
    expect(covered).toHaveLength(1);
    expect(covered[0][coverage.head.indexOf('Decisions')]).toBe('D1');
    expect(words(section(report, 'Requirement coverage'))).not.toMatch(/satisfied/i);
  });

  it('matches standards to requirements with the recorded judgement, and marks the rest not judged', () => {
    const cited = design().referenceLinks![0];
    const other = { entryId: 'x', kind: 'standard' as const, issuingBody: 'ISO', identifier: 'ISO 10218-1:2025', edition: '2025', title: 'Robots', url: 'https://www.iso.org/standard/73933.html' };
    const [matrix] = tables(section(buildReport(input({ standards: [other] })), 'Standards compliance matrix'));
    expect(matrix.rows[0].slice(2, 7)).toEqual([expect.stringMatching(/^R\d+ /), design().name, expect.any(String), cited.reason || 'None given', 'D1']);
    expect(matrix.rows.at(-1)).toEqual([{ text: 'ISO 10218-1:2025', href: other.url }, '2025', 'No requirement linked', 'Project', 'Not judged', 'None given', 'None']);
  });

  it('reports a study as defined or unresolved, never solved', () => {
    const studies = words(section(buildReport(input()), 'Studies'));
    expect(studies).toMatch(/Defined, not solved|Unresolved|faces have not been checked/);
    expect(studies).not.toMatch(/safety factor|ready for solve/i);
  });

  it('lists what is still open, and records that have drifted from their part', () => {
    const report = buildReport(input());
    expect(words(section(report, 'Open items and assumptions'))).toContain('requirements have no recorded decision');
    expect(words(section(report, 'Decisions and options considered'))).not.toContain('Check this record');

    const changed = design();
    changed.parts = changed.parts.map(part => ({ ...part, material: null }));
    const drifted = buildReport(input({ documents: [changed] }));
    expect(words(section(drifted, 'Decisions and options considered'))).toContain('Check this record');
    expect(words(section(drifted, 'Open items and assumptions'))).toContain('D1 Which material');
  });

  it('counts a part saved on its own once, not again from the designs that pin it', () => {
    const assembly = design();
    const part = { ...assembly.parts[0], decisions: [{ ...assembly.decisions![1], id: 'pinned', question: 'Pinned?' }] };
    assembly.parts[0] = part;
    const asked = (documents: ReportInput['documents']) => words(buildReport(input({ documents })).blocks).split('"Pinned?"').length;
    expect(words(buildReport(input({ documents: [assembly] })).blocks)).toContain('Pinned?');
    expect(asked([assembly, { ...part, decisions: [] }])).toBe(1);
  });

  it('says plainly when nothing is recorded', () => {
    const report = buildReport(input({ documents: [newPart('Empty')], accepted: [], purpose: '' }));
    expect(words(section(report, 'Decisions and options considered'))).toContain('No decisions have been recorded yet');
    expect(words(section(report, 'Requirement coverage'))).toContain('No requirements are recorded');
  });
});

describe('Markdown', () => {
  it('keeps what people typed as text, and tables whole', () => {
    const markdown = toMarkdown({
      title: 'Design rationale - <img src=x>',
      blocks: [
        { kind: 'paragraph', text: '# not a heading\n<script>alert(1)</script>' },
        { kind: 'table', caption: 'c', head: ['A', 'B'], rows: [['one | two', { text: 'ref]', href: 'https://example.org/a_(b)<c>' }]] },
      ],
    });
    expect(markdown).toContain('# Design rationale - \\<img src=x\\>');
    expect(markdown).toContain('\\# not a heading \\<script\\>');
    expect(markdown).toContain('| one \\| two | [ref\\]](<https://example.org/a_(b)%3Cc%3E>) |');
    expect(markdown).not.toContain('<script>');
  });

  it('carries the same sections as the page', () => {
    const report = buildReport(input());
    const markdown = toMarkdown(report);
    for (const block of report.blocks) if (block.kind === 'heading') expect(markdown).toContain(`${'#'.repeat(block.level)} ${block.text.split('?')[0].replace(/[_*[\]<>|]/g, '\\$&')}`);
    expect(markdown).toContain('Options considered for D1');
  });
});
