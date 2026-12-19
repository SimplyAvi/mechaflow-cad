/* The bearing seat panel: the standard bearing, the flat face its bore goes into or the shaft its journal is
 * turned on, which ring turns, and whether it takes the loads stated on it. Sizes and fits come from the
 * cited tables; see docs/bearing-seats.md. */
import { useContext, useLayoutEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { faceKey } from '../kernel/references';
import { judgeBearingSeat } from '../library/bearingSeatCheck';
import { bearingSeatSize, bearingSeatSizes, seatFit, turnsLabels, type SeatFit } from '../library/bearingSeats';
import { partYield } from '../library/shaftCheck';
import { typedLength } from '../units/typedLength';
import { useUnits } from '../units/UnitsContext';
import { Asked, Stated, Verdict } from './CheckFields';
import type { BearingSeatCheck, BearingTurns } from './documents';
import type { FeatureDraft } from './featureDraft';
import { Field, keepClear, useFaces } from './FeatureDraftFields';
import { CenterFields, Depth } from './PlacementFields';
import { printMaterial } from './printing';
import { SafetyFactorContext } from './safetyFactorContext';
import { roundSurfaces } from './shaftSeat';
import { noHighlight } from './TopologyScene';
import { lengthText, type Modeling } from './useModeling';

type SeatDraft = Extract<FeatureDraft, { kind: 'bearing-seat' }>;

const microns = (mm: number) => `${mm > 0 ? '+' : ''}${Math.round(mm * 10000) / 10}`;
const fitText = ({ name, upperMm, lowerMm }: SeatFit) =>
  `${name} (${upperMm === -lowerMm ? `±${Math.round(upperMm * 10000) / 10}` : `${microns(upperMm)} / ${microns(lowerMm)}`} µm)`;

/** The face a bore goes into or the shaft a journal is turned on, chosen from a list. */
function PlaceChoice({ modeling, draft }: { modeling: Modeling; draft: SeatDraft }) {
  const { units, editor, part, topology, setPreview } = modeling;
  const labels = useFaces(modeling);
  const flat = labels.filter(face => face.item.surface === 'plane');
  const shafts = useMemo(() => topology && part ? roundSurfaces(topology, part).filter(item => !item.cylinder.internal) : [], [topology, part]);
  // A shaft is told by its diameter. Which face it is is said only where two are alike.
  const sizes = shafts.map(item => `Shaft ⌀ ${lengthText(item.cylinder.radiusMm * 2, units)} ${units}`);
  const named = (item: (typeof shafts)[number]) => labels.find(face => face.key === faceKey(item.face.ref))?.label;
  const round = shafts.map((item, i) => ({ key: item.key, face: item.face, label: sizes.indexOf(sizes[i]) === sizes.lastIndexOf(sizes[i]) ? sizes[i] : `${sizes[i]}, ${named(item)}` }));
  const chosen = draft.face ? faceKey(draft.face) : '';
  const listed = flat.some(face => face.key === chosen) || round.some(item => item.key === chosen);
  return <>
    <label className="panel-field">Where it goes
      <select value={listed ? chosen : ''} onBlur={() => setPreview(noHighlight)} onChange={event => {
        const found = flat.find(face => face.key === event.target.value)?.item ?? round.find(item => item.key === event.target.value)?.face;
        if (found) editor.chooseFace(found, undefined, topology);
      }}>
        <option value="" disabled>Choose a face or shaft</option>
        {flat.length > 0 && <optgroup label="Flat faces, for a bore">{flat.map(face => <option key={face.key} value={face.key}>{face.label}</option>)}</optgroup>}
        {round.length > 0 && <optgroup label="Shafts, for a journal">{round.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</optgroup>}
      </select>
    </label>
    <p className="panel-note">{draft.face && draft.seat === 'bore'
      ? 'Or click in the view. Drag it to move it, and click one or two edges to dimension its position from them.'
      : 'Or click in the view: a flat face takes a bore, a shaft a journal.'}</p>
  </>;
}

/** `verdictSlot` is where the verdict is shown: with the panel's buttons, which stay in view. */
export function BearingSeatFields({ modeling, draft, verdictSlot }: { modeling: Modeling; draft: SeatDraft; verdictSlot: HTMLElement | null }) {
  const { units, editor, part, previewSeat, previewProblem } = modeling;
  const shown = useUnits();
  const factor = useContext(SafetyFactorContext);
  const size = bearingSeatSize(draft.designation);
  const length = (mm: number) => `${lengthText(mm, units)} ${units}`;
  const own = part ? partYield(part) : undefined;
  const check = draft.seatCheck;
  const keep = (patch: Partial<BearingSeatCheck>) => {
    const next: BearingSeatCheck = { radialN: 0, axialN: 0, ...check, ...patch };
    if (next.strengthMpa === undefined) delete next.strengthMpa;
    editor.change({ seatCheck: next });
  };
  const result = size && previewSeat && draft.face ? judgeBearingSeat({ units: shown, factor, size, seat: previewSeat, check: check ?? undefined, own }) : undefined;
  // A verdict that grows the foot of the panel must not cover the load being typed.
  useLayoutEffect(() => { keepClear(document.activeElement); }, [result?.state, result?.why, result?.caution, verdictSlot]);
  const stated = Boolean(check?.radialN || check?.axialN);
  const bore = draft.seat === 'bore';
  const fit = size && seatFit(size, draft.seat, draft.rotating);
  const atMm = typedLength(draft.at, units);

  return <>
    <label className="panel-field">Bearing
      <select value={draft.designation} onChange={event => editor.change({ designation: event.target.value })}>
        {!size && <option value={draft.designation}>{draft.designation}, no sizes recorded</option>}
        {bearingSeatSizes.map(item => <option key={item.designation} value={item.designation}>{item.designation}: {lengthText(item.boreMm, units)} × {lengthText(item.outerMm, units)} × {lengthText(item.widthMm, units)} {units}</option>)}
      </select>
    </label>
    <PlaceChoice modeling={modeling} draft={draft} />
    <label className="panel-field">What turns under the load
      <select value={draft.rotating} onChange={event => editor.change({ rotating: event.target.value as BearingTurns })}>
        {(Object.keys(turnsLabels) as BearingTurns[]).map(turns => <option key={turns} value={turns}>{turnsLabels[turns]}</option>)}
      </select>
    </label>
    {size && fit && draft.face && <p className="panel-note">
      {bore
        ? `Bore ⌀ ${length(size.outerMm)} ${fitText(fit)}, ${length(size.widthMm)} deep, on a shoulder with a ⌀ ${length(size.housingShoulderMm)} bore through it.`
        : `Journal ⌀ ${length(size.boreMm)} ${fitText(fit)}, ${length(size.widthMm)} long, stopped by a shoulder up to ⌀ ${length(size.shaftShoulderMaxMm)}.`}
      {part && printMaterial(part) ? ' A print rarely holds these limits: print a test piece first.' : ''}
    </p>}
    {!bore && <>
      <Field label={`From the end (${units})`} value={draft.at} onChange={at => editor.change({ at })} />
      <label className="panel-check"><input type="checkbox" checked={draft.fromFarEnd} onChange={event => editor.change({ fromFarEnd: event.target.checked })} />Start from the other end</label>
      {previewProblem && <p className="panel-problem" role="status">{previewProblem}</p>}
      {atMm === 0 && draft.face && !previewProblem && <p className="panel-note">Leave room from the end to hold the bearing with a retaining ring.</p>}
    </>}
    {bore && draft.face && <>
      <CenterFields modeling={modeling} draft={draft} />
      <Depth modeling={modeling} draft={draft} from="The bore behind the shoulder, measured from the face." />
    </>}
    <Asked question="Will it hold?" open={stated}>
      <Stated label="Radial load" quantity="force" value={check?.radialN || undefined} placeholder="not stated" onChange={radialN => keep({ radialN: radialN ?? 0 })} />
      <Stated label="Axial load on the shoulder" quantity="force" value={check?.axialN || undefined} placeholder="not stated" onChange={axialN => keep({ axialN: axialN ?? 0 })} />
      <Stated label={`${bore ? 'Housing' : 'Shaft'} yield strength`} quantity="stress" value={check?.strengthMpa} placeholder={own ? `${shown.value('stress', own.mpa)} from material` : 'no material'} onChange={strengthMpa => keep({ strengthMpa })} />
    </Asked>
    {result ? verdictSlot && createPortal(<Verdict result={result} />, verdictSlot) : !stated && <p className="panel-note">State a load to check the bearing, its seat and its shoulder.</p>}
  </>;
}
