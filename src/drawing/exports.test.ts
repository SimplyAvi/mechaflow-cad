/* The sheet and the three files it is saved as. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import drawnFile from '../../tests/fixtures/documents/drawn.mfpart.json';
import { encodeLabel, segmentKeys, stepChoices, type LabelValues } from '../fabrication/label';
import data from '../../data/fabrication.seed.json';
import type { DrawingSetup, PartDocument } from '../precision/documents';
import { elbow, extruded, flange, geometryOf } from '../test/drawingParts';
import { drawingOf, makeDrawing } from './drawing';
import { toDxf } from './dxf';
import type { DrawingGeometry, Point2 } from './geometry';
import { hatchLines, LABEL_CELL, sheetSizes } from './layout';
import { toPdf } from './pdf';
import { clip, textWidth, wrap, type Mark, type Sheet } from './sheet';
import { toSvg } from './svg';

let kernel: OcctKernel;
let link: { part: PartDocument; geometry: DrawingGeometry };
beforeAll(async () => {
  kernel = await OcctKernel.init();
  const part = elbow(kernel);
  link = { part, geometry: geometryOf(kernel, part) };
});

const withSetup = (part: PartDocument, setup: Partial<DrawingSetup>): PartDocument => ({ ...part, drawing: { ...drawingOf(part), ...setup } });
const draw = (part: PartDocument, geometry = geometryOf(kernel, part)) => makeDrawing(part, geometry, '2026-01-02');
const texts = (sheet: Sheet) => sheet.marks.flatMap(mark => mark.kind === 'text' ? [mark] : []);
const at = (sheet: Sheet, text: string) => texts(sheet).find(mark => mark.text === text)!.at;
function points(mark: Mark): Point2[] {
  if (mark.kind === 'line') return [mark.a, mark.b];
  if (mark.kind === 'text') return [mark.at];
  if (mark.kind === 'arc') return [[mark.c[0] - mark.r, mark.c[1] - mark.r], [mark.c[0] + mark.r, mark.c[1] + mark.r]];
  return mark.points;
}

describe('the sheet', () => {
  it('carries the title block, the notes and the dimensions', () => {
    const words = texts(draw(link.part, link.geometry).sheet).map(mark => mark.text);
    expect(words).toEqual(expect.arrayContaining(['Elbow link', 'Aluminum 6061-T6', 'CNC milling', 'ISO 2768-m', '2026-01-02', '2× Ø10 THRU', 'Ø12 × 8 DEEP', 'SECTION A-A', '120', '16']));
    expect(words).toContain('Remove burrs and break sharp edges.');
  });

  it('carries the process label as decided so far, and has room for the longest one', () => {
    const words = (part: PartDocument) => texts(draw(part, link.geometry).sheet).map(mark => mark.text);
    expect(words(link.part)).toEqual(expect.arrayContaining(['PROCESS LABEL', 'CNC-AL6061-X-X-X']));
    const finished: PartDocument = { ...link.part, fabrication: [{ id: 'finish', choice: 'anodize-2' }] };
    expect(words(finished)).toContain('CNC-AL6061-X-AN2-X');

    const widest = (ids: string[], key: (typeof segmentKeys)[number]) =>
      ids.reduce((best, id) => textWidth(encodeLabel({ [key]: id } as LabelValues), 2.5) > textWidth(encodeLabel({ [key]: best } as LabelValues), 2.5) ? id : best);
    const longest = encodeLabel({
      process: widest(Object.keys(data.processes), 'process'),
      material: widest([...Object.keys(data.materials), ...Object.keys(data.feedstocks)], 'material'),
      'heat-treatment': widest(Object.keys(stepChoices('heat-treatment')), 'heat-treatment'),
      finish: widest(Object.keys(stepChoices('finish')), 'finish'),
      marking: widest(Object.keys(stepChoices('marking')), 'marking'),
    });
    expect(clip(longest, 2.5, LABEL_CELL - 2.4)).toBe(longest);
  });

  it('notes the accepted finish and heat treatment on the sheet and in every export', () => {
    const accepted: PartDocument = { ...link.part, fabrication: [{ id: 'heat-treatment', choice: 'none' }, { id: 'finish', choice: 'as-made' }] };
    const { sheet } = draw(accepted, link.geometry);
    const words = texts(sheet).map(mark => mark.text);
    expect(words).toEqual(expect.arrayContaining(['As made', 'No heat treatment']));
    // Surface texture is the only note left unstated.
    expect(words.filter(word => word === 'Not specified')).toHaveLength(1);
    for (const file of [toSvg(sheet, accepted.name), toPdf(sheet, accepted.name), toDxf(sheet)]) {
      expect(file).toContain('As made');
      expect(file).toContain('No heat treatment');
    }

    const typed = texts(draw(withSetup(accepted, { finish: 'Clear anodize' }), link.geometry).sheet).map(mark => mark.text);
    expect(typed).toContain('Clear anodize');
    expect(typed).not.toContain('As made');
    expect(texts(draw(link.part, link.geometry).sheet).filter(mark => mark.text === 'Not specified')).toHaveLength(3);
  });

  it('keeps everything on the paper, in either projection', () => {
    for (const part of [link.part, flange(kernel), drawnFile.document as unknown as PartDocument]) {
      for (const projection of ['first-angle', 'third-angle'] as const) {
        const { sheet } = draw(withSetup(part, { projection }));
        expect([sheet.width, sheet.height]).toEqual(sheetSizes[sheet.size]);
        for (const [x, y] of sheet.marks.flatMap(points)) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(sheet.width);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(sheet.height);
        }
      }
    }
  });

  it('puts the view from above below the front view in first angle, and above it in third', () => {
    const first = draw(link.part, link.geometry).sheet, third = draw(withSetup(link.part, { projection: 'third-angle' }), link.geometry).sheet;
    // 16 is the thickness, on the view from above; 40 is the width, on the front view.
    expect(at(first, '16')[1]).toBeLessThan(at(first, '40')[1]);
    expect(at(third, '16')[1]).toBeGreaterThan(at(third, '40')[1]);
  });

  it('draws at a standard scale that fits, enlarging small parts and shrinking large ones', () => {
    const tiny = draw(extruded('Shim', { rectangle: [6, 4] }, 1)).sheet;
    expect(tiny.scale).toBeGreaterThanOrEqual(5);
    const large = draw(extruded('Panel', { rectangle: [900, 600] }, 20)).sheet;
    expect([0.2, 0.1]).toContain(large.scale);
    expect(texts(large).map(mark => mark.text)).toContain(`1:${1 / large.scale}`);
    expect(draw(withSetup(link.part, { sheet: 'A4' }), link.geometry).sheet).toMatchObject({ size: 'A4' });
  });

  it('hatches inside the boundary and not inside a hole in it', () => {
    const square = (size: number, origin: number): Point2[] => [[origin, origin], [origin + size, origin], [origin + size, origin + size], [origin, origin + size], [origin, origin]];
    const lines = hatchLines([square(30, 0), square(10, 10)], 3);
    expect(lines.length).toBeGreaterThan(5);
    for (const [a, b] of lines) {
      const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      expect(middle[0] > 10 && middle[0] < 20 && middle[1] > 10 && middle[1] < 20).toBe(false);
      expect(b[0] - a[0]).toBeCloseTo(b[1] - a[1], 9);
    }
  });

  it('wraps and shortens text to its width', () => {
    for (const line of wrap('Deburr all edges and mask the bearing seats before anodizing', 2.5, 30)) expect(textWidth(line, 2.5)).toBeLessThanOrEqual(30);
    expect(wrap('a'.repeat(80), 2.5, 20).join('')).toHaveLength(80);
    expect(clip('A very long part name indeed', 2.5, 15)).toMatch(/…$/);
  });
});

describe('the files', () => {
  it('writes SVG sized in millimetres, with the text escaped', () => {
    const part = withSetup({ ...link.part, name: 'Arm <&> "link"' }, { finish: 'Black & clear' });
    const svg = toSvg(draw(part, link.geometry).sheet, part.name);
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(parsed.querySelector('parsererror')).toBeNull();
    expect(parsed.documentElement.getAttribute('width')).toBe('420mm');
    expect(parsed.querySelector('title')!.textContent).toBe(part.name);
    expect([...parsed.querySelectorAll('text')].map(node => node.textContent)).toContain('Black & clear');
    expect(parsed.querySelectorAll('circle').length).toBeGreaterThanOrEqual(5);
  });

  it('writes a one-page PDF at true size whose cross-reference table is exact', () => {
    const part = { ...link.part, name: 'Link (rev B) \\ µ' };
    const pdf = toPdf(draw(part, link.geometry).sheet, part.name);
    expect(pdf.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdf.endsWith('%%EOF\n')).toBe(true);
    expect([...pdf].every(char => char.charCodeAt(0) < 128)).toBe(true);
    expect(pdf).toContain('/MediaBox [0 0 1190.551 841.89]');
    expect(pdf).toContain('(Link \\(rev B\\) \\\\ \\265)');
    expect(pdf).toContain('(2\\327 \\33010 THRU)');
    const start = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(start, start + 4)).toBe('xref');
    const offsets = [...pdf.slice(start).matchAll(/(\d{10}) 00000 n/g)].map(match => Number(match[1]));
    offsets.forEach((offset, i) => expect(pdf.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true));
    const length = Number(/\/Length (\d+) >>\nstream\n/.exec(pdf)![1]);
    expect(pdf.indexOf('\nendstream') - pdf.indexOf('stream\n') - 'stream\n'.length).toBe(length);
  });

  it('says which characters the PDF cannot write', () => {
    const plan = draw(withSetup(link.part, { finish: '黒' }), link.geometry).plan;
    expect(plan.findings).toContainEqual({ kind: 'note', text: expect.stringContaining('黒') });
  });

  it('writes DXF whose views measure the part in millimetres, at any sheet scale', () => {
    for (const part of [link.part, withSetup(link.part, { sheet: 'A4' })]) {
      const { sheet } = draw(part, link.geometry);
      const lines = toDxf(sheet).trimEnd().split('\n');
      expect(lines.length % 2).toBe(0);
      const pairs = Array.from({ length: lines.length / 2 }, (_, i) => [Number(lines[i * 2]), lines[i * 2 + 1]] as const);
      expect(pairs.every(([code]) => Number.isInteger(code))).toBe(true);
      expect(pairs.at(-1)).toEqual([0, 'EOF']);
      const entities = pairs.reduce<{ type: string; codes: Map<number, string> }[]>((found, [code, value]) => {
        if (code === 0) found.push({ type: value, codes: new Map() });
        else found.at(-1)?.codes.set(code, value);
        return found;
      }, []);
      const radii = entities.filter(entity => entity.type === 'CIRCLE' && entity.codes.get(8) === 'VISIBLE').map(entity => Number(entity.codes.get(40)));
      // The two Ø10 holes, the two Ø5.5 and the Ø12, on the front view.
      expect(radii.sort((a, b) => a - b)).toEqual([2.75, 2.75, 5, 5, 6]);
      const written = entities.filter(entity => entity.type === 'TEXT').map(entity => entity.codes.get(1));
      expect(written).toContain('2\\U+00D7 %%c10 THRU');
      for (const layer of ['VISIBLE', 'HIDDEN', 'CENTER', 'DIMENSION', 'HATCH', 'FRAME']) expect(entities.some(entity => entity.codes.get(8) === layer)).toBe(true);
    }
  });
});
