import { useEffect, useMemo, useRef, useState } from 'react';
import { useUnits } from '../units/UnitsContext';
import { orientationsFor } from '../print/orientation';
import { OrientationList } from '../print/OrientationList';
import { PrinterSize, type SizeContext } from '../print/PrinterSize';
import { editDocument } from './documentFile';
import { canonicalJson, isMoldSetup, isPrintSetup, isStandardPart, type MachineProfile, type ManufacturingSetup, type PartDocument, type PrintSetup } from './documents';
import { FindingList } from './FindingList';
import type { Finding } from './findings';
import type { Vec3 } from './model';
import {
  axisDirections, directionText, estimatePrint, hoursText, infillChoices, layerChoices, printMaterial, printMaterialProblem,
  printProcesses, sameDirection, setMachine, setSetup, usdText,
} from './printing';
import { PrintStrength } from './PrintStrength';
import { defaultProfile, machineFor, moldRules, processes } from './processRules';
import { useChecks } from './useChecks';
import type { Documents } from './useDocuments';
import type { MachineProfiles } from './useMachineProfiles';
import type { Modeling } from './useModeling';

/* How one part is to be made: the machine or material it is checked for, which way the
 * process works on it, and what the rules say. A print also gets a rough time and cost. */

type Family = 'print' | 'cnc-milling' | 'sheet-metal' | 'mold';
const familyOf = (setup: ManufacturingSetup): Family => isPrintSetup(setup) ? 'print' : isMoldSetup(setup) ? 'mold' : setup.process;
const wording: Record<Family, { title: string; direction: string; along: string; flat: string; caveat: string }> = {
  print: { title: '3D print', direction: 'Build direction', along: ' up', flat: 'on the bed', caveat: 'A clean result does not promise a good print.' },
  'cnc-milling': { title: 'Machining', direction: 'Tool direction', along: '', flat: 'on the table', caveat: 'Tool access to pockets and undercuts is not checked.' },
  'sheet-metal': { title: 'Sheet metal', direction: 'Sheet direction', along: '', flat: 'laid flat', caveat: 'Bends are not modeled, so the part is read as a flat blank.' },
  mold: { title: 'Mold', direction: 'Pull direction', along: '', flat: 'on the parting line', caveat: 'Undercuts, gates and risers are not checked.' },
};
export const setupTitle = (part: PartDocument): string => `${wording[familyOf(part.manufacturing!)].title} of ${part.name}`;

export function ProcessPanel({ modeling, documents, part, profiles, locked, context, onEditProfiles, onAddPrinter, onSourcing, onPrintFile, onClose }: {
  modeling: Modeling;
  documents: Documents;
  part: PartDocument;
  profiles: MachineProfiles;
  /** A sketch is in progress, so the document cannot change. */
  locked: boolean;
  /** What the printer size section reads beyond the part. */
  context: SizeContext;
  onEditProfiles: () => void;
  onAddPrinter: () => void;
  onSourcing: () => void;
  onPrintFile: () => void;
  onClose: () => void;
}) {
  const units = useUnits();
  const setup = part.manufacturing!, family = familyOf(setup), words = wording[family];
  const panel = useRef<HTMLElement>(null);
  const [problem, setProblem] = useState('');
  // Opened by a button elsewhere, so focus follows it in.
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  const { faces, known } = modeling.facesOf(part);
  const broken = 'problem' in known ? known.problem : '';
  const checked = useChecks([part], modeling.assembling.rebuilt, profiles.own).get(part.versionId)!;
  /** The part as checked, on the printer picked from the user's own where none is chosen. */
  const printed = checked.state === 'checked' ? checked.part : part;
  const size = checked.state === 'checked' ? checked.size : null;
  const estimate = checked.state === 'checked' && isPrintSetup(setup) ? estimatePrint(printed, checked.solid) : null;
  const material = printMaterial(part);

  const apply = (next: PartDocument, label: string) => {
    try {
      documents.apply(next, label);
      setProblem('');
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const change = (next: ManufacturingSetup, label: string) => apply(setSetup(part, next), label);

  /** Flat faces that lie along no axis can set the direction too. */
  const angled = faces.flatMap(face => {
    if (!face.item.normal) return [];
    const up = face.item.normal.map(value => -value + 0) as unknown as Vec3;
    return axisDirections.some(axis => sameDirection(axis.unit, up)) ? [] : [{ name: `${face.label} ${words.flat}`, unit: up }];
  });
  const ways = [...axisDirections.map(axis => ({ name: `${axis.name}${words.along}${axis.name === '+Z' ? ' (as modeled)' : ''}`, unit: axis.unit })), ...angled];
  const way = ways.findIndex(item => sameDirection(item.unit, setup.buildDirection));
  // Comparing ways casts over the whole mesh, so only when the solid or the setup changes.
  const solid = checked.state === 'checked' ? checked.solid : null;
  const compared = useMemo(
    () => solid ? orientationsFor(printed, solid, ways.map(item => ({ name: item.name, unit: item.unit }))) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the ways follow from the solid.
    [solid, part.versionId, faces.length, size],
  );

  const show = (finding: Finding) => {
    const solid = part.body?.id;
    if (solid) modeling.select({ kind: 'solid', id: solid, element: finding.faces[0] });
  };

  let machines = null, stale = null;
  if (!isMoldSetup(setup)) {
    const generic = defaultProfile(setup.process), chosen = setup.machine;
    const offered = profiles.all.filter(item => item.process === setup.process && item.id !== generic.id);
    const current = chosen && offered.find(item => item.id === chosen.id);
    const mine = offered.filter(item => profiles.own.some(own => own.id === item.id));
    const picking = family === 'print' && !chosen && size?.source === 'yours';
    // With printers of your own picked automatically, the generic one can still be asked for.
    const generics = family === 'print' && mine.length > 0;
    const listed = !chosen || current || (generics && chosen.id === generic.id);
    const option = (item: MachineProfile) => <option key={item.id} value={item.id}>{item.name}</option>;
    machines = <label>{family === 'print' ? 'Printer' : 'Machine or shop'}
      <select name="machine-profile" value={chosen?.id ?? ''} disabled={locked}
        onChange={event => apply(setMachine(part, event.target.value === generic.id ? generic : offered.find(item => item.id === event.target.value) ?? null), 'Set machine profile')}>
        <option value="">{picking ? `Best of yours: ${size.printer.name}` : mine.length && family === 'print' ? 'Best of yours' : generic.name}</option>
        {!listed && <option value={chosen!.id}>{chosen!.name} (kept in this part)</option>}
        {mine.length > 0 ? <>
          <optgroup label="Yours">{mine.map(option)}</optgroup>
          <optgroup label="Built in">{generics && option(generic)}{offered.filter(item => !mine.includes(item)).map(option)}</optgroup>
        </> : offered.map(option)}
      </select>
    </label>;
    if (current && canonicalJson(current) !== canonicalJson(chosen)) {
      stale = <p className="study-problem">This part keeps the limits {chosen.name} had when it was chosen. The profile has changed since.
        <button type="button" disabled={locked} onClick={() => apply(setMachine(part, current), 'Update machine profile')}>Use the current limits</button></p>;
    }
  }
  const molding = isMoldSetup(setup) ? moldRules(setup.process) : null;

  const title = setupTitle(part);
  return <section ref={panel} className="precision-queue study-panel process-panel" aria-label={title} tabIndex={-1}>
    <div className="queue-heading">
      <h2>{title}</h2>
      <button type="button" className="panel-close" aria-label={family === 'print' ? 'Close print setup' : 'Close process setup'} onClick={onClose}>×</button>
    </div>
    <div className="study-body">
      <form className="study-form" aria-label={family === 'print' ? 'Print setup' : 'Process setup'} onSubmit={event => event.preventDefault()}>
        <p className="print-process">{processes[setup.process].name}</p>
        {machines}
        {machines && <button type="button" className="profiles-open" onClick={onEditProfiles}>Printer and machine profiles</button>}
        {molding && 'feedstock' in setup && <label>{molding.feedstockLabel}
          <select name="feedstock" value={setup.feedstock} disabled={locked}
            onChange={event => change({ ...setup, feedstock: event.target.value }, 'Set feedstock')}>
            {!molding.feedstocks.some(item => item.id === setup.feedstock) && <option value={setup.feedstock}>{setup.feedstock}</option>}
            {molding.feedstocks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        <label>{words.direction}
          <select name="build-direction" value={way} disabled={locked}
            onChange={event => change({ ...setup, buildDirection: ways[Number(event.target.value)].unit }, family === 'print' ? 'Turn print' : 'Set direction')}>
            {way < 0 && <option value={-1}>As set: {directionText(setup.buildDirection)}{words.along}</option>}
            {ways.map((item, index) => <option key={item.name} value={index}>{item.name}</option>)}
          </select>
        </label>
        {isPrintSetup(setup) && <div className="study-pair">
          <label>Layer height
            <select name="layer-height" value={setup.layerHeightMm} disabled={locked}
              onChange={event => change({ ...setup, layerHeightMm: Number(event.target.value) }, 'Set layer height')}>
              {!layerChoices(printed.manufacturing as PrintSetup).includes(setup.layerHeightMm) && <option value={setup.layerHeightMm}>{units.text('length', setup.layerHeightMm)}</option>}
              {layerChoices(printed.manufacturing as PrintSetup).map(value => <option key={value} value={value}>{units.text('length', value)}</option>)}
            </select>
          </label>
          {setup.process === 'fdm' && <label>Infill
            <select name="infill" value={setup.infillPercent} disabled={locked}
              onChange={event => change({ ...setup, infillPercent: Number(event.target.value) }, 'Set infill')}>
              {!infillChoices.includes(setup.infillPercent) && <option value={setup.infillPercent}>{setup.infillPercent}%</option>}
              {infillChoices.map(value => <option key={value} value={value}>{value}%</option>)}
            </select>
          </label>}
        </div>}
      </form>
      {stale}
      {problem && <p className="study-problem" role="alert">{problem}</p>}

      {checked.state === 'checked' && size && isPrintSetup(setup) && <PrinterSize part={part} size={size} mesh={checked.solid.mesh}
        buildDirection={setup.buildDirection} process={setup.process} context={context} locked={locked} printersStatus={profiles.status}
        onAddPrinter={onAddPrinter} onSourcing={onSourcing}
        onOnePiece={onePiece => apply(editDocument(part, draft => {
          if (onePiece) draft.onePiece = onePiece;
          else delete draft.onePiece;
        }), onePiece ? 'Require one piece' : 'Allow pieces')} />}

      <h3>{family === 'print' ? 'Printability' : 'Manufacturability'}</h3>
      {checked.state === 'building' ? <p className="study-empty" role="status">{broken || 'Checking the solid…'}</p>
        : checked.state === 'problem' ? <p className="study-empty">{units.prose(checked.problem)}</p>
          : <>
            {broken && <p className="study-problem">{broken}</p>}
            <FindingList findings={checked.findings} label={family === 'print' ? 'Printability checks' : 'Process checks'} onShow={show} />
            <p className="study-reason">Sampled from the display mesh against the limits shown. {words.caveat}</p>
          </>}

      {isPrintSetup(setup) && <>
        {compared.length > 0 && <>
          <h3>Which way up</h3>
          <OrientationList options={compared} needsSupport={machineFor(printed.manufacturing as PrintSetup).limits.maxOverhangDeg?.value !== null} locked={locked}
            onUse={buildDirection => change({ ...setup, buildDirection }, 'Turn print')} />
        </>}
        {!isStandardPart(part) && <div className="print-actions">
          <button type="button" onClick={onPrintFile}>Export and slice</button>
        </div>}
        {checked.state === 'checked' && <section aria-label="Print estimate">
          <h3>Estimate, not a quote</h3>
          {!estimate ? <p className="study-empty">No estimate: it does not fit {size?.printer.name ?? 'the printer'} this way up.</p> : <>
            <dl className="study-facts print-ranges">
              <div><dt>Print time</dt><dd>{hoursText(estimate.hours[0])} to {hoursText(estimate.hours[1])}</dd></div>
              <div><dt>Material and machine</dt><dd>{estimate.usd ? `${usdText(estimate.usd[0])} to ${usdText(estimate.usd[1])}` : 'Unknown'}</dd></div>
            </dl>
            <h4 className="print-assumptions-title">Assumes</h4>
            <ul className="print-assumptions">{estimate.assumptions.map(item => <li key={item}>{units.prose(item)}</li>)}</ul>
          </>}
        </section>}

        <h3>Strength by direction</h3>
        {material ? <PrintStrength material={material} />
          : <p className="study-empty">{printMaterialProblem(part) ?? `Assign a ${printProcesses[setup.process].shortName} material to see its strength along and across the layers.`}</p>}
      </>}
    </div>
  </section>;
}
