/* Whether the part fits the printers the user has, and, where it does not, what can be
 * done and what each way costs. Also where one piece is required of the part. */

import { useUnits } from '../units/UnitsContext';
import { effectiveLengthUnit } from '../units/units';
import type { CadDocument, MachineProfile, PartDocument, PrintProcess, Study } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import type { Mesh } from '../precision/printChecks';
import type { ProjectDirectory } from '../precision/projectDirectory';
import { useShops } from '../shops/useShops';
import type { StudyFaces } from '../solver/spec';
import { onePieceNeed, shopsThatTake, sizeOptions, type SolvedStudy } from './oversize';
import { excessText, processName, sizeInText, statusText, type PartSize } from './printerFit';

export interface SizeContext {
  /** The documents of the project, whose studies may load this part. */
  documents: () => CadDocument[];
  facesOf: (part: PartDocument) => StudyFaces;
  solved: (documentId: string, study: Study) => SolvedStudy | undefined;
  shared: (() => ProjectDirectory) | null;
}

export function PrinterSize({ part, size, mesh, buildDirection, process, context, locked, printersStatus, onAddPrinter, onSourcing, onOnePiece }: {
  part: PartDocument;
  size: PartSize;
  mesh: Mesh;
  buildDirection: Vec3;
  process: PrintProcess;
  context: SizeContext;
  locked: boolean;
  /** Whether the user's saved printers have been read, and can be added to. */
  printersStatus: 'loading' | 'ready' | 'unavailable';
  onAddPrinter: () => void;
  onSourcing: () => void;
  /** Set or clear the requirement of one piece. */
  onOnePiece: (required: { reason: string } | null) => void;
}) {
  const units = useUnits();
  const { check, printer, printers, source } = size;
  const length = effectiveLengthUnit(units.system, part.units);
  const own = printers.length > 0, ofProcess = printers.some(item => item.printer.process === process);
  const state = !check ? 'unknown' : check.status, keeps = printersStatus === 'ready';

  return <section className="printer-size" aria-label="Printer size">
    <h3>Printer size</h3>
    <p className={`size-verdict is-${state}`} role="status">
      <strong>{units.prose(statusText(check))}</strong> on {printer.name}{source === 'generic' && ', an assumed common size'}
    </p>
    {check && <dl className="study-facts size-facts">
      <div><dt>{check.status === 'rotated' ? 'Part, as it fits' : 'Part'}</dt><dd>{sizeInText(check.sizeMm, length)}</dd></div>
      <div><dt>Build volume</dt><dd>{sizeInText(check.volumeMm, length)}</dd></div>
    </dl>}
    {check?.status === 'rotated' && <p className="study-reason">{check.restand
      ? units.prose(`It fits ${check.how}. Choose that way under Which way up.`)
      : units.prose(`It fits ${check.how}; the print file is turned that way for you.`)}</p>}
    {check && check.excess.length > 0 && <ul className="size-excess" aria-label="Sides that exceed the printer">
      {check.excess.map(item => <li key={item.axis}>{units.prose(excessText(item))}</li>)}
    </ul>}

    {printersStatus === 'loading' ? <p className="study-reason">Reading your printers…</p>
      : printersStatus === 'unavailable' ? <p className="study-problem">Your printers cannot be read or saved here, so this is not checked against them.</p>
      : !own ? <div className="size-none">
      <p>You have not added a printer, so this is not checked against what you really have.</p>
      <button type="button" disabled={!keeps} onClick={onAddPrinter}>Add your printer</button>
    </div> : <>
      {!ofProcess && <p className="study-problem">None of your printers is an {processName(process)} printer.</p>}
      <ul className="size-printers" aria-label="Your printers">
        {printers.map(({ printer: mine, check: fit }) => <li key={mine.id} className={`is-${fit?.status ?? 'unknown'}`}>
          <span>{mine.name}{mine.process !== process && ` (${processName(mine.process as PrintProcess)})`}</span>
          <span>{units.prose(statusText(fit))}{fit?.status === 'rotated' && `: ${fit.how}`}{fit?.status === 'no' && `: ${fit.excess.map(item => item.axis).join(', ')} too long`}</span>
        </li>)}
      </ul>
      <button type="button" className="profiles-open" disabled={!keeps} onClick={onAddPrinter}>Add another printer</button>
    </>}

    {check?.status === 'no' && <Options size={size} mesh={mesh} buildDirection={buildDirection} part={part} context={context} onSourcing={onSourcing} />}

    <div className="size-one-piece">
      <label><input type="checkbox" name="one-piece" checked={Boolean(part.onePiece)} disabled={locked}
        onChange={event => onOnePiece(event.target.checked ? { reason: '' } : null)} /> Must be made in one piece</label>
      {part.onePiece && <label>Why (stiffness, strength, sealing)
        <input key={part.onePiece.reason} name="one-piece-reason" defaultValue={part.onePiece.reason} maxLength={500} disabled={locked} autoComplete="off"
          onBlur={event => { const reason = event.target.value.trim(); if (reason !== part.onePiece!.reason) onOnePiece({ reason }); }}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} />
      </label>}
    </div>
  </section>;
}

/** Read only when a part is too large, so the shop directory is read only then. */
function Options({ size, mesh, buildDirection, part, context, onSourcing }: {
  size: PartSize; mesh: Mesh; buildDirection: Vec3; part: PartDocument; context: SizeContext; onSourcing: () => void;
}) {
  const units = useUnits();
  const shops = useShops(context.shared);
  const need = onePieceNeed(part, context.documents(), context.facesOf, context.solved);
  const takes: MachineProfile[] = size.printers.filter(item => item.check && item.check.status !== 'no' && item.printer.id !== size.printer.id)
    .map(item => item.printer.process === part.manufacturing!.process ? item.printer : { ...item.printer, name: `${item.printer.name} (${processName(item.printer.process as PrintProcess)})` });
  const options = sizeOptions({
    check: size.check!, need, printers: takes,
    shops: shops.status === 'ready' ? { total: shops.shops.length, fitting: shopsThatTake(shops.shops, mesh, buildDirection) } : null,
  });
  return <>
    <h4 className="size-options-title">What you can do</h4>
    <ul className="size-options" aria-label="What you can do">
      {options.map(option => <li key={option.id} className={option.ruledOut ? 'is-ruled-out' : undefined}>
        <h5>{units.prose(option.title)}</h5>
        <p>{units.prose(option.detail)}</p>
        {option.id === 'process' && <button type="button" onClick={onSourcing}>Open Sourcing</button>}
      </li>)}
    </ul>
  </>;
}
