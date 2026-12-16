/* The sheet as an ASCII DXF (release 12, which nearly everything reads). Coordinates are
 * divided by the drawing scale, so the views measure the part's true millimetres and the
 * frame and lettering grow to match. */
import { fontSize, layerStyle, type Layer, type Sheet } from './sheet';

const number = (value: number) => String(Math.round(value * 1e6) / 1e6);
const layerNames: Record<Layer, string> = {
  frame: 'FRAME', visible: 'VISIBLE', smooth: 'TANGENT', hidden: 'HIDDEN', center: 'CENTER', centermark: 'CENTERMARK', dimension: 'DIMENSION', hatch: 'HATCH', text: 'TEXT',
};
const lineType = (layer: Layer) => layer === 'hidden' ? 'DASHED' : layer === 'center' ? 'CENTER' : 'CONTINUOUS';

/** DXF's codes for the drawing symbols; other characters as Unicode escapes. */
const encode = (text: string) => [...text].map(char => {
  if (char === 'Ø') return '%%c';
  if (char === '°') return '%%d';
  if (char === '±') return '%%p';
  const code = char.codePointAt(0)!;
  if (code >= 0x20 && code < 0x7f) return char;
  return code < 0x20 ? ' ' : `\\U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
}).join('');

export function toDxf(sheet: Sheet): string {
  const size = 1 / sheet.scale;
  const out: (string | number)[] = [];
  const put = (...pairs: (string | number)[]) => out.push(...pairs);
  const point = (code: number, [x, y]: readonly [number, number]) => put(code, number(x * size), code + 10, number(y * size), code + 20, 0);

  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$LTSCALE', 40, number(size), 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'TABLES');
  put(0, 'TABLE', 2, 'LTYPE', 70, 3);
  // Dash lengths are paper millimetres; $LTSCALE grows them with everything else.
  for (const [name, description, dashes] of [['CONTINUOUS', 'Solid', []], ['DASHED', 'Hidden __ __', layerStyle.hidden.dash], ['CENTER', 'Center ____ _ ____', layerStyle.center.dash]] as const) {
    put(0, 'LTYPE', 2, name, 70, 0, 3, description, 72, 65, 73, dashes.length, 40, number(dashes.reduce((sum, value) => sum + value, 0)));
    dashes.forEach((value, i) => put(49, number(i % 2 ? -value : value)));
  }
  put(0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, Object.keys(layerNames).length);
  for (const [layer, name] of Object.entries(layerNames)) put(0, 'LAYER', 2, name, 70, 0, 62, 7, 6, lineType(layer as Layer));
  put(0, 'ENDTAB', 0, 'ENDSEC');

  put(0, 'SECTION', 2, 'ENTITIES');
  for (const mark of sheet.marks) {
    const layer = layerNames[mark.layer];
    const line = (a: readonly [number, number], b: readonly [number, number]) => { put(0, 'LINE', 8, layer); point(10, a); point(11, b); };
    if (mark.kind === 'line') line(mark.a, mark.b);
    else if (mark.kind === 'polyline') mark.points.slice(1).forEach((next, i) => line(mark.points[i], next));
    else if (mark.kind === 'arc') {
      const full = mark.sweep >= Math.PI * 2 - 1e-6;
      put(0, full ? 'CIRCLE' : 'ARC', 8, layer);
      point(10, mark.c);
      put(40, number(mark.r * size));
      const degrees = (angle: number) => number(((angle * 180 / Math.PI) % 360 + 360) % 360);
      if (!full) put(50, degrees(mark.start), 51, degrees(mark.start + mark.sweep));
    } else if (mark.kind === 'fill') {
      put(0, 'SOLID', 8, layer);
      // A triangle repeats its last corner.
      const [a, b, c] = mark.points;
      point(10, a); point(11, b); point(12, c); point(13, c);
    } else if (mark.text) {
      put(0, 'TEXT', 8, layer);
      point(10, mark.at);
      put(40, number(fontSize(mark.height) * 0.718 * size), 1, encode(mark.text), 50, mark.angle);
      if (mark.anchor !== 'start') {
        put(72, mark.anchor === 'middle' ? 1 : 2);
        point(11, mark.at);
      }
    }
  }
  put(0, 'ENDSEC', 0, 'EOF');
  return `${out.join('\n')}\n`;
}
