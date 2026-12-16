/* The sheet as a one-page PDF at its true size, written by hand: paths and the built-in
 * Helvetica fonts, so nothing is embedded. */
import { fontSize, layerStyle, textWidth, type Mark, type Sheet } from './sheet';

const POINTS = 72 / 25.4;
const number = (value: number) => String(Math.round(value * 1000) / 1000);
/** WinAnsiEncoding's characters outside Latin-1, by their byte. */
const WIN_ANSI: Record<string, number> = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99, 'Œ': 0x8c, 'œ': 0x9c, 'Š': 0x8a, 'š': 0x9a, 'Ž': 0x8e, 'ž': 0x9e, 'Ÿ': 0x9f };
const byteOf = (char: string): number | null => {
  const code = char.charCodeAt(0);
  if ((code >= 0x20 && code < 0x7f) || (code >= 0xa0 && code <= 0xff)) return code;
  return WIN_ANSI[char] ?? null;
};
/** Characters the PDF's fonts cannot write; they appear as question marks. */
export const unwritable = (texts: string[]): string[] => [...new Set(texts.flatMap(text => [...text].filter(char => char !== '\n' && char !== '\t' && byteOf(char) === null)))];

/** A PDF string literal, in ASCII. */
const literal = (text: string) => `(${[...text].map(char => {
  const byte = byteOf(char) ?? 0x3f;
  if (byte > 0x7e) return `\\${byte.toString(8).padStart(3, '0')}`;
  return '()\\'.includes(char) ? `\\${char}` : String.fromCharCode(byte);
}).join('')})`;

function content(sheet: Sheet): string {
  const out: string[] = ['1 J 1 j'];
  const at = ([x, y]: readonly [number, number]) => `${number(x * POINTS)} ${number(y * POINTS)}`;
  let style = '';
  const stroke = (mark: Mark) => {
    const { width, dash } = layerStyle[mark.layer];
    const next = `${number(width * POINTS)} w [${dash.map(value => number(value * POINTS)).join(' ')}] 0 d`;
    if (next !== style) out.push(style = next);
  };
  for (const mark of sheet.marks) {
    if (mark.kind === 'text') {
      if (!mark.text) continue;
      const size = fontSize(mark.height);
      const shift = mark.anchor === 'start' ? 0 : textWidth(mark.text, mark.height) / (mark.anchor === 'middle' ? 2 : 1);
      const [cos, sin] = mark.angle ? [0, 1] : [1, 0];
      out.push(`BT /${mark.bold ? 'F2' : 'F1'} ${number(size * POINTS)} Tf ${cos} ${sin} ${-sin} ${cos} ${at([mark.at[0] - cos * shift, mark.at[1] - sin * shift])} Tm ${literal(mark.text)} Tj ET`);
      continue;
    }
    if (mark.kind === 'fill') {
      out.push(`${at(mark.points[0])} m ${mark.points.slice(1).map(point => `${at(point)} l`).join(' ')} f`);
      continue;
    }
    stroke(mark);
    if (mark.kind === 'line') out.push(`${at(mark.a)} m ${at(mark.b)} l S`);
    else if (mark.kind === 'polyline') out.push(`${at(mark.points[0])} m ${mark.points.slice(1).map(point => `${at(point)} l`).join(' ')} S`);
    else {
      // Cubic Béziers of at most a quarter turn each.
      const count = Math.max(1, Math.ceil(mark.sweep / (Math.PI / 2) - 1e-6));
      const step = mark.sweep / count, handle = 4 / 3 * Math.tan(step / 4) * mark.r;
      const on = (angle: number): [number, number] => [mark.c[0] + mark.r * Math.cos(angle), mark.c[1] + mark.r * Math.sin(angle)];
      const curves = Array.from({ length: count }, (_, i) => {
        const a = mark.start + step * i, b = a + step, from = on(a), to = on(b);
        return `${at([from[0] - handle * Math.sin(a), from[1] + handle * Math.cos(a)])} ${at([to[0] + handle * Math.sin(b), to[1] - handle * Math.cos(b)])} ${at(to)} c`;
      });
      out.push(`${at(on(mark.start))} m ${curves.join(' ')} S`);
    }
  }
  return out.join('\n');
}

export function toPdf(sheet: Sheet, title: string): string {
  const body = content(sheet);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${number(sheet.width * POINTS)} ${number(sheet.height * POINTS)}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Title ${literal(title)} /Producer (MechaFlow CAD) >>`,
  ];
  // Everything is ASCII, so string lengths are byte offsets.
  let file = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return file;
}
