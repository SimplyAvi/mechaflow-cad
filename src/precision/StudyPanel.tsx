import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { faceKey } from '../kernel/references';
import { useUnits } from '../units/UnitsContext';
import type { KernelFace } from '../kernel/types';
import { isStandardPart, type CadDocument, type PartDocument, type StudyFixture, type StudyLoad, type StudyTarget } from './documents';
import { isLaminate } from '../fabrication/label';
import { densityOf, partWeight } from './massProperties';
import { WeightValue } from './WeightFigure';
import type { Vec3 } from './model';
import {
  acrossLayers, analysisRefusal, checkStudy, directionName, directions, loadKinds, loadVector, mateLabel, matesOf,
  putFixture, putLoad, removeRecord, removeStudy, STANDARD_GRAVITY, studyFor, studyMaterial, studyProvenanceLabels, subjectOf,
  targetKey, targetOf, vectorSize, vectorText,
} from './studies';
import { PrintStrength } from './PrintStrength';
import { processes } from './processRules';
import { pendingFor, proposeStudy } from './studyAutomation';
import type { Labelled } from './topologyLabels';
import { SolveSection, type ResultDisplay } from '../solver/SolveSection';
import { prepareStudy } from '../solver/spec';
import { solveKey, type Solver } from '../solver/useSolver';
import { resultVerdict } from '../solver/studyMarks';
import { requiredSafetyFactorProblem } from '../lib/requiredSafetyFactor';
import type { MeshDensity } from '../solver/api';
import { kernelPart } from '../kernel/types';
import { kernelKey } from './useKernel';
import { editDocument } from './documentFile';
import type { Documents } from './useDocuments';
import type { Modeling } from './useModeling';

/* One part's study: what holds it, what loads it, what is still missing, and,
 * once it is complete, solving it. */

/** Keeps a vector that lies along no axis, such as a computed moment. */
const AS_IS = 'As it is';

/** The faces and mate connectors a load or fixture can be bound to. */
function TargetSelect({ label, value, faces, mates, onChange }: {
  label: string; value: string; faces: Labelled<KernelFace>[]; mates: { id: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const units = useUnits();
  return <label>{label}
    <select value={value} onChange={event => onChange(event.target.value)}>
      <option value="">Choose…</option>
      {mates.length > 0 && <optgroup label="Mate connections">
        {mates.map(mate => <option key={mate.id} value={`mate:${mate.id}`}>{units.prose(mate.label)}</option>)}
      </optgroup>}
      {faces.length > 0 && <optgroup label="Faces">
        {faces.map(face => <option key={face.key} value={`face:${face.key}`}>{units.prose(face.label)}</option>)}
      </optgroup>}
    </select>
  </label>;
}

export function StudyPanel({ modeling, documents, instanceId, locked, solver, display, onDisplay, required, onRequired, onReview, onClose, onRecommend }: {
  /** Put fabrication recommendations in the studied part's queue. */
  onRecommend?: (part: PartDocument) => void;
  modeling: Modeling;
  documents: Documents;
  /** The component studied, or null for the open part. */
  instanceId: string | null;
  /** A sketch is in progress, so the document cannot change. */
  locked: boolean;
  solver: Solver;
  /** How the result of the study with this key is drawn on the part. */
  display: (key: string) => ResultDisplay;
  onDisplay: (key: string, display: ResultDisplay) => void;
  /** The safety factor the project asks of its parts, which the result is judged against. */
  required: number;
  /** Change it for the whole project; absent while the project has no purpose to keep it with. */
  onRequired?: (value: number) => Promise<boolean>;
  /** Show the review queue. */
  /** Open the queue at this suggestion. */
  onReview: (proposalId: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const units = useUnits();
  const panel = useRef<HTMLElement>(null);
  const [problem, setProblem] = useState('');
  const [fixtureTarget, setFixtureTarget] = useState('');
  const [kind, setKind] = useState<StudyLoad['kind']>('force');
  const [loadTarget, setLoadTarget] = useState('');
  const [magnitude, setMagnitude] = useState('');
  const [direction, setDirection] = useState(directions[0].name);
  const [density, setDensity] = useState<MeshDensity>('medium');
  /** What is typed in the required safety factor box; null while it shows the project's value. */
  const [requiredDraft, setRequiredDraft] = useState<string | null>(null);
  /** The load being changed; a new one otherwise. */
  const [editing, setEditing] = useState<StudyLoad | null>(null);
  /** What takes focus once the form has changed under it. */
  const focusNext = useRef<((panel: HTMLElement) => HTMLElement | null | undefined) | null>(null);
  useEffect(() => {
    const find = focusNext.current;
    focusNext.current = null;
    if (find && panel.current) find(panel.current)?.focus();
  });

  const document = documents.active?.file.document;
  const subject = document && subjectOf(document, instanceId);
  const study = document ? studyFor(document, instanceId) : undefined;
  const solveId = document && study ? solveKey(document.id, study.id) : null;
  const liveSolveState = solveId ? solver.states.get(solveId) : undefined;
  useEffect(() => {
    if (!document || !subject || !study || liveSolveState?.phase !== 'solved' || study.solvedResult?.fingerprint === liveSolveState.fingerprint) return;
    const solved = liveSolveState;
    documents.apply(editDocument(document, draft => {
      const saved = draft.studies?.find(item => item.id === study.id);
      if (saved) saved.solvedResult = {
        fingerprint: solved.fingerprint, documentRevision: document.revision,
        geometryRevision: kernelKey(kernelPart(subject.part)), result: solved.result, notes: solved.notes,
      };
    }), 'Save solver result', 'Solver result saved with the study.');
  }, [document, documents, liveSolveState, study, subject]);
  if (!document || !subject) return null;
  const title = `Study of ${subject.name}`;
  const refusal = analysisRefusal(subject.part);

  const heading = <div className="queue-heading">
    <h2>{title}</h2>
    <button type="button" className="panel-close" aria-label="Close study" onClick={onClose}>×</button>
  </div>;

  if (!study || refusal) return <section ref={panel} className="precision-queue study-panel" aria-label={title} tabIndex={-1}>
    {heading}
    <div className="queue-empty">
      <p>{refusal ?? 'No study yet. A study says what holds this part and what loads it, for the solver to work from.'}</p>
      {!refusal && <button type="button" disabled={locked} onClick={() => modeling.newStudy(instanceId)}>New study for {subject.name}</button>}
    </div>
  </section>;

  const built = modeling.facesOf(subject.part);
  const { faces, known } = built;
  const mates = matesOf(document, instanceId).map(mate => ({ id: mate.id, label: mateLabel(document, instanceId, mate.id)! }));
  const check = checkStudy(document, study, known);
  const suggestions = pendingFor(document, study.id);
  const weight = partWeight(subject.part, modeling.assembling.rebuilt, modeling.assembling.library);
  const printed = studyMaterial(document, instanceId);
  const process = subject.part.manufacturing?.process;
  const key = solveId!;
  const persistedSolveState = study.solvedResult && {
    phase: 'solved' as const, fingerprint: study.solvedResult.fingerprint,
    result: study.solvedResult.result, notes: study.solvedResult.notes,
  };
  const solveState = liveSolveState ?? persistedSolveState;
  const prepared = prepareStudy(document, study, built);
  const fingerprint = prepared && 'spec' in prepared ? prepared.spec.fingerprint : null;
  const currentResult = solveState?.phase === 'solved' && solveState.fingerprint === fingerprint ? solveState.result : null;
  const verdict = currentResult ? resultVerdict(currentResult, required, built, units) : null;
  const setRequired = (event: FormEvent) => {
    event.preventDefault();
    const value = Number((requiredDraft ?? '').trim());
    const refusal = requiredSafetyFactorProblem(value);
    if (refusal || !onRequired) { setProblem(refusal ?? ''); return; }
    setProblem('');
    void onRequired(value).then(done => { if (done) setRequiredDraft(null); });
  };
  const startSolve = () => {
    if (!prepared || !('spec' in prepared)) return;
    onDisplay(key, { ...display(key), shown: true, deformed: false });
    // A face marked while the study was defined would cover the result's colors.
    modeling.select(null);
    void solver.solve(key, prepared.spec, density);
    // The button gives way to the progress; its Cancel takes the focus.
    focusNext.current = panel => panel.querySelector<HTMLElement>('.solve-progress button');
  };

  const targetName = (target: StudyTarget) => target.kind === 'mate'
    ? mateLabel(document, instanceId, target.mateId) ?? 'A mate that is gone'
    : faces.find(face => face.key === faceKey(target.face))?.label ?? ('building' in known ? 'A face (still building)' : 'A face that is gone');
  const targetFrom = (value: string): StudyTarget | null => {
    if (value.startsWith('mate:')) return { kind: 'mate', mateId: value.slice(5) };
    const face = faces.find(item => `face:${item.key}` === value);
    return face ? { kind: 'face', face: face.item.ref } : null;
  };
  /** Mark a chosen face on the model. */
  const show = (value: string) => {
    if (!value.startsWith('face:')) return;
    const solid = instanceId ?? modeling.part?.body?.id;
    if (solid) modeling.select({ kind: 'solid', id: solid, element: value.slice(5) });
  };

  /** One undoable step; a refused one says why and changes nothing. */
  const apply = (step: () => CadDocument, label: string, message: string): boolean => {
    try {
      documents.apply(step(), label, message);
      setProblem('');
      return true;
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  };

  const resetLoad = () => { setEditing(null); setKind('force'); setLoadTarget(''); setMagnitude(''); setDirection(directions[0].name); };
  /** Leave the edit, saved or not, and return to the load that was being changed. */
  const endEdit = () => {
    const id = editing?.id;
    if (id) focusNext.current = panel => [...panel.querySelectorAll<HTMLElement>('[data-edit]')].find(button => button.dataset.edit === id);
    resetLoad();
  };
  const edit = (load: StudyLoad) => {
    focusNext.current = panel => panel.querySelector<HTMLElement>('input[name="load-size"]');
    const vector = loadVector(load), target = targetOf(load);
    setEditing(load);
    setKind(load.kind);
    setLoadTarget(target ? targetKey(target) : '');
    setMagnitude(vector ? units.value(loadKinds[load.kind].quantity, vectorSize(vector)) : '');
    setDirection(!vector || !vectorSize(vector) ? directions[0].name : directionName(vector) ?? AS_IS);
    setProblem('');
  };

  const addFixture = (event: FormEvent) => {
    event.preventDefault();
    const target = targetFrom(fixtureTarget);
    if (!target) { setProblem('Choose what holds the part.'); return; }
    if (study.fixtures.some(fixture => targetKey(fixture.target) === targetKey(target))) { setProblem('That is already a fixture.'); return; }
    const fixture: StudyFixture = { id: crypto.randomUUID(), name: `Fixed at ${targetName(target)}`, target, provenance: 'user-stated', reason: 'Set by you.' };
    if (apply(() => putFixture(document, study.id, fixture), 'Add fixture', 'Fixture added.')) setFixtureTarget('');
  };

  const addLoad = (event: FormEvent) => {
    event.preventDefault();
    const quantity = loadKinds[kind].quantity;
    const previous = editing && loadVector(editing);
    // "5 lbf" works in a metric project and "2 N" in a US one; a size left as it was stays the number it was.
    const typed = units.read(quantity, magnitude, previous ? vectorSize(previous) : kind === 'gravity' ? STANDARD_GRAVITY : undefined);
    if (!typed.ok) { setProblem(typed.reason); return; }
    const amount = typed.value;
    if (amount <= 0 || amount > 100000) { setProblem(`Enter a size greater than zero, up to ${units.text(quantity, 100000)}.`); return; }
    const unit = directions.find(item => item.name === direction)?.unit
      ?? (previous && previous.map(value => value / vectorSize(previous)) as unknown as Vec3);
    if (!unit) return;
    const vector = unit.map(value => Number((value * amount).toPrecision(6)) + 0) as unknown as Vec3;
    const base = { id: editing?.id ?? crypto.randomUUID(), provenance: 'user-stated' as const, reason: 'Set by you.' };
    let load: StudyLoad;
    if (kind === 'gravity') load = { ...base, kind, name: editing?.name ?? 'Gravity', accelerationMS2: vector };
    else {
      const target = targetFrom(loadTarget);
      if (!target) { setProblem('Choose where the load acts.'); return; }
      const name = editing?.name ?? `${loadKinds[kind].label} on ${targetName(target)}`;
      load = kind === 'force' ? { ...base, kind, name, target, forceN: vector } : { ...base, kind, name, target, momentNm: vector };
    }
    if (apply(() => putLoad(document, study.id, load), editing ? 'Edit load' : 'Add load', editing ? 'Load updated.' : 'Load added.')) endEdit();
  };

  const remove = (record: StudyLoad | StudyFixture) => {
    if (apply(() => removeRecord(document, study.id, record.id), `Remove ${record.name}`, `${record.name} removed.`)) {
      if (editing?.id === record.id) resetLoad();
      // The row and its button are gone.
      panel.current?.focus({ preventScroll: true });
    }
  };

  const propose = () => {
    let first = '';
    if (apply(() => {
      const next = proposeStudy({ document, studyId: study.id, faces, rebuilt: modeling.assembling.rebuilt, library: modeling.assembling.library });
      first = pendingFor(next, study.id)[0].id;
      return next;
    }, 'Propose loads and fixtures', 'Suggestions are waiting for your review. Nothing is in the study until you accept.')) onReview(first);
  };

  const records = (items: (StudyLoad | StudyFixture)[], empty: string) => items.length
    ? <ul className="study-records">{items.map(record => {
      const target = targetOf(record);
      return <li key={record.id} className={check.broken.has(record.id) ? 'is-broken' : undefined}>
        <div className="study-record-head">
          <h4>{units.prose(record.name)}</h4>
          <span className={`study-source is-${record.provenance}`}>{studyProvenanceLabels[record.provenance]}</span>
        </div>
        <p className="study-binding">{'kind' in record && <><strong>{vectorText(record, units)}</strong> · </>}{target ? units.prose(targetName(target)) : 'Whole part'}</p>
        <p className="study-reason">{units.prose(record.reason)}</p>
        {'kind' in record && printed && acrossLayers(record, printed) && <p className="study-across">Runs mostly across the printed layers. If it pulls, it pulls them apart, the weakest way.</p>}
        <div className="study-record-actions">
          {'kind' in record && <button type="button" data-edit={record.id} disabled={locked} aria-label={`Edit ${record.name}`} onClick={() => edit(record)}>Edit</button>}
          <button type="button" disabled={locked} aria-label={`Remove ${record.name}`} onClick={() => remove(record)}>Remove</button>
        </div>
      </li>;
    })}</ul>
    : <p className="study-empty">{empty}</p>;

  return <section ref={panel} className="precision-queue study-panel" aria-label={title} tabIndex={-1}>
    {heading}
    <div className="study-body">
      <div className={`study-state is-${check.state}`} role="status">
        {check.state === 'defined' ? <p>{solveState?.phase === 'running' ? <strong>Solving…</strong>
          : solveState?.phase === 'solved' && solveState.fingerprint === fingerprint ? <><strong>Solved.</strong> CalculiX computed the results below from this study.</>
            : <><strong>Defined, not solved.</strong> {solveState?.phase === 'solved' ? 'The study or part changed after the last solve.'
              : solveState?.phase === 'failed' && solveState.fingerprint === fingerprint ? 'The last solve failed, so there are no results.'
                : solveState?.phase === 'cancelled' ? 'The last solve was cancelled.' : 'No solver has run, so there are no results.'}</>}</p>
          : check.state === 'checking' ? <p><strong>Checking faces…</strong></p>
            : <>
              <p><strong>Unresolved.</strong> Still needed:</p>
              <ul>{check.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
            </>}
      </div>
      {/* What the result is of and whether it holds stays in view while the panel scrolls. */}
      <div className="study-glance">
        <dl className="study-facts">
          <div className="is-material"><dt>Material</dt><dd>{subject.part.material?.name ?? 'Not set'}</dd></div>
          <div><dt>Weight</dt><dd>{weight ? <WeightValue weight={weight} units={units} /> : densityOf(subject.part) === null ? 'Unknown' : 'Not built yet'}</dd></div>
          {process && <div><dt>Process</dt><dd>{processes[process].shortName}</dd></div>}
        </dl>
        {verdict && <p className={`study-verdict${verdict.holds === null ? '' : verdict.holds ? ' is-holds' : ' is-fails'}`}>
          {verdict.text}{verdict.caution && <span> {verdict.caution}.</span>}
        </p>}
      </div>
      {printed && <><h3>Printed material</h3><PrintStrength material={printed} /></>}

      {/* What a result is judged against: asked only once there is a result to judge. */}
      {solveState?.phase === 'solved' && <form className="study-required" onSubmit={setRequired} aria-label="Required safety factor">
        <label>Required safety factor, whole project
          <input name="required-safety-factor" inputMode="decimal" disabled={!onRequired} value={requiredDraft ?? String(required)}
            onChange={event => { setRequiredDraft(event.target.value); setProblem(''); }} />
        </label>
        <button type="submit" disabled={!onRequired || requiredDraft === null || locked}>Set</button>
        <p>{onRequired ? 'The result is judged against this. Screws and motors keep their own until they use it.' : 'This project’s settings cannot be changed here.'}</p>
      </form>}

      <SolveSection solver={solver} prepared={prepared} state={solveState} density={density} onDensity={setDensity} locked={locked}
        onSolve={startSolve} onCancel={() => { solver.cancel(key); focusNext.current = panel => panel.querySelector<HTMLElement>('.solve-start button'); }}
        display={display(key)} onDisplay={next => onDisplay(key, next)} />

      {/* The analysis is done, so how to make the part can be asked. */}
      {solveState?.phase === 'solved' && solveState.fingerprint === fingerprint && !subject.part.manufacturing
        && subject.part.source.kind === 'custom' && !isStandardPart(subject.part) && !isLaminate(subject.part.material?.materialId)
        && <section className="study-next" aria-labelledby={`${id}-make`}>
          <h3 id={`${id}-make`}>How should it be made?</h3>
          <p>The process is not decided. Now that {subject.name} is analyzed, a recommendation can be made, with its reasons.</p>
          <button type="button" disabled={locked || !onRecommend || documents.busy} onClick={() => onRecommend?.(subject.part)}>Recommend fabrication</button>
        </section>}

      {/* Once a study can be solved, proposing more is the lesser action. */}
      <div className={`study-suggest${check.state === 'defined' ? ' is-secondary' : ''}`}>
        <button type="button" disabled={locked || 'building' in known} onClick={propose}>Propose loads and fixtures</button>
        {suggestions.length > 0 && <p>{suggestions.length} {suggestions.length === 1 ? 'suggestion waits' : 'suggestions wait'} for review. <button type="button" onClick={() => onReview(suggestions[0].id)}>Review</button></p>}
      </div>

      <h3>Fixtures</h3>
      {records(study.fixtures, 'Nothing holds this part yet.')}
      <form className="study-form" onSubmit={addFixture} aria-label="Add a fixture">
        <TargetSelect label={mates.length ? 'Fixture face or mate' : 'Fixture face'} value={fixtureTarget} faces={faces} mates={mates}
          onChange={value => { setFixtureTarget(value); setProblem(''); show(value); }} />
        <button type="submit" disabled={locked}>Add fixture</button>
      </form>

      <h3>Loads</h3>
      {records(study.loads, 'Nothing loads this part yet.')}
      <form className="study-form" onSubmit={addLoad} aria-label={editing ? `Edit ${editing.name}` : 'Add a load'}>
        {editing ? <p className="study-editing">Changing {editing.name}</p>
          : <label>Load type
            <select value={kind} onChange={event => {
              const next = event.target.value as StudyLoad['kind'];
              setKind(next);
              setMagnitude(next === 'gravity' ? units.value('acceleration', STANDARD_GRAVITY) : '');
              setDirection(directions[0].name);
              setProblem('');
            }}>
              {Object.entries(loadKinds).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>}
        {kind !== 'gravity' && <TargetSelect label={mates.length ? 'Load face or mate' : 'Load face'} value={loadTarget} faces={faces} mates={mates}
          onChange={value => { setLoadTarget(value); setProblem(''); show(value); }} />}
        <div className="study-pair">
          <label htmlFor={`${id}-size`}>{units.label('Size', loadKinds[kind].quantity)}
            <input id={`${id}-size`} name="load-size" inputMode="decimal" value={magnitude} onChange={event => { setMagnitude(event.target.value); setProblem(''); }} />
          </label>
          <label>{kind === 'moment' ? 'About axis' : 'Direction'}
            <select value={direction} onChange={event => setDirection(event.target.value)}>
              {direction === AS_IS && <option>{AS_IS}</option>}
              {directions.map(item => <option key={item.name}>{item.name}</option>)}
            </select>
          </label>
        </div>
        <div className="study-form-actions">
          <button type="submit" disabled={locked}>{editing ? 'Update load' : 'Add load'}</button>
          {editing && <button type="button" onClick={endEdit}>Cancel</button>}
        </div>
      </form>
      {problem && <p className="study-problem" role="alert">{problem}</p>}

      <button type="button" className="study-delete" disabled={locked} onClick={() => {
        if (apply(() => removeStudy(document, study.id), 'Delete study', `Study of ${subject.name} deleted. Undo brings it back.`)) { solver.cancel(key); onClose(); }
      }}>Delete study</button>
    </div>
  </section>;
}
