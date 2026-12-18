import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import { StateTag } from '../checks/ChecksPanel';
import { stateLabels, tagLabel, type ChecksReport, type ShowTarget } from '../checks/types';
import { kernelPart, type KernelSolid } from '../kernel/types';
import { BasisList } from '../fabrication/BasisList';
import type { AuthoringUnit } from '../types';
import { lengthFieldText, typedLength } from '../units/typedLength';
import { useUnits } from '../units/UnitsContext';
import { isLibraryPart } from '../library/part';
import { editDocument } from './documentFile';
import { identity, isStandardPart, type CadDocument, type Decision, type DecisionEvidence, type DecisionOption, type PartDocument } from './documents';
import { evidenceKindLabels, figureSource, linkableCheck, readEvidence, standingLabels, type EvidenceRow } from './evidence';
import { FigureWorking } from './FigureWorking';
import { LEARNING_NOT_ANALYZED, useLearning } from './learning';
import {
  basisLabels, chosenOption, decisionsOf, inputsKey, linkable, materialChoices, metricText, optionMetrics, outdated,
  processLabels, projectDocuments, recordDecision, removeDecision, sweepParameters, withParameter,
} from './decisions';
import { volumeMm3 } from './model';
import { surfaceAreaMm2 } from './massProperties';
import { solidFeature } from './partSolid';
import { studyFor, subjectOf } from './studies';
import type { Documents } from './useDocuments';
import { lengthText, type Modeling } from './useModeling';

/* One subject's decision records: what was considered, what was chosen and why not
 * the rest. Every figure here is an estimate. A solver result belongs to a part's
 * study, and the report shows it there. */

/** Fabrication decisions are made through recommendations, not this form. */
type Mode = Exclude<Decision['kind'], 'fabrication'>;
/** A built candidate: the part, or the part with one dimension changed. */
interface Built { solid: KernelSolid | null; volumeMm3: number | null; areaMm2?: number | null; failure?: string }
interface Variant extends Built { valueMm: number }

const modeLabels: Record<Mode, string> = { 'material-process': 'Compare materials', parameter: 'Sweep a dimension', other: 'Record another choice' };
const MAX_VALUES = 8;

const first = (selector: string) => (panel: HTMLElement) => panel.querySelector<HTMLElement>(selector);
const byData = (name: string, value: string) => (panel: HTMLElement) =>
  [...panel.querySelectorAll<HTMLElement>(`[data-${name}]`)].find(element => element.dataset[name] === value);

export function DecisionPanel({ modeling, documents, checks, instanceId, locked, onShow, onClose }: {
  modeling: Modeling;
  documents: Documents;
  /** What the Checks panel says of the open design: the analysis a decision can rest on. */
  checks: ChecksReport | null;
  /** Take the user to the check or study a piece of evidence is. */
  onShow: (target: ShowTarget) => void;
  /** The component decided about; null for the open part, or for the design itself. */
  instanceId: string | null;
  /** A sketch is in progress, so the document cannot change. */
  locked: boolean;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [editing, setEditing] = useState<Decision | null>(null);
  const [question, setQuestion] = useState('');
  const [considered, setConsidered] = useState<string[]>([]);
  const [parameterKey, setParameterKey] = useState('');
  const units = useUnits();
  const [learning] = useLearning();
  const [values, setValues] = useState('');
  const [variants, setVariants] = useState<{ key: string; inputs: string; list: Variant[] } | null>(null);
  const [current, setCurrent] = useState<(Built & { inputs: string }) | null>(null);
  const [others, setOthers] = useState<{ id: string; label: string }[]>([]);
  const [chosenId, setChosenId] = useState('');
  const [reason, setReason] = useState('');
  const [rejected, setRejected] = useState<Record<string, string>>({});
  const [requirements, setRequirements] = useState<string[]>([]);
  const [references, setReferences] = useState<string[]>([]);
  const [applyChoice, setApplyChoice] = useState(true);
  /** The Checks entries the decision rests on, and the hand calculations and rules of thumb written for it. */
  const [linked, setLinked] = useState<string[]>([]);
  const [notes, setNotes] = useState<DecisionEvidence[]>([]);
  const [note, setNote] = useState<{ kind: 'hand-calculation' | 'rule-of-thumb'; title: string; steps: string }>({ kind: 'hand-calculation', title: '', steps: '' });
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  /** What takes focus once the panel has changed under it. */
  const focusNext = useRef<((panel: HTMLElement) => HTMLElement | null | undefined) | null>(null);
  useEffect(() => {
    const target = panel.current && focusNext.current?.(panel.current);
    if (target) {
      focusNext.current = null;
      target.focus();
    }
  });
  useEffect(() => { panel.current?.focus({ preventScroll: true }); }, []);

  const document = documents.active?.file.document;
  const subject = document && subjectOf(document, instanceId);
  // With no component chosen in an assembly, the decision is about the design itself.
  const design = document?.kind === 'assembly' && instanceId === null;
  const part: PartDocument | null = subject?.part ?? null;
  const name = subject?.name ?? document?.name ?? '';
  const inputs = document && part ? inputsKey(document, instanceId, part) : null;
  const parameters = part && !isLibraryPart(part) ? sweepParameters(part) : [];
  const parameter = parameters.find(item => `${item.featureId}|${item.field}` === parameterKey);

  const build = async (candidate: PartDocument): Promise<Built> => {
    if (candidate.features.some(feature => feature.kind === 'extrude')) {
      const { solid, failure } = await modeling.evaluate(kernelPart(candidate));
      return solid && !failure ? { solid, volumeMm3: solid.volumeMm3, areaMm2: solid.areaMm2 } : { solid: null, volumeMm3: null, failure: failure?.message ?? 'It does not build.' };
    }
    const feature = solidFeature(candidate);
    return { solid: null, volumeMm3: feature ? volumeMm3(feature) : null, areaMm2: feature ? surfaceAreaMm2(feature) : null };
  };
  const buildCurrent = useEffectEvent(() => build(part!));
  useEffect(() => {
    if (mode !== 'material-process' || !inputs) return;
    let live = true;
    buildCurrent().then(
      built => { if (live) setCurrent({ ...built, inputs }); },
      (cause: unknown) => { if (live) setCurrent({ solid: null, volumeMm3: null, inputs, failure: cause instanceof Error ? cause.message : String(cause) }); },
    );
    return () => { live = false; };
  }, [mode, inputs]);

  if (!document) return null;
  const title = `Decisions for ${name}`;
  const records = decisionsOf(document).filter(decision => decision.instanceId === instanceId);
  const links = linkable(projectDocuments(documents.savedDocuments.map(item => item.file.document), documents.tabs.map(tab => tab.file.document)));
  const requirementKey = (item: { documentId: string; requirementId: string }) => JSON.stringify([item.documentId, item.requirementId]);
  /** The checks of this design a decision can rest on: those of its component first, then the rest; and any it already links that are gone. */
  const here = checks && checks.documentId === document.id ? checks.checks.filter(linkableCheck) : [];
  const checkOffers: { id: string; title: string; state: ChecksReport['checks'][number]['state'] | null; caution?: string }[] = [
    ...[...here].sort((a, b) => Number(Boolean(instanceId) && b.components.includes(instanceId!)) - Number(Boolean(instanceId) && a.components.includes(instanceId!)))
      .map(entry => ({ id: entry.id, title: entry.title, state: entry.state, caution: entry.caution })),
    ...(editing?.evidence ?? []).filter(item => item.check && !here.some(entry => entry.id === item.check)).map(item => ({ id: item.check!, title: item.title, state: null })),
  ];

  const reset = () => {
    setMode(null); setEditing(null); setQuestion(''); setConsidered([]); setParameterKey(''); setValues(''); setVariants(null);
    setOthers([]); setChosenId(''); setReason(''); setRejected({}); setRequirements([]); setReferences([]); setApplyChoice(true); setProblem('');
    setLinked([]); setNotes([]); setNote({ kind: 'hand-calculation', title: '', steps: '' });
  };
  const defaultQuestion = (next: Mode): string => next === 'material-process' ? `Which material and process for ${name}?`
    : next === 'parameter' ? `What size for ${name}?` : '';

  const start = (next: Mode) => {
    reset();
    setMode(next);
    setQuestion(defaultQuestion(next));
    if (next === 'parameter' && parameters.length) {
      setParameterKey(`${parameters[0].featureId}|${parameters[0].field}`);
      setValues(suggestedValues(parameters[0].valueMm, modeling.units));
    }
    if (next === 'other') setOthers([{ id: identity(), label: '' }, { id: identity(), label: '' }]);
    focusNext.current = first('.decision-form :is(select, input, textarea)');
  };

  const revise = (decision: Decision & { kind: Mode }) => {
    reset();
    setMode(decision.kind);
    setEditing(decision);
    setQuestion(decision.question);
    setChosenId(decision.chosenId);
    setReason(decision.reason);
    setRejected(Object.fromEntries(decision.options.flatMap(option => option.rejectedReason ? [[option.id, option.rejectedReason]] : [])));
    setRequirements(decision.requirements.map(requirementKey));
    setReferences(decision.references.map(reference => reference.entryId));
    setLinked((decision.evidence ?? []).flatMap(item => item.check ? [item.check] : []));
    setNotes((decision.evidence ?? []).filter(item => item.check === null));
    setApplyChoice(false);
    if (decision.kind === 'material-process') setConsidered(decision.options.map(option => option.id));
    if (decision.kind === 'parameter') {
      setParameterKey(`${decision.parameter!.featureId}|${decision.parameter!.field}`);
      setValues(decision.options.map(option => lengthFieldText(option.valueMm!, modeling.units)).join(', '));
    }
    if (decision.kind === 'other') setOthers(decision.options.map(({ id, label }) => ({ id, label })));
    focusNext.current = first('.decision-form :is(select, input, textarea)');
  };

  const metrics = (materialId: string | null, built: Built, process: string | null = null) =>
    optionMetrics({ document, subject: subject!, materialId, solid: built.solid, volumeMm3: built.volumeMm3, areaMm2: built.areaMm2, process });

  const compare = async (event: FormEvent) => {
    event.preventDefault();
    if (!part || !parameter) return;
    const wanted = [...new Set(values.split(/[,;\s]+/).filter(Boolean).map(item => typedLength(item, modeling.units)))];
    if (wanted.length < 2 || wanted.length > MAX_VALUES || wanted.some(value => !Number.isFinite(value) || value <= 0 || value > 100000)) {
      setProblem(`Enter 2 to ${MAX_VALUES} different sizes in ${modeling.units}, separated by commas.`);
      return;
    }
    setProblem('');
    setWorking(true);
    try {
      const list: Variant[] = [];
      for (const valueMm of wanted) list.push({ valueMm, ...await build(withParameter(part, parameter.featureId, parameter.field, valueMm)) });
      setVariants({ key: parameterKey, inputs: inputs!, list });
      focusNext.current = first('.decision-option input[type="radio"]');
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setWorking(false);
    }
  };

  // A comparison made before the part or its study changed no longer describes it.
  const compared = variants && variants.key === parameterKey && variants.inputs === inputs ? variants.list : null;
  const built = current && current.inputs === inputs ? current : null;
  type Draft = Omit<DecisionOption, 'rejectedReason'> & { note?: string };
  const options: Draft[] = mode === 'material-process'
    ? built ? materialChoices.filter(choice => considered.includes(choice.key)).map(choice => ({
      id: choice.key, label: choice.label, material: { materialId: choice.materialId, name: choice.name }, process: choice.process, valueMm: null,
      metrics: metrics(choice.materialId, built, choice.process),
    })) : []
    : mode === 'parameter'
      ? (compared ?? []).map(variant => ({
        id: String(variant.valueMm), label: lengthText(variant.valueMm, modeling.units) + ` ${modeling.units}`, material: null, process: null, valueMm: variant.valueMm,
        metrics: metrics(part!.material?.materialId ?? null, variant), note: variant.failure,
      }))
      : others.map((option, index) => ({ id: option.id, label: option.label.trim() || `Option ${index + 1}`, material: null, process: null, valueMm: null, metrics: [] }));
  const chosen = options.find(option => option.id === chosenId);
  const canApply = document.kind === 'part' && mode !== 'other';

  const save = () => {
    const fail = (message: string, find?: (panel: HTMLElement) => HTMLElement | null | undefined) => {
      setProblem(message);
      if (panel.current) find?.(panel.current)?.focus();
    };
    if (!question.trim()) return fail('Say what is being decided.', first('[name="question"]'));
    if (options.length < 2) return fail('Consider at least two options, so there is something to choose between.');
    if (mode === 'other' && others.some(option => !option.label.trim())) return fail('Name every option, or remove the empty ones.');
    if (!chosen) return fail('Choose one of the options.', first('.decision-option input[type="radio"]'));
    if (chosen.note) return fail(`${chosen.label} does not build, so it cannot be chosen. ${chosen.note}`);
    if (!reason.trim()) return fail('Say why you chose it.', first('[name="reason"]'));
    const unexplained = options.find(option => option.id !== chosenId && !rejected[option.id]?.trim());
    if (unexplained) return fail(`Say why not ${unexplained.label}.`, byData('reject', unexplained.id));
    try {
      let next: CadDocument = document;
      if (canApply && applyChoice && part) {
        next = mode === 'material-process'
          ? editDocument(part, draft => { draft.material = chosen.material; })
          : withParameter(part, parameter!.featureId, parameter!.field, chosen.valueMm!);
      }
      const after = next.kind === 'part' ? next : part;
      const id = editing?.id ?? identity();
      next = recordDecision(next, {
        id, kind: mode!, question: question.trim(), instanceId, subject: name,
        parameter: mode === 'parameter' ? { featureId: parameter!.featureId, field: parameter!.field, label: parameter!.label } : null,
        options: options.map(({ note: _note, ...option }) => ({ ...option, rejectedReason: option.id === chosenId ? null : rejected[option.id].trim() })),
        chosenId, reason: reason.trim(),
        requirements: links.requirements.filter(item => requirements.includes(requirementKey(item)))
          .map(({ design: _design, ...requirement }) => requirement),
        references: links.references.filter(reference => references.includes(reference.entryId)),
        evidence: [
          ...linked.map((check): DecisionEvidence => editing?.evidence?.find(item => item.check === check)
            ?? { id: identity(), kind: 'analysis', check, title: checkOffers.find(offer => offer.id === check)?.title ?? check, steps: [] }),
          ...notes,
        ],
        inputs: after ? inputsKey(next, instanceId, after) : null,
        metadata: editing?.metadata ?? {},
      }, new Date().toISOString());
      documents.apply(next, editing ? 'Revise decision' : 'Record decision', editing ? 'Decision revised.' : 'Decision recorded.');
      reset();
      focusNext.current = byData('revise', id);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const toggle = (list: string[], set: (next: string[]) => void, key: string, on: boolean) => set(on ? [...list, key] : list.filter(item => item !== key));
  // Under Learning nothing nudges toward a study: the figures simply show their working.
  const noEstimate = !learning && part && !studyFor(document, instanceId) && (mode === 'material-process' || mode === 'parameter');

  /** The checks a decision can be linked to. Under Learning there is no word urging a link. */
  const analysisLinks = checkOffers.length ? checkOffers.map(offer => <label key={offer.id}>
    <input type="checkbox" checked={linked.includes(offer.id)} onChange={event => toggle(linked, setLinked, offer.id, event.target.checked)} />
    <span>{units.prose(offer.title)}<small>{offer.state ? tagLabel(offer.state, offer.caution) : 'No longer listed in Checks'}</small></span>
  </label>) : learning ? <p className="study-empty">Nothing in Checks to link.</p>
    : <p className="study-empty">Nothing in Checks to link yet. Without a link this stays your choice, labelled not analyzed.</p>;

  return <section ref={panel} className="precision-queue study-panel decision-panel" aria-label={title} tabIndex={-1}>
    <div className="queue-heading">
      <h2>{title}</h2>
      <button type="button" className="panel-close" aria-label="Close decisions" onClick={onClose}>×</button>
    </div>
    <div className="study-body">
      {records.length ? <ul className="study-records" aria-label="Recorded decisions">{records.map(decision => {
        const stale = outdated(document, decision, part ?? undefined);
        return <li key={decision.id}>
          <div className="study-record-head"><h4>{decision.question}</h4></div>
          <p className="study-binding">Chose <strong>{units.prose(chosenOption(decision).label)}</strong> of {decision.options.length}</p>
          <Standing reading={readEvidence(document, decision, checks)} learning={learning} onShow={onShow} />
          {decision.basis && <BasisList basis={decision.basis} />}
          {stale.map(note => <p key={note} className="decision-stale">{note}</p>)}
          <div className="study-record-actions">
            {decision.kind !== 'fabrication' && <button type="button" data-revise={decision.id} disabled={locked} aria-label={`Revise ${decision.question}`}
              onClick={() => revise(decision as Decision & { kind: Mode })}>Revise</button>}
            <button type="button" disabled={locked} aria-label={`Remove ${decision.question}`} onClick={() => {
              documents.apply(removeDecision(document, decision.id), 'Remove decision', 'Decision removed. Undo brings it back.');
              if (editing?.id === decision.id) reset();
              panel.current?.focus({ preventScroll: true });
            }}>Remove</button>
          </div>
        </li>;
      })}</ul>
        : !mode && <p className="study-empty">Nothing recorded yet. A decision keeps what you considered, what you chose and why the others lost, for the rationale report.</p>}

      {!mode && <div className="decision-start">
        {part && !isLibraryPart(part) && <>
          <button type="button" disabled={locked} onClick={() => start('material-process')}>{modeLabels['material-process']}</button>
          {parameters.length > 0 && <button type="button" disabled={locked} onClick={() => start('parameter')}>{modeLabels.parameter}</button>}
        </>}
        <button type="button" disabled={locked} onClick={() => start('other')}>{modeLabels.other}</button>
        {part && isLibraryPart(part) && <p className="study-empty">{isStandardPart(part) ? 'Standard parts are bought as they are.' : 'A library part is used as it is.'} Record why this one was chosen.</p>}
        {design && <p className="study-empty">About the whole design. Select a component to decide about its material or size.</p>}
      </div>}

      {mode && <div className="decision-form study-form" role="group" aria-label={editing ? 'Revise decision' : modeLabels[mode]}>
        <h3>{editing ? 'Revise decision' : modeLabels[mode]}</h3>
        <label>Question
          <input name="question" value={question} onChange={event => { setQuestion(event.target.value); setProblem(''); }} />
        </label>

        {mode === 'material-process' && <fieldset className="decision-checks">
          <legend>Options to consider</legend>
          {materialChoices.map(choice => <label key={choice.key}>
            <input type="checkbox" checked={considered.includes(choice.key)} onChange={event => { toggle(considered, setConsidered, choice.key, event.target.checked); setProblem(''); }} />
            <span>{choice.name}<small>{processLabels[choice.process] ?? choice.process}</small></span>
          </label>)}
        </fieldset>}
        {mode === 'material-process' && !built && <p className="study-empty" role="status">Building the solid…</p>}
        {built?.failure && mode === 'material-process' && <p className="study-problem" role="alert">{built.failure}</p>}

        {mode === 'parameter' && <form onSubmit={compare} aria-label="Values to compare">
          <label>Dimension
            <select value={parameterKey} onChange={event => {
              setParameterKey(event.target.value);
              const next = parameters.find(item => `${item.featureId}|${item.field}` === event.target.value);
              if (next) setValues(suggestedValues(next.valueMm, modeling.units));
              setProblem('');
            }}>
              {parameters.map(item => <option key={`${item.featureId}|${item.field}`} value={`${item.featureId}|${item.field}`}>{item.label} (now {lengthText(item.valueMm, modeling.units)} {modeling.units})</option>)}
            </select>
          </label>
          <label>Sizes to compare ({modeling.units})
            <input inputMode="decimal" value={values} onChange={event => { setValues(event.target.value); setProblem(''); }} />
          </label>
          <button type="submit" disabled={locked || working}>{working ? 'Comparing…' : 'Compare sizes'}</button>
        </form>}

        {noEstimate && <p className="study-empty">With a study that fixes one end and loads this part, deflection and stress of a plain block are estimated too.</p>}

        {options.map((option, index) => <fieldset key={option.id} className={`decision-option${option.id === chosenId ? ' is-chosen' : ''}`}>
          <legend>{units.prose(option.label)}</legend>
          {mode === 'other' && <div className="decision-name">
            <label>Option name
              <input value={others[index].label} onChange={event => {
                setOthers(others.map(item => item.id === option.id ? { ...item, label: event.target.value } : item));
                setProblem('');
              }} />
            </label>
            {others.length > 2 && <button type="button" aria-label={`Remove ${option.label}`} onClick={() => setOthers(others.filter(item => item.id !== option.id))}>Remove</button>}
          </div>}
          {option.metrics.length > 0 && <dl className="decision-metrics">
            {option.metrics.map(metric => {
              const source = figureSource(metric);
              return <div key={metric.key}>
                <dt>{metric.label}</dt>
                <dd>{units.prose(metricText(metric))}{metric.value !== null && <span className={`decision-basis is-${metric.basis}`}>{basisLabels[metric.basis]}</span>}</dd>
                <dd className="decision-working"><FigureWorking source={source.label} steps={source.steps} units={units} /></dd>
              </div>;
            })}
          </dl>}
          {option.note && <p className="study-problem">Does not build: {option.note}</p>}
          <label className="decision-choose">
            <input type="radio" name="chosen" checked={option.id === chosenId} disabled={Boolean(option.note)} onChange={() => { setChosenId(option.id); setProblem(''); }} />
            Choose this
          </label>
          {chosenId && option.id !== chosenId && <label>Why not {option.label}?
            <textarea rows={2} data-reject={option.id} value={rejected[option.id] ?? ''} onChange={event => {
              setRejected({ ...rejected, [option.id]: event.target.value });
              setProblem('');
            }} />
          </label>}
        </fieldset>)}
        {mode === 'other' && <button type="button" onClick={() => setOthers([...others, { id: identity(), label: '' }])}>Add an option</button>}

        {options.length > 0 && <>
          <label>Why this choice
            <textarea name="reason" rows={3} value={reason} onChange={event => { setReason(event.target.value); setProblem(''); }} />
          </label>
          {learning ? <details className="decision-analysis-optional">
            <summary>Link analysis (optional)</summary>
            {analysisLinks}
          </details> : <fieldset className="decision-checks decision-evidence-form">
            <legend>Analysis it rests on</legend>
            {analysisLinks}
            <p className="study-empty">Analysis is optional. Linking a check or a study means this reads Backed by analysis only while it passes and is current.</p>
          </fieldset>}
          <fieldset className="decision-checks decision-evidence-form">
            <legend>Working you did yourself</legend>
            {notes.length > 0 && <ul className="decision-notes" aria-label="Working added">{notes.map(item => <li key={item.id}>
              <span><strong>{evidenceKindLabels[item.kind]}:</strong> {units.prose(item.title)}{item.steps.length > 0 && <ol>{item.steps.map((step, i) => <li key={i}>{units.prose(step)}</li>)}</ol>}</span>
              <button type="button" aria-label={`Remove ${item.title}`} onClick={() => setNotes(notes.filter(other => other.id !== item.id))}>Remove</button>
            </li>)}</ul>}
            <label className="decision-note-field">Kind
              <select value={note.kind} onChange={event => setNote({ ...note, kind: event.target.value as typeof note.kind })}>
                <option value="hand-calculation">{evidenceKindLabels['hand-calculation']}</option>
                <option value="rule-of-thumb">{evidenceKindLabels['rule-of-thumb']}</option>
              </select>
            </label>
            <label className="decision-note-field">{note.kind === 'hand-calculation' ? 'What it works out' : 'The rule'}
              <input value={note.title} onChange={event => { setNote({ ...note, title: event.target.value }); setProblem(''); }} />
            </label>
            {note.kind === 'hand-calculation' && <label className="decision-note-field">Steps, one per line
              <textarea rows={3} value={note.steps} onChange={event => { setNote({ ...note, steps: event.target.value }); setProblem(''); }} />
            </label>}
            <button type="button" onClick={() => {
              const steps = note.kind === 'hand-calculation' ? note.steps.split('\n').map(line => line.trim()).filter(Boolean) : [];
              if (!note.title.trim()) return setProblem(note.kind === 'hand-calculation' ? 'Say what the calculation works out.' : 'Write the rule.');
              if (note.kind === 'hand-calculation' && !steps.length) return setProblem('Show the calculation step by step, one step to a line.');
              setNotes([...notes, { id: identity(), kind: note.kind, check: null, title: note.title.trim(), steps }]);
              setNote({ kind: note.kind, title: '', steps: '' });
              setProblem('');
            }}>Add this working</button>
          </fieldset>
          {links.requirements.length > 0 && <fieldset className="decision-checks">
            <legend>Requirements it serves</legend>
            {links.requirements.map(item => <label key={requirementKey(item)}>
              <input type="checkbox" checked={requirements.includes(requirementKey(item))} onChange={event => toggle(requirements, setRequirements, requirementKey(item), event.target.checked)} />
              <span>{item.label}: {item.value}<small>{item.design}</small></span>
            </label>)}
          </fieldset>}
          {links.references.length > 0 && <fieldset className="decision-checks">
            <legend>References it relies on</legend>
            {links.references.map(item => <label key={item.entryId}>
              <input type="checkbox" checked={references.includes(item.entryId)} onChange={event => toggle(references, setReferences, item.entryId, event.target.checked)} />
              <span>{item.title}<small>{item.issuingBody}</small></span>
            </label>)}
          </fieldset>}
          {canApply && <label className="decision-apply">
            <input type="checkbox" checked={applyChoice} onChange={event => setApplyChoice(event.target.checked)} />
            Also set it on the part
          </label>}
          {document.kind === 'assembly' && !design && mode !== 'other' && <p className="study-empty">This is kept in the assembly and shows on the part's page, under How the design uses this part. It does not change the part's material or process: open the part to set what you chose.</p>}
        </>}

        {problem && <p className="study-problem" role="alert">{problem}</p>}
        <div className="study-form-actions">
          <button type="button" disabled={locked || working} onClick={save}>{editing ? 'Update decision' : 'Record decision'}</button>
          <button type="button" onClick={() => { const id = editing?.id; reset(); focusNext.current = id ? byData('revise', id) : first('.decision-start button'); }}>Cancel</button>
        </div>
      </div>}
    </div>
  </section>;
}

/** What a decision rests on: how far it is backed, the sentence why, and each piece of evidence with its kind and state. */
function Standing({ reading, learning, onShow }: { reading: ReturnType<typeof readEvidence>; learning: boolean; onShow: (target: ShowTarget) => void }) {
  const units = useUnits();
  return <div className="decision-standing">
    <p className={`decision-standing-line is-${reading.standing}`}><strong>{standingLabels[reading.standing]}.</strong> {units.prose(reading.sentence)}{learning && reading.standing === 'not-analyzed' && ` ${LEARNING_NOT_ANALYZED}`}</p>
    <ul className="decision-evidence" aria-label="Evidence">
      {reading.rows.map(row => <EvidenceItem key={row.id} row={row} onShow={onShow} />)}
    </ul>
    {reading.needs.length > 0 && <p className="decision-needs">It serves: {reading.needs.map((need, index) => <span key={need.id}>{index ? '; ' : ''}{need.label} {units.prose(need.stated)}, {stateLabels[need.state]}</span>)}</p>}
  </div>;
}

/** The first sentence of a check's words is its verdict; the rest is its working, kept one click away. */
function splitVerdict(words: string): [string, string] {
  const end = words.search(/[.!?](\s|$)/);
  return end < 0 ? [words, ''] : [words.slice(0, end + 1), words.slice(end + 1).trim()];
}

function EvidenceItem({ row, onShow }: { row: EvidenceRow; onShow: (target: ShowTarget) => void }) {
  const units = useUnits();
  const [verdict, working] = row.kind === 'analysis' ? splitVerdict(row.text) : [row.text, ''];
  return <li className={`decision-evidence-item is-${row.kind}`}>
    <span className="decision-evidence-kind">{evidenceKindLabels[row.kind]}</span>
    <span className="decision-evidence-body">
      {row.kind === 'your-word' ? <q>{units.prose(row.text)}</q> : <>{units.prose(row.title)}{row.state && <> <StateTag state={row.state} caution={row.caution} /></>}</>}
      {row.kind === 'analysis' && <small>{units.prose(verdict)}</small>}
      {working && <details><summary>How it was worked out</summary><p>{units.prose(working)}</p></details>}
      {row.steps.length > 0 && <ol aria-label={`Steps of ${row.title}`}>{row.steps.map((step, i) => <li key={i}>{units.prose(step)}</li>)}</ol>}
      {row.show && <button type="button" onClick={() => onShow(row.show!)} aria-label={`Show me ${row.title}`}>Show me</button>}
    </span>
  </li>;
}

/** Half again each way, rounded, around what the part has now, in the length unit shown. */
function suggestedValues(valueMm: number, unit: AuthoringUnit): string {
  const round = (value: number) => Number(value.toPrecision(2));
  return [...new Set([round(valueMm * 0.75), valueMm, round(valueMm * 1.5)])].map(value => lengthFieldText(value, unit)).join(', ');
}
