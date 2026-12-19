import type { MotionRole } from './motion';
import { roleStates } from './motion';

/** The motion role shown on one component. */
export interface MotionGlyph { id: string; name: string; role: MotionRole }

/** A box on the canvas, in pixels. */
export interface ScreenBox { x: number; y: number; width: number; height: number }

/** Where a component is on screen: its middle, in canvas pixels. */
export type GlyphAnchor = (id: string) => { x: number; y: number } | null;

/* One shape per role, so they differ without color: a ground symbol, a padlock,
 * a turning arrow around a motor shaft and an open double arrow. */
const paths: Record<MotionRole, string> = {
  ground: 'M7 1.5V7M2 7h10M3.5 7l-2 3.5M7 7l-2 3.5M10.5 7l-2 3.5',
  static: 'M3 6.5h8v5.5H3zM4.75 6.5V4.5a2.25 2.25 0 0 1 4.5 0v2',
  driven: 'M11.8 7A4.8 4.8 0 1 1 9.4 2.85M9.2 .8l.6 2.3-2.3.6M7 6a1 1 0 1 0 .01 0',
  free: 'M1.5 7h11M4 4.5L1.5 7 4 9.5M10 4.5L12.5 7 10 9.5',
};

const svg = (role: MotionRole) =>
  `<svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true" focusable="false"><path d="${paths[role]}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** Role chips drawn as HTML over the canvas. They let the pointer through, so a part
 * can still be picked up under them. */
export class MotionGlyphLayer {
  private root = document.createElement('div');
  private glyphs: MotionGlyph[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.root.className = 'motion-glyphs';
    // Right after the canvas, so panels and bars paint over it.
    canvas.after(this.root);
  }

  set(glyphs: MotionGlyph[]): void {
    this.glyphs = glyphs;
    this.root.replaceChildren(...glyphs.map(glyph => {
      const element = document.createElement('div');
      element.className = `motion-glyph is-${glyph.role}`;
      element.setAttribute('role', 'img');
      element.setAttribute('aria-label', `${glyph.name}: ${roleStates[glyph.role]}`);
      element.innerHTML = svg(glyph.role);
      element.append(roleStates[glyph.role]);
      return element;
    }));
  }

  /** Places the chips clear of `taken` and returns where they went, for what else is drawn over the
   * canvas to keep clear of. */
  update(anchor: GlyphAnchor, taken: readonly ScreenBox[] = []): ScreenBox[] {
    const placed: ScreenBox[] = [...taken];
    this.glyphs
      .map((glyph, i) => ({ element: this.root.children[i] as HTMLElement, at: anchor(glyph.id) }))
      // Upper chips keep their place; lower ones make way.
      .sort((a, b) => (a.at?.y ?? 0) - (b.at?.y ?? 0))
      .forEach(({ element, at }) => {
        element.hidden = !at;
        if (!at) return;
        const width = element.offsetWidth, height = element.offsetHeight;
        const x = at.x - width / 2;
        let y = at.y - height / 2;
        for (let moved = true; moved;) {
          moved = false;
          for (const other of placed) {
            if (x < other.x + other.width && other.x < x + width && y < other.y + other.height && other.y < y + height) {
              y = other.y + other.height + 1;
              moved = true;
            }
          }
        }
        placed.push({ x, y, width, height });
        element.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      });
    return placed.slice(taken.length);
  }

  dispose(): void {
    this.root.remove();
  }
}
