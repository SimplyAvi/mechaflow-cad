import { useEffect, useMemo, useRef } from 'react';
import { StateTag } from '../checks/ChecksPanel';
import { tagLabel, type ChecksReport, type ShowTarget } from '../checks/types';
import { useUnits } from '../units/UnitsContext';
import type { PartDocument } from './documents';
import { projectDocuments } from './decisions';
import { evidenceKindLabels, standingLabels } from './evidence';
import { LEARNING_NOT_ANALYZED, useLearning } from './learning';
import { partRollup, type AssemblyUse, type UsedDecision } from './partRollup';
import type { Documents } from './useDocuments';

/* The part's page says what the design says about it: the decisions made about it with what they
 * rest on, the needs it serves, the checks they lean on, the assemblies that use it and the wires
 * that end on it, each with a way back to the assembly where it was recorded. Read-only: nothing
 * here changes the part or its revision. See docs/part-rollup.md. */

/** One decision: what was chosen and how far it is backed, with each piece of evidence where it can be read. */
function Decision({ used, where, learning }: { used: UsedDecision; where: string; learning: boolean }) {
  const units = useUnits();
  const { decision, reading, readable } = used;
  // Analysis that cannot be read here is listed under the checks of its assembly, not repeated.
  const kinds = reading.rows.filter(row => row.kind !== 'your-word' && (readable || row.kind !== 'analysis'));
  return <li className="part-use-decision">
    <h5>{decision.question}</h5>
    <p className="part-use-chosen">Chose <strong>{units.prose(used.chosen)}</strong> of {decision.options.length} considered</p>
    {readable
      ? <p className={`decision-standing-line is-${reading.standing}`}><strong>{standingLabels[reading.standing]}.</strong> {units.prose(reading.sentence)}{learning && reading.standing === 'not-analyzed' && ` ${LEARNING_NOT_ANALYZED}`}</p>
      // Its analysis is judged in the assembly's Checks, which are not open: say so rather than guess.
      : <p className="decision-standing-line is-unread">It rests on analysis judged in {where}. Open {where} to read how far it is backed.</p>}
    {kinds.length > 0 && <ul className="part-use-evidence" aria-label={`Evidence for ${decision.question}`}>
      {kinds.map(row => <li key={row.id}>
        <span className="decision-evidence-kind">{evidenceKindLabels[row.kind]}</span> {units.prose(row.title)}
        {row.state && <> <StateTag state={row.state} caution={row.caution} /></>}
      </li>)}
    </ul>}
    <p className="part-use-reason">Why: <q>{units.prose(decision.reason)}</q></p>
  </li>;
}

function Assembly({ use, partRevision, learning, busy, onOpen }: {
  use: AssemblyUse; partRevision: number; learning: boolean; busy: boolean;
  /** Absent for the assembly that is already open, which has nothing to open. */
  onOpen?: (assemblyId: string) => void;
}) {
  const { instances } = use;
  const older = instances.filter(instance => instance.pinnedRevision !== partRevision);
  return <section className="part-use-assembly" aria-label={`In ${use.assembly}`}>
    <div className="part-use-assembly-head">
      <h4>{use.assembly}</h4>
      {onOpen && <button type="button" disabled={busy} aria-label={`Open ${use.assembly}`} onClick={() => onOpen(use.assemblyId)}>Open</button>}
    </div>
    <p className="part-use-note">
      {instances.length === 1 ? `Used as ${instances[0].name}` : `Used ${instances.length} times: ${instances.map(instance => instance.name).join(', ')}`}
      {older.length > 0 && `. It holds revision ${older[0].pinnedRevision} of this part, which is now revision ${partRevision}`}.
    </p>
    <h5 className="part-use-label">Decisions about it</h5>
    {use.decisions.length
      ? <ul className="part-use-list" aria-label={`Decisions about this part in ${use.assembly}`}>
        {use.decisions.map(used => <Decision key={used.decision.id} used={used} where={use.assembly} learning={learning} />)}
      </ul>
      : <p className="part-use-empty">No decision about this part is recorded in {use.assembly}.</p>}
    {use.requirements.length > 0 && <>
      <h5 className="part-use-label">Needs it serves</h5>
      <ul className="part-use-list" aria-label={`Needs this part serves in ${use.assembly}`}>
        {use.requirements.map(need => <li key={need.id}>{need.label}: {need.stated}<small>{need.by.join('; ')}</small></li>)}
      </ul>
    </>}
    {use.checks.length > 0 && <>
      <h5 className="part-use-label">Checks its decisions rest on</h5>
      <ul className="part-use-list" aria-label={`Checks this part's decisions rest on in ${use.assembly}`}>
        {use.checks.map(title => <li key={title}>{title}<small>Judged in {use.assembly}</small></li>)}
      </ul>
    </>}
    <h5 className="part-use-label">Wires at it</h5>
    {use.wires.length
      ? <ul className="part-use-list" aria-label={`Wires at this part in ${use.assembly}`}>
        {use.wires.map(wire => <li key={wire.key}>{wire.label}<small>{wire.signals} · {wire.how === 'ends' ? 'ends on this part' : 'routed through a point of this part'}</small></li>)}
      </ul>
      : <p className="part-use-empty">No wire ends on this part or is routed through it.</p>}
  </section>;
}

export function UsedByDesign({ part, documents, checks, openAssembly, onOpenAssembly, onShow, onClose }: {
  part: PartDocument;
  /** The project's saved documents and the open tabs, which may be newer. */
  documents: Documents;
  /** The Checks of the open part. */
  checks: ChecksReport | null;
  /** The assembly on screen, when the page is read from beside it: it is not offered to open again. */
  openAssembly?: string;
  onOpenAssembly: (assemblyId: string) => void;
  onShow: (target: ShowTarget) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus({ preventScroll: true }); }, []);
  const [learning] = useLearning();
  const use = useMemo(
    () => partRollup(part, projectDocuments(documents.savedDocuments.map(item => item.file.document), documents.tabs.map(tab => tab.file.document)), checks),
    [part, documents.savedDocuments, documents.tabs, checks],
  );
  const own = checks && checks.documentId === part.id ? checks.checks : [];
  const empty = !use.assemblies.length && !use.own.length;
  return <section ref={panel} className="precision-queue study-panel part-use" aria-label={`How the design uses ${part.name}`} tabIndex={-1}>
    <div className="queue-heading">
      <h2>How the design uses this part</h2>
      <button type="button" className="panel-close" aria-label="Close how the design uses this part" onClick={onClose}>×</button>
    </div>
    <div className="study-body">
    {/* Read from beside an assembly, the page is of a bought part nobody has opened, so it says which. */}
    {openAssembly && <p className="part-use-note"><strong>{part.name}</strong></p>}
    {empty && <p className="part-use-empty">No assembly of this project uses this part yet, and nothing is recorded on it. Place it in an assembly to see what the design says about it.</p>}
    {use.assemblies.map(item => <Assembly key={item.assemblyId} use={item} partRevision={part.revision} learning={learning} busy={documents.busy} onOpen={item.assemblyId === openAssembly ? undefined : onOpenAssembly} />)}
    {use.own.length > 0 && <section className="part-use-assembly" aria-label="Recorded on this part">
      <h4>Recorded on this part</h4>
      <ul className="part-use-list" aria-label="Decisions recorded on this part">
        {use.own.map(used => <Decision key={used.decision.id} used={used} where={part.name} learning={learning} />)}
      </ul>
    </section>}
    {own.length > 0 && <section className="part-use-assembly" aria-label="Checks of this part">
      <h4>Checks of this part</h4>
      <ul className="part-use-list">
        {own.map(entry => <li key={entry.id}>
          {entry.title} <StateTag state={entry.state} caution={entry.caution} />
          <button type="button" className="part-use-show" aria-label={`Show me ${entry.title}, ${tagLabel(entry.state, entry.caution)}`} onClick={() => onShow(entry.show)}>Show me</button>
        </li>)}
      </ul>
    </section>}
    </div>
  </section>;
}
