import { Vector3, type OrthographicCamera } from 'three';
import type { SketchLabel } from './sketchLabels';

/** Sketch dimension values drawn as HTML over the canvas. Each repeats a row of the
 * sketch browser, which is the keyboard path, so the layer is hidden from
 * assistive technology. */
export class LabelLayer {
  private root = document.createElement('div');
  private labels: SketchLabel[] = [];

  constructor(canvas: HTMLCanvasElement, private onActivate: (id: string) => void) {
    this.root.className = 'sketch-labels';
    this.root.setAttribute('aria-hidden', 'true');
    canvas.parentElement!.append(this.root);
  }

  set(labels: SketchLabel[]): void {
    this.labels = labels;
    this.root.replaceChildren(...labels.map(label => {
      const element = document.createElement('div');
      element.className = `sketch-label is-${label.state}`;
      element.textContent = label.text;
      element.title = 'Edit this dimension';
      element.addEventListener('click', () => this.onActivate(label.id));
      return element;
    }));
  }

  update(camera: OrthographicCamera, width: number, height: number): void {
    this.labels.forEach((label, i) => {
      const element = this.root.children[i] as HTMLElement;
      const p = new Vector3(...label.anchor).project(camera);
      // Clear of the line: half the label's own size plus a gap, along its direction.
      const x = (p.x + 1) * width / 2 + label.offset[0] * (element.offsetWidth / 2 + 8);
      const y = (1 - p.y) * height / 2 + label.offset[1] * (element.offsetHeight / 2 + 8);
      element.style.transform = `translate(${x - element.offsetWidth / 2}px, ${y - element.offsetHeight / 2}px)`;
    });
  }

  dispose(): void {
    this.root.remove();
  }
}
