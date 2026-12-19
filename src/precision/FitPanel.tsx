/* How the parts of the open assembly fit: what overlaps and which holes miss, each with the parts
 * involved and a Show me that marks it in the assembly, and the whole assembly as a STEP file.
 * The rows are the fit checks of the Checks panel, so both say the same thing. */

import { useEffect, useId, useRef, useState } from 'react';
import { Row } from '../checks/ChecksPanel';
import { exportNotes } from '../checks/exportNotes';
import type { CheckEntry, ChecksReport, FitState } from '../checks/types';
import { saveFile } from '../print/saveFile';
import { assemblyStepFile, type AssemblyFile } from './assemblyFile';
import type { AssemblyDocument } from './documents';
import type { FitKernel } from './fit';
import type { WornGate } from '../measure/worn';
import { WornCheck } from '../measure/WornCheck';
import '../print/print.css';

type Exported = { state: 'saving' } | { state: 'saved'; file: AssemblyFile; done: string | null } | { state: 'failed'; message: string };

export function FitPanel({ assembly, worn, gate, state, entries, report, focus, kernel, announce, onCheck, onShow, onClose }: {
  assembly: AssemblyDocument;
  /** The assembly is worn, so its STEP file carries the clinician note. */
  worn: boolean;
  /** For an assembly holding worn parts: no STEP file is made until it is ticked. */
  gate: WornGate | null;
  state: FitState;
  /** The fit checks of the Checks panel, as they read now. */
  entries: CheckEntry[];
  /** Every check, for saying what else is unchecked or failing. */
  report: ChecksReport | null;
  /** The finding on show in the assembly. */
  focus: string | null;
  kernel: FitKernel;
  announce: (text: string) => void;
  onCheck: () => void;
  onShow: (findingId: string | null) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const [exported, setExported] = useState<{ key: string; result: Exported } | null>(null);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);
  const verb = window.mechaflowProject ? 'Save' : 'Download';
  const wornReason = useId();
  const blockedBy = gate && !gate.checked ? wornReason : undefined;
  const mine = exported?.key === assembly.versionId ? exported.result : null;

  const save = async () => {
    const key = assembly.versionId;
    const record = (result: Exported) => setExported({ key, result });
    record({ state: 'saving' });
    try {
      const file = await assemblyStepFile(kernel, assembly, worn);
      const done = await saveFile(file.name, file.bytes, 'model/step');
      if (done) announce(done);
      record({ state: 'saved', file, done });
    } catch (cause) {
      record({ state: 'failed', message: cause instanceof Error ? cause.message : String(cause) });
    }
  };

  const notes = exportNotes(report);
  const small = assembly.instances.length < 2;
  const checked = state.run !== undefined;
  return <section ref={panel} className="precision-queue study-panel checks-panel fit-panel" aria-label="Assembly fit" tabIndex={-1} aria-busy={state.running || undefined}>
    <div className="queue-heading">
      <h2>Assembly fit</h2>
      <button type="button" className="panel-close" aria-label="Close assembly fit" onClick={onClose}>×</button>
    </div>
    <div className="study-body">
      <p className="study-reason">Finds parts that share material, and holes in parts that meet but are not on one axis. Parts that only touch are fine.</p>
      <div className="print-actions">
        <button type="button" className="is-primary" disabled={state.running || small} onClick={onCheck}>
          {state.running ? 'Checking…' : checked ? 'Check fit again' : 'Check fit'}
        </button>
      </div>
      {small ? <p className="study-empty">Insert at least two components to see how they fit.</p>
        : <ul className="check-list" aria-label="Fit" role="list">
          {entries.map(entry => <Row key={entry.id} title={entry.title} state={entry.state} why={entry.why} fix={entry.fix}
            show={entry.show} source={entry.source} pressed={entry.show.kind === 'fit' && entry.show.findingId !== null ? focus === entry.show.findingId : undefined}
            onShow={target => onShow(target.kind === 'fit' ? target.findingId : null)} />)}
        </ul>}

      <h3>Export the assembly</h3>
      <div role="status" className="export-notes">
        {notes.length ? <>
          <p><strong>Before you send this on</strong></p>
          <ul>{notes.map(note => <li key={note.text} className={`is-${note.state}`}>{note.text}</li>)}</ul>
          <p className="study-reason">{gate ? 'None of these stops the file.' : 'The file is still made.'} This only says what has not been shown to be right.</p>
        </> : <p className="study-reason">Every check passes.</p>}
      </div>
      {gate && <WornCheck gate={gate} reasonId={wornReason} />}
      <div className="print-actions">
        <button type="button" disabled={mine?.state === 'saving' || assembly.instances.length === 0 || Boolean(blockedBy)} aria-describedby={blockedBy} onClick={() => void save()}>{verb} STEP</button>
      </div>
      <p className="study-reason">One STEP file in millimetres: the exact solid of every component, named as it is here and standing where it stands. It opens in any CAD tool.</p>
      <div role="status">
        {mine?.state === 'saving' && <p className="print-working">Building the assembly…</p>}
        {mine?.state === 'saved' && <>
          <p className="study-reason">{mine.file.parts} {mine.file.parts === 1 ? 'component is' : 'components are'} in {mine.file.name}.</p>
          {mine.file.left.length > 0 && <p className="study-problem">Left out, as they could not be built: {mine.file.left.map(item => `${item.name} (${item.message})`).join('; ')}</p>}
        </>}
      </div>
      {mine?.state === 'failed' && <p className="study-problem" role="alert">{mine.message}</p>}
    </div>
  </section>;
}
