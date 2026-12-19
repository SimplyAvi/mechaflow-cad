import { Vector3, type OrthographicCamera } from 'three';
import type { ConstraintKind } from './documents';
import type { Vec3 } from './model';
import type { MarkKind, RelationMark, SketchLabel } from './sketchLabels';

/** What follows the pointer while drawing: the size so far, and what a click would tie to. */
export interface CursorNote { at: Vec3; text: string; relation: ConstraintKind | 'on-edge' | null }

export interface LabelEvents {
  onActivate: (id: string) => void;
  /** A value is being dragged to `at`, in canvas pixels; `done` when it is let go there,
   * null when the drag is abandoned. */
  onMove: (id: string, at: { x: number; y: number } | null, done: boolean) => void;
}

const SVG = 'http://www.w3.org/2000/svg';
/** 16 by 16, drawn with the current color. */
const GLYPHS: Record<MarkKind, string> = {
  horizontal: 'M3 8H13',
  vertical: 'M8 3V13',
  coincident: 'M8 8m-4.5 0a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0M8 8h.01',
  'on-edge': 'M2 11H14M8 7m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0',
  parallel: 'M4 13L8 3M9 13L13 3',
  perpendicular: 'M8 3V12M3 12H13',
  equal: 'M3 6H13M3 10H13',
  tangent: 'M2 4H14M8 4m-4 4a4 4 0 1 0 8 0a4 4 0 1 0 -8 0',
  'free-across': 'M2 8H14M4.5 5.5L2 8L4.5 10.5M11.5 5.5L14 8L11.5 10.5',
  'free-up': 'M8 2V14M5.5 4.5L8 2L10.5 4.5M5.5 11.5L8 14L10.5 11.5',
  'free-both': 'M2 8H14M8 2V14M4 6L2 8L4 10M12 6L14 8L12 10M6 4L8 2L10 4M6 12L8 14L10 12',
  'free-size': 'M4 12L12 4M7.5 4H12V8.5M4 7.5V12H8.5',
  'free-angle': 'M2 10A7 7 0 0 1 14 10M5.3 8.8L2 10L1.4 6.5M10.7 8.8L14 10L14.6 6.5',
};

const shape = (className: string, d = ''): SVGPathElement => {
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('class', className);
  path.setAttribute('d', d);
  return path;
};

function glyph(kind: MarkKind): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.append(shape('relation-glyph', GLYPHS[kind]));
  return svg;
}

/** Sketch dimensions and relations drawn over the canvas: lines in SVG, values in HTML.
 * Each repeats a row of the sketch browser, which is the keyboard path, so the layer is
 * hidden from assistive technology. */
export class LabelLayer {
  private root = document.createElement('div');
  private drawing = document.createElementNS(SVG, 'svg');
  private note = document.createElement('div');
  private labels: SketchLabel[] = [];
  /** A dimension not placed yet, riding the pointer. */
  private preview: SketchLabel | null = null;
  private cursor: CursorNote | null = null;
  private relations: RelationMark[] = [];
  /** Kept by id, so a value being dragged survives being redrawn. */
  private values = new Map<string, HTMLDivElement>();
  private marks: HTMLSpanElement[] = [];
  private held: { id: string; x: number; y: number; moved: boolean } | null = null;
  /** Whether the last press ended as a drag, so a click that follows it edits nothing. */
  private dragged = false;

  constructor(private canvas: HTMLCanvasElement, private events: LabelEvents) {
    this.root.className = 'sketch-labels';
    this.root.setAttribute('aria-hidden', 'true');
    this.drawing.setAttribute('class', 'sketch-dimension-lines');
    this.note.className = 'sketch-cursor';
    this.note.hidden = true;
    this.root.append(this.drawing, this.note);
    canvas.parentElement!.append(this.root);
  }

  set(labels: SketchLabel[]): void {
    this.labels = labels;
    this.sync();
  }

  setRelations(relations: RelationMark[]): void {
    this.relations = relations;
    this.marks.forEach(mark => mark.remove());
    this.marks = relations.map(relation => {
      const mark = document.createElement('span');
      mark.className = 'sketch-relation';
      mark.dataset.relation = relation.kind;
      mark.append(glyph(relation.kind));
      this.root.append(mark);
      return mark;
    });
  }

  setPointer(preview: SketchLabel | null, cursor: CursorNote | null): void {
    this.preview = preview;
    this.cursor = cursor;
    this.sync();
    this.note.hidden = !cursor || (!cursor.text && !cursor.relation);
    if (cursor) this.note.replaceChildren(...cursor.relation ? [glyph(cursor.relation)] : [], cursor.text);
  }

  private shown(): SketchLabel[] {
    // A placed dimension being redrawn under the pointer replaces its old drawing.
    return this.preview ? [...this.labels.filter(label => label.id !== this.preview!.id), this.preview] : this.labels;
  }

  private look(label: SketchLabel): string {
    return `is-${label.state}${label === this.preview || label.waiting ? ' is-preview' : ''}${label.ghost ? ' is-ghost' : ''}${label.active ? ' is-active' : ''}`;
  }

  private sync(): void {
    const shown = this.shown();
    for (const [id, element] of this.values) {
      if (shown.some(label => label.id === id)) continue;
      element.remove();
      this.values.delete(id);
    }
    for (const label of shown) {
      let element = this.values.get(label.id);
      if (!element) {
        element = this.value(label.id);
        this.values.set(label.id, element);
        this.root.append(element);
      }
      element.className = `sketch-label ${this.look(label)}`;
      element.title = label.ghost ? 'Suggested, as drawn. Click to find it in the list.' : 'Edit this dimension, or drag to move it';
      element.textContent = label.text;
    }
  }

  private value(id: string): HTMLDivElement {
    const element = document.createElement('div');
    const local = (event: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: event.clientX - rect.x, y: event.clientY - rect.y };
    };
    element.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      // A suggestion stays where it is offered.
      if (element.classList.contains('is-ghost')) { this.dragged = false; return; }
      this.dragged = false;
      this.held = { id, x: event.clientX, y: event.clientY, moved: false };
      element.setPointerCapture?.(event.pointerId);
    });
    element.addEventListener('pointermove', event => {
      const held = this.held;
      if (held?.id !== id || (!held.moved && Math.hypot(event.clientX - held.x, event.clientY - held.y) <= 4)) return;
      held.moved = true;
      this.events.onMove(id, local(event), false);
    });
    element.addEventListener('pointerup', event => {
      this.dragged = this.held?.id === id && this.held.moved;
      this.held = null;
      if (this.dragged) this.events.onMove(id, local(event), true);
    });
    element.addEventListener('pointercancel', () => {
      if (this.held?.moved) this.events.onMove(id, null, true);
      this.held = null;
    });
    element.addEventListener('click', () => {
      if (!this.dragged) this.events.onActivate(id);
    });
    return element;
  }

  update(camera: OrthographicCamera, width: number, height: number): void {
    const project = (at: Vec3) => {
      const p = new Vector3(...at).project(camera);
      return { x: (p.x + 1) * width / 2, y: (1 - p.y) * height / 2 };
    };
    const place = (element: HTMLElement, x: number, y: number) => {
      element.style.transform = `translate(${x - element.offsetWidth / 2}px, ${y - element.offsetHeight / 2}px)`;
    };
    const paths: SVGPathElement[] = [];
    for (const label of this.shown()) {
      const lines = label.lines.map(line => line.map(project).map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(''));
      const heads = label.arrows.map(({ tip, tail }) => {
        const to = project(tip), from = project(tail);
        const length = Math.hypot(from.x - to.x, from.y - to.y) || 1;
        const u = (from.x - to.x) / length, v = (from.y - to.y) / length;
        const at = (along: number, across: number) => `${(to.x + u * along - v * across).toFixed(1)} ${(to.y + v * along + u * across).toFixed(1)}`;
        return `M${at(0, 0)}L${at(9, 3)}L${at(9, -3)}Z`;
      });
      const state = this.look(label);
      paths.push(shape(`dimension-line ${state}`, lines.join('')), shape(`dimension-arrow ${state}`, heads.join('')));
      const element = this.values.get(label.id)!;
      const { x, y } = project(label.anchor);
      place(element, x + label.offset[0] * (element.offsetWidth / 2 + 8), y + label.offset[1] * (element.offsetHeight / 2 + 8));
    }
    this.drawing.replaceChildren(...paths);
    // Marks sharing a place stand in a row beside it.
    const taken = new Map<string, number>();
    this.relations.forEach((relation, i) => {
      const { x, y } = project(relation.at);
      const key = `${Math.round(x / 12)}:${Math.round(y / 12)}`;
      const beside = taken.get(key) ?? 0;
      if (!relation.kind.startsWith('free-')) taken.set(key, beside + 1);
      // An arrow of what is free sits above and left of its point, clear of the relations.
      if (relation.kind.startsWith('free-')) place(this.marks[i], x - 12, y - 12);
      else place(this.marks[i], x + 12 + beside * 17, y + 12);
    });
    if (this.cursor) {
      const { x, y } = project(this.cursor.at);
      this.note.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
