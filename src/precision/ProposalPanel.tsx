import { useId, useRef, useState, type FormEvent } from 'react';
import type { AuthoringUnit } from '../types';
import { typedFigure } from '../units/typedFigure';
import { lengthFieldText, typedLength } from '../units/typedLength';
import type { Quantity, Units } from '../units/units';
import { useUnits } from '../units/UnitsContext';
import { describeProposal, type DiffLine } from './describeProposal';
import type { CadDocument, Proposal, ProposalParameter } from './documents';
import {
  acceptProposal, addsGeometry, blockedReason, canEdit, editProposal, parameterOptions, pendingProposals, proposalsOf, rejectProposal,
  reopenProposal,
} from './proposals';
import { BasisList } from '../fabrication/BasisList';
import { isFabrication, proposedDecision } from '../fabrication/propose';
import { SCREW_RECIPE, savedPartEdits } from '../library/joints';
import { PIN_RECIPE } from '../library/pinCheck';
import { HOLE_RECIPE } from '../library/holeFit';
import { PASSAGE_RECIPE } from './wirePassage';
import { SIZING_RECIPE } from '../library/sizing';
import { recipeById } from './recipes';
import { SYSTEM_TREE_RECIPE, systemTreeProblem } from './systemTree';
import { studyProvenanceLabels } from './studies';
import { SystemTreeReview } from './SystemTreeReview';
import { CharterQueue } from './CharterQueue';
import { pendingSuggestions } from '../workspace/charter';
import type { Projects } from '../workspace/useWorkspace';
import type { Documents } from './useDocuments';
import { lengthText } from './useModeling';

/** Reviews that revise parts as well as the assembly. */
const revisesParts: string[] = [SCREW_RECIPE, PIN_RECIPE, HOLE_RECIPE, PASSAGE_RECIPE];
const statusNames = { pending: 'To review', accepted: 'Accepted', rejected: 'Rejected' } as const;
const basisNames = { stated: 'You said', defaulted: 'Default', edited: 'You set' } as const;
const lineMarks = { add: ['+', 'Adds'], change: ['~', 'Changes'], remove: ['−', 'Removes'] } as const;

function Diff({ lines, label }: { lines: DiffLine[]; label?: string }) {
  const units = useUnits();
  return <ul className="proposal-diff" aria-label={label}>
    {lines.map((line, i) => <li key={i} className={`diff-${line.kind}`}>
      <span className="diff-mark" aria-hidden="true">{lineMarks[line.kind][0]}</span>
      <span className="sr-only">{lineMarks[line.kind][1]}: </span>
      <span>{units.prose(line.text)}{line.provenance && <> <span className={`study-source is-${line.provenance}`}>{studyProvenanceLabels[line.provenance]}</span></>}</span>
      {line.detail && <Diff lines={line.detail} />}
    </li>)}
  </ul>;
}

const quantities = { N: 'force', 'N·m': 'torque' } as const satisfies Record<string, Quantity>;
/** A force or torque, stored in newtons or newton-metres and shown and typed in the project's units. */
const quantityOf = ({ unit, value }: ProposalParameter): { quantity: Quantity; stored: number } | null =>
  (unit === 'N' || unit === 'N·m') && typeof value === 'number' ? { quantity: quantities[unit], stored: value } : null;

/** A value picked from a list is kept as the list's label, which is written in metric, as a hand assist's spring is:
 * "0.89 N constant-force spring". It is shown in the project's units, as the list shows it, and kept as it is written. */
const choiceText = (choice: string, system: Units): string => system.prose(choice);

function valueText(proposal: Proposal, parameter: ProposalParameter, units: AuthoringUnit, system: Units): string {
  const { value, unit } = parameter, figure = quantityOf(parameter);
  if (figure) return `${system.value(figure.quantity, figure.stored)} ${system.unit(figure.quantity)}`;
  if (unit === 'mm' && typeof value === 'number') return `${lengthText(value, units)} ${units}`;
  return parameterOptions(proposal, parameter.name) ? choiceText(String(value), system) : String(value);
}

/** Where each value came from, and why the proposal is what it is. */
function Reasons({ proposal, units }: { proposal: Proposal; units: AuthoringUnit }) {
  const system = useUnits();
  const { rationale, source } = proposal;
  const decision = proposedDecision(proposal);
  return <>
    {rationale.length > 0 && <>
      <h4>Why</h4>
      <ul className="proposal-why">{rationale.map((line, i) => <li key={i}>{system.prose(line)}</li>)}</ul>
    </>}
    {decision ? <>
      <h4>Based on</h4>
      <BasisList basis={decision.basis!} />
    </> : source.parameters.length > 0 && <>
      <h4>Values</h4>
      <dl className="proposal-values">
        {source.parameters.map(parameter => <div key={parameter.name}>
          <dt>{parameter.label}</dt>
          <dd>{valueText(proposal, parameter, units, system)}<span className={`basis basis-${parameter.basis}`}>{basisNames[parameter.basis]}</span></dd>
        </div>)}
      </dl>
    </>}
    {source.prompt && <p className="proposal-request">From your request: “{source.prompt}”</p>}
  </>;
}

/** The units a field's text is typed in: the system for a force or torque, the display length unit for a length. */
interface TypedIn { system: Units; units: AuthoringUnit }

/** One field per value, in display units; lengths are handed on in millimeters, forces in newtons and torques in
 * newton-metres. */
function EditForm({ proposal, units, onSubmit, onCancel }: {
  proposal: Proposal; units: AuthoringUnit;
  onSubmit: (values: Record<string, number | string>) => boolean; onCancel: () => void;
}) {
  const system = useUnits();
  const limits = recipeById(proposal.source.recipeId)?.limits;
  const isLength = (parameter: ProposalParameter) => parameter.unit === 'mm';
  /** A stored length, force or torque as its field shows it in the current units. */
  const textOf = (parameter: ProposalParameter, stored: number) => {
    const figure = quantityOf(parameter);
    return figure ? system.value(figure.quantity, stored) : lengthFieldText(stored, units);
  };
  const shown = (parameter: ProposalParameter) => typeof parameter.value === 'number' && (quantityOf(parameter) || isLength(parameter))
    ? textOf(parameter, parameter.value) : String(parameter.value);
  const unitText = (parameter: ProposalParameter) => {
    const figure = quantityOf(parameter);
    return figure ? ` (${system.unit(figure.quantity)})` : isLength(parameter) ? ` (${units})` : '';
  };
  const [fields, setFields] = useState(() => Object.fromEntries(proposal.source.parameters.map(item => [item.name, shown(item)])));
  // A value re-shown in other units, as the number it read as, so taking it as shown does not move it.
  const [read, setRead] = useState<Record<string, number>>({});
  const [typedIn, setTypedIn] = useState<TypedIn>({ system, units });
  /** A length, force or torque as typed in `as`, stored in millimetres, newtons or newton-metres, or NaN when it reads as
   * none; null for a value without a unit. */
  const storedOf = (parameter: ProposalParameter, text: string, as: TypedIn): number | null => {
    const figure = quantityOf(parameter), original = read[parameter.name] ?? (typeof parameter.value === 'number' ? parameter.value : undefined);
    if (figure) return typedFigure(figure.quantity, text, as.system, { original, limits: limits?.[parameter.name] });
    return isLength(parameter) ? typedLength(text, as.units, original) : null;
  };
  // A length's unit changes with the display units and the unit system, a force's or torque's with the system alone.
  const moved = (parameter: ProposalParameter) =>
    quantityOf(parameter) ? typedIn.system.system !== system.system : isLength(parameter) && typedIn.units !== units;
  if (typedIn.system.system !== system.system || typedIn.units !== units) {
    // A field holds text in the units it was typed in. Each value whose unit changed is re-shown in the new one from what
    // it read as; the rest, and a value that cannot be read, stay as typed.
    const reshown = proposal.source.parameters.flatMap(parameter => {
      const value = moved(parameter) ? storedOf(parameter, fields[parameter.name], typedIn) : null;
      return value !== null && Number.isFinite(value) ? [[parameter, value] as const] : [];
    });
    setTypedIn({ system, units });
    setRead(current => ({ ...current, ...Object.fromEntries(reshown.map(([parameter, value]) => [parameter.name, value])) }));
    setFields(current => ({ ...current, ...Object.fromEntries(reshown.map(([parameter, value]) => [parameter.name, textOf(parameter, value)])) }));
  }
  const set = (name: string, value: string) => setFields(current => ({ ...current, [name]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Only what was retyped is an edit; rounding for display must not count.
    onSubmit(Object.fromEntries(proposal.source.parameters.flatMap(parameter => {
      const text = fields[parameter.name], reread = read[parameter.name];
      // A value re-shown after a units change is the number it read as, even where the new unit shows it as the stored
      // one: 3.04 mm and 3 mm are both 0.003 m.
      if (reread !== undefined && text === textOf(parameter, reread)) return reread === parameter.value ? [] : [[parameter.name, reread]];
      if (text === shown(parameter)) return [];
      return [[parameter.name, storedOf(parameter, text, { system, units }) ?? text]];
    })));
  };
  return <form className="proposal-edit" onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); onCancel(); }
  }}>
    {proposal.source.parameters.map((parameter, i) => <label key={parameter.name}>
      {parameter.label}{unitText(parameter)}
      {parameterOptions(proposal, parameter.name)
        ? <select name={parameter.name} autoFocus={i === 0} value={fields[parameter.name]} onChange={event => set(parameter.name, event.target.value)}>
          {parameterOptions(proposal, parameter.name)!.map(choice => <option key={choice} value={choice}>{choiceText(choice, system)}</option>)}
        </select>
        : <input name={parameter.name} autoFocus={i === 0} inputMode="decimal" value={fields[parameter.name]} onChange={event => set(parameter.name, event.target.value)} />}
    </label>)}
    <div className="proposal-actions">
      <button type="submit" className="is-primary">Update proposal</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

function Card({ documents, document, proposal, units, locked }: {
  documents: Documents; document: CadDocument; proposal: Proposal; units: AuthoringUnit; locked: boolean;
}) {
  const id = useId();
  const system = useUnits();
  const card = useRef<HTMLElement>(null);
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState('');
  const pending = proposal.status === 'pending';
  const blocked = locked ? 'Finish or cancel the sketch first.' : blockedReason(document, proposal);
  const lines = describeProposal(document, proposal, units);

  /** Each decision is one step Undo can take back. Buttons come and go with the
   * status, so focus stays on the card itself. */
  const run = (step: () => CadDocument, label: string, message: string, direction?: 'apply' | 'revert'): boolean => {
    try {
      const next = step();
      // A screw change or an opening for a cable revises parts the project saves as documents of their own; they follow, unsaved.
      // First, because it replaces the open documents wholesale and the next step reads what it left.
      const copies = direction && revisesParts.includes(proposal.source.recipeId) ? savedPartEdits(proposal, [
        ...documents.savedDocuments.map(item => item.file.document).filter(item => !documents.tabs.some(tab => tab.file.document.id === item.id)),
        ...documents.tabs.map(tab => tab.file.document),
      ], direction) : [];
      if (copies.length) documents.revise(copies, label, '');
      documents.apply(next, label, copies.length ? `${message} ${copies.map(item => item.name).join(', ')} changed too: save to keep it.` : message);
      setProblem('');
      card.current?.focus({ preventScroll: true });
      return true;
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  };
  const stopEditing = () => { setEditing(false); setProblem(''); card.current?.focus({ preventScroll: true }); };

  return <li>
    <article ref={card} className={`proposal is-${proposal.status}`} data-proposal={proposal.id} tabIndex={-1} aria-labelledby={`${id}-title`}>
      <header>
        <h3 id={`${id}-title`}>{proposal.title}</h3>
        <span className="proposal-status">{statusNames[proposal.status]}</span>
      </header>
      {editing && pending
        ? <EditForm proposal={proposal} units={units} onCancel={stopEditing} onSubmit={values => {
          const done = run(() => editProposal(document, proposal.id, values), 'Edit proposal', `Updated ${proposal.title}. It is still to review.`);
          if (done) setEditing(false);
          return done;
        }} />
        : <>
          {pending ? <>
            <Diff lines={lines} label="Changes" />
            <Reasons proposal={proposal} units={units} />
          </> : <details>
            <summary>Details</summary>
            <Diff lines={lines} label="Changes" />
            <Reasons proposal={proposal} units={units} />
          </details>}
          <div className="proposal-actions">
            {pending ? <>
              <button type="button" className={blocked ? undefined : 'is-primary'} aria-disabled={blocked ? true : undefined}
                aria-describedby={blocked ? `${id}-blocked` : undefined}
                onClick={() => { if (!blocked) run(() => acceptProposal(document, proposal.id), `Accept ${proposal.title}`, `Accepted ${proposal.title}.`, 'apply'); }}>Accept</button>
              {canEdit(proposal) && <button type="button" disabled={locked} onClick={() => { setEditing(true); setProblem(''); }}>Edit</button>}
              <button type="button" disabled={locked} onClick={() => run(() => rejectProposal(document, proposal.id), `Reject ${proposal.title}`, `Rejected ${proposal.title}. The model is unchanged.`)}>Reject</button>
            </> : <button type="button" aria-disabled={blocked ? true : undefined} aria-describedby={blocked ? `${id}-blocked` : undefined}
              onClick={() => { if (!blocked) run(() => reopenProposal(document, proposal.id), `Reopen ${proposal.title}`, `${proposal.title} is to review again.`, proposal.status === 'accepted' ? 'revert' : undefined); }}>
              {proposal.status === 'accepted' ? 'Undo accept' : 'Undo reject'}</button>}
          </div>
          {blocked && <p id={`${id}-blocked`} className="proposal-blocked">{blocked}</p>}
        </>}
      {problem && <p className="proposal-problem" role="alert">{system.prose(problem)}</p>}
    </article>
  </li>;
}

export function ProposalPanel({ documents, projects, charterAsked, onCharterAsked, units, locked, preview, onPreview, onPropose, onProposeTree, onClose }: {
  documents: Documents;
  projects: Projects;
  charterAsked: boolean;
  onCharterAsked: () => void;
  units: AuthoringUnit;
  /** A sketch is in progress, so nothing can be decided. */
  locked: boolean;
  preview: boolean;
  onPreview: (preview: boolean) => void;
  onPropose: () => void;
  onProposeTree: () => void;
  onClose: () => void;
}) {
  const document = documents.active?.file.document;
  const proposals = document ? proposalsOf(document) : [];
  const pending = document ? pendingProposals(document) : [];
  const project = projects.active;
  const charter = project ? projects.charters[project.id] : undefined;
  const chartered = Boolean(charter?.suggestions.length);
  const waiting = pending.length + pendingSuggestions(charter).length;
  const viewable = pending.some(addsGeometry);
  // Tree proposals are reviewed together; the rest are one card each.
  const tree = document?.kind === 'assembly' && proposals.some(proposal => proposal.source.recipeId === SYSTEM_TREE_RECIPE) ? document : undefined;
  const cards = proposals.filter(proposal => proposal.source.recipeId !== SYSTEM_TREE_RECIPE);

  return <aside className={`precision-queue${tree ? ' has-tree' : ''}`} aria-label="Proposals">
    <div className="queue-heading">
      <h2>Proposals</h2>
      {(proposals.length > 0 || chartered) && <span>{waiting ? `${waiting} to review` : 'All reviewed'}</span>}
      <button type="button" className="panel-close" aria-label="Close proposals" onClick={onClose}>×</button>
    </div>
    {viewable && <label className="queue-preview">
      <input name="show-proposed" type="checkbox" checked={preview} disabled={locked} onChange={event => onPreview(event.target.checked)} />
      Show proposed geometry
    </label>}
    <CharterQueue key={project?.id} projects={projects} crowded={pending.length > 0} asked={charterAsked} onAnswered={onCharterAsked} />
    {!proposals.length ? <div className="queue-empty">
      {!systemTreeProblem(document) ? <>
        <p>No proposals for this design. Its requirements can be broken down into a part tree.</p>
        <button type="button" disabled={locked} onClick={onProposeTree}>Propose part tree</button>
      </> : <>
        <p>No proposals for this document. Describe a part or joint to get some.</p>
        <button type="button" disabled={locked} onClick={onPropose}>Propose…</button>
      </>}
    </div> : <>
      {tree && <SystemTreeReview key={tree.id} documents={documents} document={tree} locked={locked} />}
      {cards.length > 0 && <ol>
        {cards.map(proposal => <Card key={`${document!.id}:${proposal.id}`} documents={documents} document={document!}
          proposal={proposal} units={units} locked={locked} />)}
      </ol>}
      {cards.some(isFabrication) && <p className="queue-note">Fabrication recommendations are advice from what the part and its design record. Check them with whoever makes the part.</p>}
      {cards.some(proposal => !isFabrication(proposal)) && <p className="queue-note">{cards.some(proposal => proposal.source.recipeId === SIZING_RECIPE)
        ? 'Proposed sizes are starting values. Fastener sizing is a static load estimate; no other load, strength or fit has been analyzed.'
        : 'Proposed sizes are starting values. No load, strength or fit has been analyzed.'}</p>}
    </>}
  </aside>;
}
