/* The sheet as SVG, sized in millimetres so it prints to scale. The screen shows the same
 * markup the download holds. */
import { fontSize, layerStyle, type Layer, type Mark, type Sheet } from './sheet';

const escape = (text: string) => text.replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);
const number = (value: number) => String(Math.round(value * 1000) / 1000);

export function toSvg(sheet: Sheet, title: string, { standalone = true } = {}): string {
  const x = (value: number) => number(value);
  const y = (value: number) => number(sheet.height - value);
  const point = ([u, v]: readonly [number, number]) => `${x(u)} ${y(v)}`;
  const shape = (mark: Exclude<Mark, { kind: 'text' }>): string => {
    if (mark.kind === 'line') return `<path d="M${point(mark.a)}L${point(mark.b)}"/>`;
    if (mark.kind === 'polyline') return `<path d="M${mark.points.map(point).join('L')}"/>`;
    if (mark.kind === 'fill') return `<path d="M${mark.points.map(point).join('L')}Z" fill="currentColor" stroke="none"/>`;
    if (mark.sweep >= Math.PI * 2 - 1e-6) return `<circle cx="${x(mark.c[0])}" cy="${y(mark.c[1])}" r="${number(mark.r)}"/>`;
    const at = (angle: number) => point([mark.c[0] + mark.r * Math.cos(angle), mark.c[1] + mark.r * Math.sin(angle)]);
    // Counterclockwise on paper is the negative sweep direction once y points down.
    return `<path d="M${at(mark.start)}A${number(mark.r)} ${number(mark.r)} 0 ${mark.sweep > Math.PI ? 1 : 0} 0 ${at(mark.start + mark.sweep)}"/>`;
  };
  const text = (mark: Extract<Mark, { kind: 'text' }>) => mark.text ? `<text transform="translate(${point(mark.at)})${mark.angle ? ' rotate(-90)' : ''}" font-size="${number(fontSize(mark.height))}"${mark.anchor === 'start' ? '' : ` text-anchor="${mark.anchor}"`}${mark.bold ? ' font-weight="bold"' : ''}>${escape(mark.text)}</text>` : '';
  const layers = (Object.keys(layerStyle) as Layer[]).map(layer => {
    const marks = sheet.marks.filter(mark => mark.layer === layer);
    if (!marks.length) return '';
    const { width, dash } = layerStyle[layer];
    const shapes = marks.flatMap(mark => mark.kind === 'text' ? [] : shape(mark)).join('');
    const words = marks.flatMap(mark => mark.kind === 'text' ? text(mark) : []).join('');
    return `<g data-layer="${layer}">`
      + (shapes ? `<g fill="none" stroke="currentColor" stroke-width="${width}"${dash.length ? ` stroke-dasharray="${dash.join(' ')}"` : ''} stroke-linecap="round" stroke-linejoin="round">${shapes}</g>` : '')
      + (words ? `<g fill="currentColor" font-family="Helvetica, Arial, sans-serif">${words}</g>` : '')
      + '</g>';
  }).join('');
  const size = standalone ? ` width="${sheet.width}mm" height="${sheet.height}mm"` : '';
  return `${standalone ? '<?xml version="1.0" encoding="UTF-8"?>\n' : ''}<svg xmlns="http://www.w3.org/2000/svg"${size} viewBox="0 0 ${sheet.width} ${sheet.height}" color="#111111"${standalone ? '' : ' aria-hidden="true" focusable="false"'}>`
    + (standalone ? `<title>${escape(title)}</title>` : '')
    + `<rect width="${sheet.width}" height="${sheet.height}" fill="#ffffff"/>${layers}</svg>`;
}
