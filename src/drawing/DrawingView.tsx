import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { kernelPart, type KernelEvaluation, type KernelPart } from '../kernel/types';
import { CommandButton } from '../precision/CommandButton';
import type { Command } from '../precision/commands';
import type { DrawingAxis, DrawingSetup, PartDocument, ProjectionConvention, SheetSize, ToleranceClass } from '../precision/documents';
import type { ExportKind } from '../precision/exports';
import { kernelKey } from '../precision/useKernel';
import type { AuthoringUnit } from '../types';
import { useUnits } from '../units/UnitsContext';
import { effectiveLengthUnit } from '../units/units';
import { AXES, stationLabel, type DimensionPlan, type DrawingFinding } from './dimensions';
import { acceptedNote, drawingOf, makeDrawing } from './drawing';
import { toDxf } from './dxf';
import type { DrawingGeometry } from './geometry';
import { scaleText } from './layout';
import { toPdf } from './pdf';
import { toSvg } from './svg';
import './drawing.css';
import type { WornGate } from '../measure/worn';
import { WornCheck } from '../measure/WornCheck';

const ZOOMS = [1, 1.5, 2, 3, 4];
const toleranceClasses: [ToleranceClass, string][] = [['f', 'fine'], ['m', 'medium'], ['c', 'coarse'], ['v', 'very coarse']];
const findingNames: Record<DrawingFinding['kind'], string> = { under: 'Under-dimensioned', over: 'Over-dimensioned', note: 'Note' };

const fileName = (name: string) => `${name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'part'}-drawing`;

function save(content: string, type: string, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  // Revoke after the browser has taken the URL for the download.
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

/** A field that writes when it is left or Enter is pressed, so one edit is one undo step. */
function Field({ label, value, onCommit, placeholder, hint, maxLength = 256, multiline }: {
  label: ReactNode; value: string; onCommit: (value: string) => void; placeholder?: string; hint?: string; maxLength?: number; multiline?: boolean;
}) {
  const id = useId();
  const shared = {
    id, defaultValue: value, placeholder, maxLength, 'aria-describedby': hint ? `${id}-hint` : undefined,
    onBlur: (event: { currentTarget: { value: string } }) => { const next = event.currentTarget.value.trim(); if (next !== value) onCommit(next); },
  };
  return <div className="drawing-field">
    <label htmlFor={id}>{label}</label>
    {multiline ? <textarea key={value} rows={3} {...shared} />
      : <input key={value} {...shared} onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />}
    {hint && <small id={`${id}-hint`}>{hint}</small>}
  </div>;
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  const id = useId();
  return <div className="drawing-field">
    <label htmlFor={id}>{label}</label>
    <select id={id} value={value} onChange={event => onChange(event.target.value as T)}>
      {options.map(([option, name]) => <option key={option} value={option}>{name}</option>)}
    </select>
  </div>;
}

function AddDimension({ plan, units, onAdd }: { plan: DimensionPlan; units: AuthoringUnit; onAdd: (axis: DrawingAxis, start: string, end: string) => void }) {
  const [axis, setAxis] = useState<DrawingAxis>('x');
  const [ends, setEnds] = useState<[string, string]>(['', '']);
  const stations = plan.stations[AXES.indexOf(axis)];
  const chosen = ends.map(key => stations.find(item => item.key === key));
  const ready = chosen[0] && chosen[1] && chosen[0] !== chosen[1];
  const options = (): [string, string][] => [['', 'Choose…'], ...stations.map((item): [string, string] => [item.key, stationLabel(plan, item, units)])];
  return <fieldset className="drawing-add">
    <legend>Add a dimension</legend>
    <Choice label="Along" value={axis} options={AXES.map(item => [item, item.toUpperCase()])} onChange={next => { setAxis(next); setEnds(['', '']); }} />
    <Choice label="From" value={ends[0]} options={options()} onChange={start => setEnds([start, ends[1]])} />
    <Choice label="To" value={ends[1]} options={options()} onChange={end => setEnds([ends[0], end])} />
    <button type="button" disabled={!ready} onClick={() => { onAdd(axis, ends[0], ends[1]); setEnds(['', '']); }}>Add dimension</button>
  </fieldset>;
}

export function DrawingView({ part, worn = null, draw, onChange, onExported, onClose, undo, redo, saveDocument, onExplain, singleKeys, notice, date }: {
  part: PartDocument;
  draw: (part: KernelPart) => Promise<KernelEvaluation>;
  onChange: (drawing: DrawingSetup, label: string) => void;
  /** For a worn part: no file is made until it is ticked. */
  worn?: WornGate | null;
  /** A file was downloaded, so the part can say when its copy of the drawing goes out of date. */
  onExported: (kind: ExportKind, file: string) => void;
  onClose: () => void;
  undo: Command;
  redo: Command;
  saveDocument: Command;
  onExplain: (reason: string) => void;
  singleKeys: boolean;
  /** What the last edit did, announced here while the workspace is covered. */
  notice: string;
  date: string;
}) {
  const view = useRef<HTMLDivElement>(null);
  // Dimensioned in the project's unit system: the part's own length unit, or the system's usual one.
  const lengthUnit = effectiveLengthUnit(useUnits().system, part.units);
  useEffect(() => { view.current?.focus({ preventScroll: true }); }, []);
  const [zoom, setZoom] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const key = kernelKey(kernelPart(part));
  const wanted = `${attempt}:${key}`;
  const [built, setBuilt] = useState<{ wanted: string } & ({ geometry: DrawingGeometry } | { problem: string }) | null>(null);
  useEffect(() => {
    let live = true;
    draw(kernelPart(part)).then(result => {
      if (!live) return;
      if (result.drawing) setBuilt({ wanted, geometry: result.drawing });
      else setBuilt({ wanted, problem: result.failure ? `${part.name} does not rebuild: ${result.failure.message}` : `${part.name} has no solid to draw.` });
    }, (cause: unknown) => {
      if (live) setBuilt({ wanted, problem: `The geometry kernel is not running: ${cause instanceof Error ? cause.message : String(cause)}` });
    });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the features; settings do not change the solid.
  }, [wanted]);

  const current = built?.wanted === wanted ? built : null;
  const geometry = current && 'geometry' in current ? current.geometry : null;
  const isWorn = worn !== null;
  const made = useMemo(() => {
    if (!geometry) return null;
    try {
      const drawing = makeDrawing(part, geometry, date, lengthUnit, isWorn);
      return { ...drawing, svg: toSvg(drawing.sheet, part.name, { standalone: false }) };
    } catch (cause) {
      return { problem: `This part cannot be drawn: ${cause instanceof Error ? cause.message : String(cause)}` };
    }
  }, [part, geometry, date, lengthUnit, isWorn]);
  const drawing = made && 'sheet' in made ? made : null;
  const problem = current && 'problem' in current ? current.problem : made && 'problem' in made ? made.problem : null;

  const setup = drawingOf(part);
  // A blank finish or heat treatment takes what was accepted for the part, so say so on the field.
  const accepted = (aspect: 'finish' | 'heat-treatment', typed: string, example: string) => {
    const name = acceptedNote(part, aspect);
    return { placeholder: name ?? example, hint: name && (typed ? `Replaces the accepted choice: ${name}.` : 'Blank uses the accepted choice shown.') };
  };
  const change = (next: Partial<DrawingSetup>, label: string) => onChange({ ...setup, ...next }, label);
  const tolerances = new Map(setup.tolerances.map(item => [item.dimension, item.text]));
  const setTolerance = (id: string, text: string) => change({
    tolerances: [...setup.tolerances.filter(item => item.dimension !== id), ...text ? [{ dimension: id, text }] : []],
  }, 'Set tolerance');
  const setShown = (id: string, shown: boolean) => change({
    hidden: shown ? setup.hidden.filter(item => item !== id) : [...setup.hidden.filter(item => item !== id), id],
  }, shown ? 'Show dimension' : 'Leave dimension off');
  const plan = drawing?.plan;
  const exists = (entry: DrawingSetup['added'][number]) => {
    const list = plan!.stations[AXES.indexOf(entry.axis)];
    return [entry.start, entry.end].every(end => list.some(item => item.key === end));
  };
  const rows = plan ? [
    ...plan.dimensions.map(item => ({
      id: item.id, shown: item.shown, added: item.added,
      name: `${AXES[item.axis].toUpperCase()} ${item.label}`,
      detail: item.added ? `from ${stationLabel(plan, item.from, lengthUnit)} to ${stationLabel(plan, item.to, lengthUnit)}` : item.to.what,
      entry: { axis: AXES[item.axis], start: item.from.key, end: item.to.key },
    })),
    ...plan.callouts.map(item => ({ id: item.id, shown: item.shown, added: false, name: item.label, detail: 'size', entry: null })),
  ] : [];
  const name = fileName(part.name);
  const command = (item: Command) => <CommandButton command={item} onExplain={onExplain} singleKeys={singleKeys} />;
  const download = (kind: ExportKind, content: string, type: string) => {
    save(content, type, `${name}.${kind}`);
    onExported(kind, `${name}.${kind}`);
  };
  const wornReason = useId();
  const blockedBy = worn && !worn.checked ? wornReason : undefined;
  const exportButton = (label: string, run: () => void) => <button type="button" disabled={!drawing || Boolean(blockedBy)} aria-describedby={blockedBy} onClick={run}>{label}</button>;

  return <div className={`drawing-view${worn ? ' is-worn' : ''}`} ref={view} tabIndex={-1} role="region" aria-labelledby="drawing-title">
    {worn && <WornCheck gate={worn} reasonId={wornReason} />}
    <header className="drawing-bar">
      <h2 id="drawing-title">2D drawing <span>{part.name}</span></h2>
      <div className="drawing-group" role="group" aria-label="Document">{command(undo)}{command(redo)}{command(saveDocument)}</div>
      <div className="drawing-group" role="group" aria-label="Export">
        {exportButton('Download PDF', () => download('pdf', toPdf(drawing!.sheet, part.name), 'application/pdf'))}
        {exportButton('Download DXF', () => download('dxf', toDxf(drawing!.sheet), 'application/dxf'))}
        {exportButton('Download SVG', () => download('svg', toSvg(drawing!.sheet, part.name), 'image/svg+xml'))}
      </div>
      <span className="drawing-notice" role="status">{notice}</span>
      <button type="button" className="drawing-close" onClick={onClose}>Close drawing</button>
    </header>

    <div className="drawing-body">
      <section className="drawing-stage-wrap" aria-label="Sheet">
        <div className="drawing-stage">
          {drawing ? <div className="drawing-sheet" role="img" aria-label={`2D drawing of ${part.name}`}
            style={{ '--aspect': drawing.sheet.width / drawing.sheet.height, '--zoom': ZOOMS[zoom] } as CSSProperties}
            dangerouslySetInnerHTML={{ __html: drawing.svg }} />
            : problem ? <div className="drawing-state" role="alert"><p>{problem}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button></div>
              : <p className="drawing-state" role="status">Projecting the views…</p>}
        </div>
        {drawing && <div className="drawing-zoom" role="group" aria-label="Zoom">
          <span>{drawing.sheet.size} · {scaleText(drawing.sheet.scale)}</span>
          <button type="button" aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>−</button>
          <button type="button" disabled={zoom === 0} onClick={() => setZoom(0)}>Fit</button>
          <button type="button" aria-label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}>+</button>
        </div>}
      </section>

      <aside className="drawing-side" aria-label="Drawing settings">
        <section aria-labelledby="drawing-checks">
          <h3 id="drawing-checks">Checks</h3>
          {!plan ? <p className="drawing-quiet">Checked once the views are projected.</p> : <>
            {plan.findings.every(item => item.kind === 'note') && <p className="drawing-quiet">Every position and size is given once.</p>}
            {plan.findings.length > 0 && <ul className="drawing-findings">{plan.findings.map(item => <li key={item.text} data-kind={item.kind}><strong>{findingNames[item.kind]}</strong> {item.text}</li>)}</ul>}
          </>}
          {plan && !setup.added.every(exists) && <button type="button" onClick={() => change({ added: setup.added.filter(exists) }, 'Remove outdated dimensions')}>Remove outdated dimensions</button>}
        </section>

        <section aria-labelledby="drawing-sheet-settings">
          <h3 id="drawing-sheet-settings">Sheet</h3>
          <Choice<ProjectionConvention> label="Projection" value={setup.projection} options={[['first-angle', 'First angle (ISO)'], ['third-angle', 'Third angle']]}
            onChange={projection => change({ projection }, 'Change projection')} />
          <Choice<'auto' | SheetSize> label="Sheet size" value={setup.sheet} options={[['auto', 'Automatic'], ['A4', 'A4 landscape'], ['A3', 'A3 landscape']]}
            onChange={sheet => change({ sheet }, 'Change sheet size')} />
          <Choice<ToleranceClass | ''> label="General tolerances" value={setup.generalTolerance ?? ''}
            options={[...toleranceClasses.map(([item, word]): [ToleranceClass, string] => [item, `ISO 2768-${item} (${word})`]), ['', 'None stated']]}
            onChange={value => change({ generalTolerance: value || null }, 'Change general tolerances')} />
        </section>

        <section aria-labelledby="drawing-notes">
          <h3 id="drawing-notes">Title block and notes</h3>
          <Field label="Surface texture" value={setup.surfaceFinish} placeholder="Ra 3.2 µm" onCommit={surfaceFinish => change({ surfaceFinish }, 'Set surface texture')} />
          <Field label="Finish" value={setup.finish} {...accepted('finish', setup.finish, 'Clear anodize')} onCommit={finish => change({ finish }, 'Set finish')} />
          <Field label="Heat treatment" value={setup.heatTreatment} {...accepted('heat-treatment', setup.heatTreatment, 'None')} onCommit={heatTreatment => change({ heatTreatment }, 'Set heat treatment')} />
          <Field label="Notes, one per line" multiline maxLength={2000} value={setup.notes} onCommit={notes => change({ notes }, 'Edit drawing notes')} />
        </section>

        <section aria-labelledby="drawing-dimensions">
          <h3 id="drawing-dimensions">Dimensions</h3>
          {!plan ? <p className="drawing-quiet">Listed once the views are projected.</p> : <>
            <p className="drawing-quiet">Placed from the datums. Clear a box to leave one off; add a tolerance or fit after any of them.</p>
            <ul className="drawing-dimensions">{rows.map(row => <li key={row.id}>
              {row.added ? <span className="drawing-row"><span><b>{row.name}</b> {row.detail}</span>
                <button type="button" aria-label={`Remove added dimension ${row.name}`}
                  onClick={() => change({ added: setup.added.filter(item => !(item.axis === row.entry!.axis && item.start === row.entry!.start && item.end === row.entry!.end)) }, 'Remove dimension')}>Remove</button></span>
                : <label className="drawing-row"><input type="checkbox" checked={row.shown} onChange={event => setShown(row.id, event.target.checked)} /><span><b>{row.name}</b> {row.detail}</span></label>}
              <Field label={<span className="sr-only">Tolerance for {row.name}</span>} value={tolerances.get(row.id) ?? ''} placeholder="±0.1" maxLength={64} onCommit={text => setTolerance(row.id, text)} />
            </li>)}</ul>
            <AddDimension plan={plan} units={lengthUnit} onAdd={(axis, start, end) => change({ added: [...setup.added, { axis, start, end }] }, 'Add dimension')} />
          </>}
        </section>
      </aside>
    </div>
  </div>;
}
