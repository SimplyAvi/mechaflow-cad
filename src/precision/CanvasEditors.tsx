import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { toFaceUV } from '../kernel/references';
import type { AuthoringUnit } from '../types';
import { lengthFieldText, typedLength } from '../units/typedLength';
import type { SketchDimension } from './documents';
import type { Vec3 } from './model';
import type { SceneController } from './SceneController';
import { pointUv } from './sketchGeometry';
import { planePoint } from './SketchScene';
import type { Modeling } from './useModeling';
import { isPlacedDraft } from './featureDraft';

/* Values entered on the model itself: a dimension beside its line, a size typed while
 * drawing, the depth of an extrusion and the size of a hole or blend. Each is held over
 * the point of the model it sizes as the view moves. */

type Scene = RefObject<SceneController | null>;

/** Keeps the element given this ref beside a point of the model, `offset` pixels off it. */
function useHeld<T extends HTMLElement>(scene: Scene, at: Vec3 | null, [x, y]: [number, number]) {
  const ref = useRef<T>(null);
  const key = at && at.join();
  useLayoutEffect(() => {
    if (!ref.current || !at) return;
    return scene.current?.pin(ref.current, at, [x, y]);
  }, [key, x, y]); // eslint-disable-line react-hooks/exhaustive-deps -- the point is told apart by its coordinates.
  return ref;
}

const dimensionLabels = { distance: 'Distance', 'point-line': 'Distance', 'line-line': 'Distance', diameter: 'Diameter', angle: 'Angle' } as const;

/** A dimension's value, already holding what was measured, so Enter keeps it as drawn. */
function DimensionBox({ modeling, scene, target, at, onDone }: { modeling: Modeling; scene: Scene; target: SketchDimension; at: Vec3; onDone: () => void }) {
  const units = target.kind === 'angle' ? '°' : modeling.units;
  const initial = target.kind === 'angle' ? target.valueDeg : target.valueMm;
  const [value, setValue] = useState(() => target.kind === 'angle' ? String(Number(initial.toFixed(4))) : lengthFieldText(initial, modeling.units));
  // Below and beside the value, so the line and what it measures stay in sight.
  const held = useHeld<HTMLFormElement>(scene, at, [16, 16]);
  const send = (event: FormEvent) => {
    event.preventDefault();
    // A length may carry a unit of either system; one left as it was shown stays what it was.
    // A refused value keeps the keyboard, so the next thing typed corrects it.
    if (modeling.applyDimension(units === '°' ? value.trim() ? Number(value) : NaN : typedLength(value, units as AuthoringUnit, initial))) onDone();
  };
  const name = target.kind === 'distance' && target.axis ? (target.axis === 'u' ? 'Across' : 'Up') : dimensionLabels[target.kind];
  return <form ref={held} className="canvas-box" data-workspace-overlay="true" aria-label="Dimension" onSubmit={send}>
    <label>{name} ({units})
      <input name="length" autoFocus inputMode="decimal" value={value} onFocus={event => event.target.select()} onChange={event => setValue(event.target.value)} />
    </label>
    <button type="submit" className="is-primary" aria-label="Apply dimension" title="Apply dimension (Enter)">✓</button>
    <button type="button" className="panel-close" aria-label="Close editor" title="Close (Esc)" onClick={() => { modeling.openPanel(null); onDone(); }}>×</button>
  </form>;
}

/** A size typed while a shape is being drawn: the length, or width and height, or diameter. */
function EntryBox({ modeling, scene, first, onDone }: { modeling: Modeling; scene: Scene; first: string; onDone: () => void }) {
  const { units, tool, sessionFrame, draft } = modeling;
  // Where the pointer was when typing began: the box stays there, and the shape is sized toward it.
  const [pointer] = useState(() => scene.current?.sketchPointer ?? null);
  const [value, setValue] = useState(first);
  const [other, setOther] = useState('');
  const { chain, pending, sketch } = draft!;
  const start = tool === 'line' && chain ? pointUv(sketch, chain.last) : pending[0];
  const [u, v] = pointer ?? start;
  const held = useHeld<HTMLFormElement>(scene, planePoint(sessionFrame!, u, v).toArray(), [16, 16]);
  const labels = tool === 'line' ? ['Length', 'Angle'] : tool === 'rectangle' ? ['Width', 'Height'] : ['Diameter'];
  const send = (event: FormEvent) => {
    event.preventDefault();
    const second = !other.trim() ? null : tool === 'line' ? Number(other) : typedLength(other, units);
    if (modeling.submitEntry(typedLength(value, units), second, pointer)) onDone();
  };
  return <form ref={held} className="canvas-box is-entry" data-workspace-overlay="true" aria-label="Exact size" onSubmit={send}>
    <label>{labels[0]} ({units})
      <input name="size" autoFocus inputMode="decimal" value={value} onChange={event => setValue(event.target.value)} />
    </label>
    {labels[1] && <label>{labels[1]} ({tool === 'line' ? '°' : units})
      <input name="second-size" inputMode="decimal" value={other} placeholder="as drawn" onChange={event => setOther(event.target.value)} />
    </label>}
    <button type="submit" className="is-primary" aria-label="Place shape" title="Place (Enter)">✓</button>
  </form>;
}

type Arrow = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';
const arrows: readonly string[] = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] satisfies Arrow[];

/** How far a press moves, in pixels, before it is a drag, as for geometry in the view. */
const DRAG_PX = 5;

/** The pointer events of something dragged over the model, with its arrow keys. `start`
 * notes where a drag began, which each move is given back. */
function useDrag<S>(start: (at: { x: number; y: number }) => S, move: (at: { x: number; y: number }, from: S) => void, step: (key: Arrow) => void) {
  const held = useRef<{ from: S; pressed: { x: number; y: number }; moved: boolean } | null>(null);
  const at = (event: PointerEvent) => {
    const rect = (event.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    return { x: event.clientX - rect.x, y: event.clientY - rect.y };
  };
  const release = () => { held.current = null; };
  return {
    onPointerDown: (event: PointerEvent) => {
      event.preventDefault();
      (event.currentTarget as HTMLElement).focus({ preventScroll: true });
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      const pressed = at(event);
      held.current = { from: start(pressed), pressed, moved: false };
    },
    onPointerMove: (event: PointerEvent) => {
      const drag = held.current;
      if (!drag) return;
      const now = at(event);
      drag.moved ||= Math.hypot(now.x - drag.pressed.x, now.y - drag.pressed.y) > DRAG_PX;
      if (drag.moved) move(now, drag.from);
    },
    onPointerUp: release,
    onPointerCancel: release,
    onKeyDown: (event: KeyboardEvent) => {
      if (!arrows.includes(event.key)) return;
      event.preventDefault();
      step(event.key as Arrow);
    },
  };
}

/** The extrusion's depth, in a box on the model and on a handle that pulls it. */
function DepthBox({ modeling, scene, onDone }: { modeling: Modeling; scene: Scene; onDone: () => void }) {
  const { units, resized, depthText, setDepthText, depthPreview, problem, editor } = modeling;
  const middle = depthPreview?.middle ?? null;
  const box = useHeld<HTMLElement>(scene, middle, [24, -40]);
  const handle = useHeld<HTMLDivElement>(scene, middle, [-13, -13]);
  const depth = depthPreview?.depthMm ?? resized?.depthMm ?? 10;
  const least = (from: number) => Math.min(1, from);
  const set = (from: number, by: number) => setDepthText(lengthFieldText(Math.min(100000, Math.max(least(from), Math.round(from + by))), units));
  const pull = useDrag(
    at => {
      const project = (point: Vec3) => scene.current!.project(point);
      const { normal } = depthPreview!;
      const base = project(middle!), tip = project([0, 1, 2].map(i => middle![i] + normal[i]) as unknown as Vec3);
      let along: [number, number] = [tip.x - base.x, tip.y - base.y];
      let scale = Math.hypot(...along);
      // Seen end on the depth has no direction on screen: up makes it deeper, at the view's scale.
      if (scale < 0.25) {
        const spans = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map(axis => {
          const to = project([0, 1, 2].map(i => middle![i] + axis[i]) as unknown as Vec3);
          return Math.hypot(to.x - base.x, to.y - base.y);
        });
        scale = Math.max(...spans, 0.25);
        along = [0, -scale];
      }
      return { ...at, depth, along, scale };
    },
    (at, from) => set(from.depth, ((at.x - from.x) * from.along[0] + (at.y - from.y) * from.along[1]) / from.scale ** 2),
    key => set(depth, key === 'ArrowUp' || key === 'ArrowRight' ? 1 : -1),
  );
  const send = (event: FormEvent) => {
    event.preventDefault();
    void modeling.extrude(typedLength(depthText, units, resized?.depthMm ?? 10)).then(done => { if (done) onDone(); });
  };
  const close = () => { modeling.openPanel(null); onDone(); };
  return <>
    {depthPreview && <div ref={handle} className="canvas-handle" data-workspace-overlay="true" role="slider" tabIndex={0}
      aria-label="Depth handle" aria-orientation="vertical" aria-valuemin={least(depth)} aria-valuemax={100000} aria-valuenow={depth}
      aria-valuetext={`${lengthFieldText(depth, units)} ${units}`} title="Drag to set the depth" {...pull} />}
    <section ref={box} className="canvas-box is-depth" data-workspace-overlay="true" aria-label="Feature">
      <div className="panel-heading">
        <h2>{resized ? 'Edit depth' : 'Extrude'}</h2>
        <button type="button" className="panel-close" aria-label="Close editor" onClick={close}>×</button>
      </div>
      <form onSubmit={send}>
        <label>Extrusion depth ({units})
          <input name="length" autoFocus inputMode="decimal" value={depthText} onFocus={event => event.target.select()} onChange={event => setDepthText(event.target.value)} />
        </label>
        <button type="submit" className="is-primary">{resized ? 'Apply depth' : 'Create extrusion'}</button>
      </form>
      {editor.checking && <p className="panel-note" role="status">Checking…</p>}
      {(problem || editor.problem) && <p className="panel-problem" role="alert">{problem || editor.problem}</p>}
    </section>
  </>;
}

/** Why the feature being placed cannot be built, beside where it is placed. */
function HeldProblem({ scene, at, problem }: { scene: Scene; at: Vec3; problem: string }) {
  const held = useHeld<HTMLDivElement>(scene, at, [22, -44]);
  return <div ref={held} className="canvas-box is-chip" data-workspace-overlay="true"><p className="panel-problem" role="status">{problem}</p></div>;
}

/** The size of the hole or blend being made, beside it on the model; a hole and a bearing's bore can also be moved. */
function SizeChip({ modeling, scene }: { modeling: Modeling; scene: Scene }) {
  const { editor, onModel, units, previewProblem } = modeling;
  const draft = editor.draft;
  const at = onModel?.at ?? null;
  const chip = useHeld<HTMLDivElement>(scene, at, [22, -44]);
  const handle = useHeld<HTMLDivElement>(scene, onModel?.face ? at : null, [-13, -13]);
  const face = onModel?.face ?? null;
  const moveTo = (u: number, v: number) => editor.change({ u: lengthFieldText(u, units), v: lengthFieldText(v, units) });
  const onFace = (point: { x: number; y: number }) => {
    const hit = face && scene.current?.onPlane(point, face.center, face.normal);
    return hit ? toFaceUV(hit, face.normal) : null;
  };
  const drag = useDrag(
    point => {
      const grabbed = onFace(point);
      if (!grabbed) return null;
      const [u, v] = toFaceUV(at!, face!.normal);
      return [u - grabbed[0], v - grabbed[1]];
    },
    (point, offset) => {
      const to = onFace(point);
      if (to && offset) moveTo(Math.round(to[0] + offset[0]) + 0, Math.round(to[1] + offset[1]) + 0);
    },
    key => {
      if (!isPlacedDraft(draft)) return;
      const [u, v] = [draft.u, draft.v].map(value => typedLength(value, units));
      moveTo(u + (key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0), v + (key === 'ArrowUp' ? 1 : key === 'ArrowDown' ? -1 : 0));
    },
  );
  if (!draft || (!isPlacedDraft(draft) && draft.kind !== 'fillet' && draft.kind !== 'chamfer') || !at) return null;
  const moved = draft.kind === 'bearing-seat' ? 'bearing seat' : 'hole';
  const mover = face && <div ref={handle} className="canvas-handle is-move" data-workspace-overlay="true" role="button" tabIndex={0}
    aria-label={`Move ${moved}`} title={`Drag to move the ${moved}, or use the arrow keys`} {...drag} />;
  // A bearing's bore is the bearing's size, so there is none to type.
  if (draft.kind === 'bearing-seat') return <>
    {mover}
    {previewProblem && <HeldProblem scene={scene} at={at} problem={previewProblem} />}
  </>;
  const key = draft.kind === 'hole' ? 'diameter' : 'size';
  const value = draft.kind === 'hole' ? draft.diameter : draft.size;
  return <>
    {mover}
    <div ref={chip} className="canvas-box is-chip" data-workspace-overlay="true">
      <label><span aria-hidden="true">{draft.kind === 'hole' ? '⌀' : draft.kind === 'fillet' ? 'R' : 'C'}</span>
        <input form="feature-form" aria-label={`Size on the model (${units})`} inputMode="decimal" value={value} size={5} onChange={event => editor.change({ [key]: event.target.value })} />
        <span aria-hidden="true">{units}</span>
      </label>
      {previewProblem && <p className="panel-problem" role="status">{previewProblem}</p>}
    </div>
  </>;
}

/** The hole's distance from the edge it is dimensioned from, already holding what was
 * measured, so Enter keeps it where it is. */
function EdgeDistanceBox({ modeling, scene }: { modeling: Modeling; scene: Scene }) {
  const { units, holeEdge, editor } = modeling;
  const measured = holeEdge!.distanceMm;
  const [value, setValue] = useState(() => lengthFieldText(measured, units));
  const held = useHeld<HTMLFormElement>(scene, holeEdge!.at, [-70, -20]);
  const send = (event: FormEvent) => {
    event.preventDefault();
    modeling.placeHole(typedLength(value, units, measured));
  };
  return <form ref={held} className="canvas-box" data-workspace-overlay="true" aria-label="Distance from edge" onSubmit={send}>
    <label>Distance from edge ({units})
      <input name="length" autoFocus inputMode="decimal" value={value} onFocus={event => event.target.select()} onChange={event => setValue(event.target.value)} />
    </label>
    <button type="submit" className="is-primary" aria-label="Apply distance" title="Apply distance (Enter)">✓</button>
    <button type="button" className="panel-close" aria-label="Stop dimensioning" title="Close (Esc)" onClick={() => editor.measureFrom(null)}>×</button>
  </form>;
}

export function CanvasEditors({ modeling, scene, onDone }: { modeling: Modeling; scene: Scene; onDone: () => void }) {
  const { sketching, tool, panel, editing, entry, canType, editor } = modeling;
  return <>
    {sketching && tool === 'dimension' && <p className="tool-chip" data-workspace-overlay="true" role="status">Dimension: Esc to stop</p>}
    {sketching && editing && <DimensionBox key={editing.target.id} modeling={modeling} scene={scene} target={editing.target} at={editing.at} onDone={onDone} />}
    {sketching && entry !== null && canType && <EntryBox modeling={modeling} scene={scene} first={entry} onDone={onDone} />}
    {!sketching && (panel === 'depth' || panel === 'extrude') && <DepthBox modeling={modeling} scene={scene} onDone={onDone} />}
    {!sketching && editor.draft && <SizeChip modeling={modeling} scene={scene} />}
    {!sketching && modeling.holeEdge && <EdgeDistanceBox key={`${modeling.holeEdge.key}:${modeling.holeEdge.distanceMm}`} modeling={modeling} scene={scene} />}
  </>;
}
