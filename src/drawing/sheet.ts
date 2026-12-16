/* The finished sheet as plain marks on paper, which the screen and every export draw alike.
 * Paper millimetres, origin at the bottom left, y up. */
import type { Point2 } from './geometry';

/** Line kinds after ISO 128, and the layers of the DXF file. */
export type Layer = 'frame' | 'visible' | 'smooth' | 'hidden' | 'center' | 'centermark' | 'dimension' | 'hatch' | 'text';

export const layerStyle: Record<Layer, { width: number; dash: number[] }> = {
  frame: { width: 0.5, dash: [] },
  visible: { width: 0.5, dash: [] },
  smooth: { width: 0.18, dash: [] },
  hidden: { width: 0.25, dash: [2, 1] },
  center: { width: 0.18, dash: [6, 1.2, 1, 1.2] },
  // ISO 128 draws the center lines of small circles continuous, where a chain would break up.
  centermark: { width: 0.18, dash: [] },
  dimension: { width: 0.18, dash: [] },
  hatch: { width: 0.13, dash: [] },
  text: { width: 0.18, dash: [] },
};

export type Anchor = 'start' | 'middle' | 'end';
export type Mark =
  | { kind: 'line'; layer: Layer; a: Point2; b: Point2 }
  | { kind: 'polyline'; layer: Layer; points: Point2[] }
  | { kind: 'arc'; layer: Layer; c: Point2; r: number; start: number; sweep: number }
  | { kind: 'fill'; layer: Layer; points: Point2[] }
  /** `height` is the height of a capital. `angle` is 0, or 90 for text read from the right. */
  | { kind: 'text'; layer: Layer; at: Point2; text: string; height: number; anchor: Anchor; angle: 0 | 90; bold?: boolean };

export interface Sheet {
  width: number;
  height: number;
  /** Paper millimetres per part millimetre. */
  scale: number;
  marks: Mark[];
}

// Advance widths of Helvetica, in thousandths of the font size, for the characters from space to ~.
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const OTHER: Record<string, number> = { '…': 1000, Ø: 778, '×': 584, '°': 400, '±': 584, µ: 556 };
/** The font size whose capitals are this tall. */
export const fontSize = (height: number): number => height / 0.718;
export const textWidth = (text: string, height: number): number =>
  [...text].reduce((sum, char) => sum + (WIDTHS[char.charCodeAt(0) - 32] ?? OTHER[char] ?? 600), 0) * fontSize(height) / 1000;

/** Text broken into lines no wider than `width`. */
export function wrap(text: string, height: number, width: number): string[] {
  return text.split('\n').flatMap(paragraph => {
    const lines: string[] = [];
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, height) <= width) { line = next; continue; }
      if (line) lines.push(line);
      line = word;
      // A word wider than the column is broken where it has to be.
      while (textWidth(line, height) > width && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && textWidth(line.slice(0, cut), height) > width) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    if (line) lines.push(line);
    return lines;
  });
}

/** `text`, shortened to fit `width`. */
export function clip(text: string, height: number, width: number): string {
  if (textWidth(text, height) <= width) return text;
  let end = text.length;
  while (end > 1 && textWidth(`${text.slice(0, end)}…`, height) > width) end--;
  return `${text.slice(0, end)}…`;
}
