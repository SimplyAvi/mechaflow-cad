import { CarFront } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import materials from '../../schema/materials.json';
import { useUnits } from '../units/UnitsContext';
import { chooseProcess, processChoiceOf } from '../fabrication/userChoice';
import { editDocument } from './documentFile';
import { densityOf, materialOptions, partWeight } from './massProperties';
import type { Rebuilt } from './partSolid';
import { WeightValue, WeightWorking, weightNote } from './WeightFigure';
import { isBought, isPrintSetup, isStandardPart, type PartDocument, type ProcessId } from './documents';
import { fabricationLabel } from '../fabrication/label';
import { printMaterialProblem, printProcesses, printsWith } from './printing';
import { processes, processIds } from './processRules';
import type { Documents } from './useDocuments';
import { saveState } from './useDocuments';
import { statusText, type PartSize } from '../print/printerFit';

const kindName = { part: 'Part', assembly: 'Assembly' } as const;

/** The car lab's tab beside the documents': whether it is the one shown, and what pressing it, a document's tab or its close does. */
export interface LabTab { shown: boolean; onShow: () => void; onHide: () => void; onClose: () => void }

export function DocumentTabs({ documents, locked = false, onClose, lab = null }: { documents: Documents; locked?: boolean; onClose: (id: string) => void; lab?: LabTab | null }) {
  const { tabs, active } = documents;
  // Switching or closing mid-sketch would drop the drawing.
  const busy = documents.busy || locked;
  const current = useRef<HTMLLIElement>(null);
  // While the car lab's tab is shown, no document's tab is the current one.
  const shown = lab?.shown ? null : active;
  const activeId = lab?.shown ? 'car-lab' : active?.file.document.id;
  // The strip scrolls on narrow screens; the active tab must stay in sight.
  useEffect(() => { current.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [activeId]);
  return <nav className="document-tabs" aria-label="Open documents">
    {/* Named so the strip of documents is not taken for the design tree below it. */}
    <span className="document-tabs-label" aria-hidden="true">Open</span>
    {!tabs.length && !lab && <span className="document-tabs-empty">No document open</span>}
    <ul>
      {tabs.map(tab => {
        const { id, name, kind } = tab.file.document, state = saveState(tab);
        return <li key={id} ref={tab === shown ? current : undefined} className={tab === shown ? 'is-active' : ''}>
          <button type="button" className="document-tab" aria-current={tab === shown ? 'page' : undefined} disabled={busy}
            onClick={() => { documents.activate(id); lab?.onHide(); }}>
            <span className={`kind-glyph kind-${kind}`} aria-hidden="true" />
            <span className="document-tab-name">{name}</span>
            <span className="sr-only">, {kindName[kind]}{state === 'Saved' ? '' : `, ${state.toLowerCase()}`}</span>
            {state !== 'Saved' && <span className="dirty-dot" aria-hidden="true" title={state} />}
          </button>
          <button type="button" className="document-close" aria-label={`Close ${name}`} disabled={busy} onClick={() => onClose(id)}>×</button>
        </li>;
      })}
      {lab && <li ref={lab.shown ? current : undefined} className={lab.shown ? 'is-active' : ''}>
        <button type="button" className="document-tab" aria-current={lab.shown ? 'page' : undefined} disabled={busy} onClick={lab.onShow}>
          <CarFront className="lab-glyph" size={14} aria-hidden="true" />
          <span className="document-tab-name">Car lab</span>
        </button>
        <button type="button" className="document-close" aria-label="Close Car lab" disabled={busy} onClick={lab.onClose}>×</button>
      </li>}
    </ul>
  </nav>;
}

export function OpenDialog({ documents, dialog }: { documents: Documents; dialog: RefObject<HTMLDialogElement | null> }) {
  const input = useRef<HTMLInputElement>(null);
  const done = () => dialog.current?.close();
  const stored = [...documents.savedDocuments].sort((a, b) => a.file.document.name.localeCompare(b.file.document.name, 'en', { numeric: true }));
  return <dialog ref={dialog} className="precision-dialog" aria-labelledby="open-title">
    <h2 id="open-title">Open a document</h2>
    <h3>Saved in this project</h3>
    {documents.storage === 'unavailable' ? <p>Saved documents are unavailable. You can still open a file.</p>
      : !stored.length ? <p>Nothing saved yet.</p>
        : <ul className="saved-list">
          {stored.map(({ file: { document } }) => <li key={document.id}>
            <button type="button" onClick={() => { done(); void documents.openSaved(document.id); }}>
              <span className={`kind-glyph kind-${document.kind}`} aria-hidden="true" />
              <span className="saved-name">{document.name}</span>
              <span className="saved-meta">{kindName[document.kind]} · revision {document.revision}</span>
            </button>
          </li>)}
        </ul>}
    <input ref={input} type="file" name="document-file" hidden accept=".mfpart.json,.mfassembly.json,.json" aria-label="Document file"
      onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) { done(); void documents.openFile(file); }
      }} />
    <div className="dialog-actions">
      <button type="button" className="primary" onClick={() => input.current?.click()}>Open a file…</button>
      {window.mechaflowProject && <button type="button" onClick={() => { done(); void documents.openDevice(); }}>Open from device…</button>}
      <button type="button" onClick={() => { done(); documents.openSample(); }}>Sample assembly</button>
      <button type="button" className="dialog-cancel" onClick={done}>Cancel</button>
    </div>
  </dialog>;
}

export function DiscardDialog({ name, dialog, onDiscard }: { name: string; dialog: RefObject<HTMLDialogElement | null>; onDiscard: () => void }) {
  return <dialog ref={dialog} className="precision-dialog" aria-labelledby="discard-title">
    <h2 id="discard-title">Close without saving?</h2>
    <p>{name} has changes that are not saved. Closing discards them.</p>
    <div className="dialog-actions">
      <button type="button" className="primary" onClick={() => dialog.current?.close()}>Keep open</button>
      <button type="button" onClick={() => { dialog.current?.close(); onDiscard(); }}>Discard changes</button>
    </div>
  </dialog>;
}

/** What a material that is only ever printed or etched leaves unsaid. */
function implied(part: PartDocument): string | null {
  const processes = materials.find(item => item.materialId === part.material?.materialId)?.processes ?? [];
  if (!processes.length) return null;
  if (processes.every(process => process === 'pcb_fabrication')) return 'This material is only made as a circuit board, so its label reads PCB.';
  return processes.every(process => process.startsWith('additive_')) ? 'This material is usually 3D printed. That does not decide the process.' : null;
}

function PartMaterial({ part, documents, size, setupOpen, onProcessSetup, printOpen, onPrintFile, onRecommend, awaitingAnalysis, rebuilt }: {
  awaitingAnalysis: boolean;
  rebuilt?: Rebuilt;
  part: PartDocument; documents: Documents; size?: PartSize | null; setupOpen: boolean; onProcessSetup: () => void; printOpen: boolean; onPrintFile: () => void;
  onRecommend?: (part: PartDocument) => void;
}) {
  const adviceNote = useId();
  const units = useUnits();
  const bought = isBought(part);
  const waiting = awaitingAnalysis && !bought;
  const choice = processChoiceOf(part);
  const current = part.material?.materialId ?? '';
  const known = materialOptions.some(item => item.materialId === current);
  const weight = partWeight(part, rebuilt);
  const [weighProblem, setWeighProblem] = useState('');
  const weighId = useId();
  const choose = (materialId: string) => {
    const found = materialOptions.find(item => item.materialId === materialId);
    documents.apply(editDocument(part, draft => { draft.material = found ? { materialId, name: found.name } : null; }), 'Set material');
  };
  const process = part.manufacturing?.process;
  const printed = isPrintSetup(part.manufacturing) ? part.manufacturing.process : null;
  const unprintable = printMaterialProblem(part);
  const options = (items: typeof materialOptions) => items.map(item => <option key={item.materialId} value={item.materialId}>{item.name}</option>);
  return <div className="document-material">
    <label>Material
      <select name="material" value={current} disabled={documents.busy} onChange={event => choose(event.target.value)}>
        <option value="">Not set</option>
        {current && !known && <option value={current}>{part.material!.name} (density unknown)</option>}
        {printed ? <>
          <optgroup label={`Prints with ${printProcesses[printed].shortName}`}>{options(materialOptions.filter(item => printsWith(item.materialId, printed)))}</optgroup>
          <optgroup label="Other materials">{options(materialOptions.filter(item => !printsWith(item.materialId, printed)))}</optgroup>
        </> : options(materialOptions)}
      </select>
    </label>
    {!isStandardPart(part) && part.body && <div className="document-weight" role="group" aria-label="Weight">
      <p className="document-weight-line"><span>Weight</span><span>{weight ? <WeightValue weight={weight} units={units} />
        : densityOf(part) === null ? 'Unknown. Choose a material.' : 'Not built yet'}</span></p>
      {weight && <p className="document-process-note">{weight.basis === 'solid' && !part.manufacturing ? 'Counted solid until you say how it is made.' : weightNote(weight, units)}</p>}
      {weight && <WeightWorking weight={weight} units={units} />}
      <label>{units.system === 'us' ? 'Measured weight (oz)' : 'Measured weight (g)'}
        <input key={`${part.versionId}:${part.measuredMassKg ?? ''}:${units.system}`} name="measured-weight" inputMode="decimal" autoComplete="off" disabled={documents.busy}
          defaultValue={part.measuredMassKg === undefined ? '' : units.value('mass', part.measuredMassKg, units.system === 'us' ? 'oz' : 'g')}
          placeholder="Weigh the real part" aria-describedby={`${weighId}-hint`} aria-invalid={Boolean(weighProblem)}
          onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { event.currentTarget.value = part.measuredMassKg === undefined ? '' : units.value('mass', part.measuredMassKg, units.system === 'us' ? 'oz' : 'g'); setWeighProblem(''); event.currentTarget.blur(); } }}
          onBlur={event => {
            const typed = event.target.value.trim();
            if (!typed) { setWeighProblem(''); if (part.measuredMassKg !== undefined) documents.apply(editDocument(part, draft => { delete draft.measuredMassKg; }), 'Clear measured weight'); return; }
            const read = units.read('mass', typed, part.measuredMassKg, { unit: units.system === 'us' ? 'oz' : 'g' });
            if (!read.ok) { setWeighProblem(read.reason); return; }
            if (!(read.value > 0) || read.value > 1e6) { setWeighProblem('A measured weight is more than zero and under 1,000,000 kg.'); return; }
            setWeighProblem('');
            if (read.value !== part.measuredMassKg) documents.apply(editDocument(part, draft => { draft.measuredMassKg = read.value; }), 'Set measured weight', `${part.name} weighs ${units.text('mass', read.value, { digits: 4 })}, as you measured it.`);
          }} />
      </label>
      {weighProblem ? <p className="document-material-problem" role="alert">{weighProblem}</p>
        : <span id={`${weighId}-hint`} className="sr-only">What you read off a scale replaces the estimate. Leave it empty to use the estimate.</span>}
    </div>}
    {unprintable && <p className="document-material-problem" role="alert">{unprintable}</p>}
    {part.source.kind === 'custom' && !bought && <label>Manufacturing process
      <select name="process" value={process ?? ''} disabled={documents.busy} onChange={event => {
        const next = (event.target.value || null) as ProcessId | null;
        documents.apply(chooseProcess(part, next), 'Set manufacturing process');
      }}>
        <option value="">Not decided</option>
        {processIds.map(id => <option key={id} value={id}>{processes[id].name}</option>)}
      </select>
    </label>}
    {part.source.kind === 'custom' && process && choice?.process === process
      && <p className="document-process-note">Your choice, from {choice.from}.</p>}
    {part.source.kind === 'custom' && !bought && !process && implied(part) && <p className="document-process-note">{implied(part)}</p>}
    {printed && size?.check && <p className={`document-size is-${size.check.status}`}>
      Printer size: {statusText(size.check).toLowerCase()}{size.source === 'generic' && !size.printers.length ? '. Checked against a generic printer; add yours in print setup.' : ` on ${size.printer.name}`}
    </p>}
    {process && <button type="button" className="document-print" aria-expanded={setupOpen} onClick={onProcessSetup}>{printed ? 'Print setup and checks' : 'Process setup and checks'}</button>}
    {part.body && !isStandardPart(part) && <button type="button" className="document-print" aria-expanded={printOpen} onClick={onPrintFile}>Export STL or 3MF</button>}
    {!bought && <>
      {(process || part.fabrication) && <p className="document-label">Label <code>{fabricationLabel(part).code}</code></p>}
      {part.material && <button type="button" className="document-print" disabled={documents.busy || !onRecommend || waiting}
        aria-describedby={waiting ? adviceNote : undefined} onClick={() => onRecommend?.(part)}>Recommend fabrication</button>}
      {part.material && waiting && part.source.kind === 'custom'
        && <p id={adviceNote} className="document-process-note">Recommended after analysis. Solve a study of this part first, or choose the process above.</p>}
    </>}
  </div>;
}

/** Identity and saved state of the active document, with its editable properties. */
export function DocumentCard({ documents, home, size, setupOpen, onProcessSetup, printOpen, onPrintFile, onRecommend, awaitingAnalysis = false, rebuilt, partRollup }: {
  /** What the design says about the open part, read-only, shown under its own properties. */
  partRollup?: ReactNode;
  /** The kernel's solid for a part with cuts and holes, which its weight waits for. */
  rebuilt?: Rebuilt;
  /** The open part has no process and no solved study to recommend one from. */
  awaitingAnalysis?: boolean;
  /** How the open printed part sits on the printers, once checked. */
  size?: PartSize | null;
  documents: Documents;
  /** Absent while a sketch is in progress. */
  onRecommend?: (part: PartDocument) => void;
  setupOpen: boolean;
  /** Show or hide the process setup of the open part. */
  onProcessSetup: () => void;
  printOpen: boolean;
  /** Show or hide the files made of the open part for printing. */
  onPrintFile: () => void;
  /** The design whose tree holds the active part. */
  home?: { design: string; onBack: () => void };
}) {
  const tab = documents.active;
  if (!tab) return null;
  const { id, name, kind, revision } = tab.file.document, state = saveState(tab);
  return <section className="precision-document" data-workspace-overlay="true" aria-label="Active document">
    <p className="document-kind">{kind === 'part' ? 'Isolated part' : 'Assembly'} · revision {revision}</p>
    <label>
      <span className="sr-only">Document name</span>
      <input key={`${id}:${name}`} name="document-name" defaultValue={name} maxLength={120} disabled={documents.busy}
        onBlur={event => { documents.rename(event.target.value); if (!event.target.value.trim()) event.target.value = name; }}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.value = name; event.currentTarget.blur(); }
        }} />
    </label>
    {tab.file.document.kind === 'part' && <PartMaterial part={tab.file.document} documents={documents} size={size} setupOpen={setupOpen} onProcessSetup={onProcessSetup} printOpen={printOpen} onPrintFile={onPrintFile} onRecommend={onRecommend} awaitingAnalysis={awaitingAnalysis} rebuilt={rebuilt} />}
    {tab.file.document.kind === 'part' && partRollup}
    <p className={`document-state${state === 'Saved' ? '' : ' is-unsaved'}`}>{state}</p>
    {home && <div className="document-home">
      <p>Part of {home.design}</p>
      <button type="button" disabled={documents.busy} onClick={home.onBack}>Back to design</button>
    </div>}
  </section>;
}
