/* The keyway and retaining ring groove panels: the shaft or bore, the standard part by its size, where it
 * sits, and whether it takes the load stated across it. Sizes come from the standard's table by the
 * diameter; see docs/shafts.md. */
import { useContext, useMemo, useState, type ReactNode } from 'react';
import { faceKey } from '../kernel/references';
import { judgeKey, judgeRing, partYield, type Judgement } from '../library/shaftCheck';
import {
  bearingLengthMm, keyName, keyProblem, keySeat, keySteelIds, keySteels, keyStandardNames, keyStandards, keyYieldMpa, ringName, ringProblem, ringSize,
} from '../library/shaftStandards';
import { lengthFieldText, typedLength } from '../units/typedLength';
import { useUnits } from '../units/UnitsContext';
import type { Quantity } from '../units/units';
import type { KeyCheck, KeyForm, KeyStandard, KeySteel, RingCheck } from './documents';
import { draftGrooveAt, draftKeyLength, withKeyLength, type FeatureDraft } from './featureDraft';
import { Field, useFaces } from './FeatureDraftFields';
import { SafetyFactorContext } from './safetyFactorContext';
import { materialAlong, roundSurfaces, shaftFrame } from './shaftSeat';
import { noHighlight } from './TopologyScene';
import { lengthText, type Modeling } from './useModeling';

type KeywayDraft = Extract<FeatureDraft, { kind: 'keyway' }>;
type GrooveDraft = Extract<FeatureDraft, { kind: 'ring-groove' }>;

/** The round surfaces of the part, chosen from a list. */
function SurfaceChoice({ modeling, draft, label, outside }: { modeling: Modeling; draft: KeywayDraft | GrooveDraft; label: string; outside?: boolean }) {
  const { units, editor, part, topology, setPreview } = modeling;
  const faces = useFaces(modeling);
  const surfaces = useMemo(() => topology && part ? roundSurfaces(topology, part) : [], [topology, part]);
  const offered = surfaces.filter(item => !outside || !item.cylinder.internal);
  const chosen = offered.find(item => draft.face && item.key === faceKey(draft.face));
  // A shaft is told by its diameter. Which face it is is said only where two are alike.
  const sizes = offered.map(item => `${item.cylinder.internal ? 'Bore' : 'Shaft'} ⌀ ${lengthText(item.cylinder.radiusMm * 2, units)} ${units}`);
  const named = (item: (typeof offered)[number]) => faces.find(face => face.key === faceKey(item.face.ref))?.label;
  const options = offered.map((item, i) => ({ key: item.key, label: sizes.indexOf(sizes[i]) === sizes.lastIndexOf(sizes[i]) ? sizes[i] : `${sizes[i]}, ${named(item)}` }));
  return <>
    <label className="panel-field">{label}
      <select value={chosen?.key ?? ''} onBlur={() => setPreview(noHighlight)}
        onChange={event => { const found = offered.find(item => item.key === event.target.value); if (found) editor.chooseFace(found.face, undefined, topology); }}>
        <option value="" disabled>Choose a round face</option>
        {options.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
      </select>
    </label>
    <p className="panel-note">Or click a {outside ? 'shaft' : 'shaft or bore'} in the view.</p>
  </>;
}

/** The chosen surface and where it is from the chosen end, or undefined. */
function useSurface(modeling: Modeling, draft: KeywayDraft | GrooveDraft) {
  const { part, topology } = modeling;
  return useMemo(() => {
    const surface = topology && part && draft.face ? roundSurfaces(topology, part).find(item => item.key === faceKey(draft.face!)) : undefined;
    return surface && { ...surface, material: materialAlong(shaftFrame(surface.cylinder, draft.fromFarEnd), surface.pieces) };
  }, [topology, part, draft.face, draft.fromFarEnd]);
}

function EndChoice({ modeling, draft }: { modeling: Modeling; draft: KeywayDraft | GrooveDraft }) {
  return <label className="panel-check"><input type="checkbox" checked={draft.fromFarEnd} onChange={event => modeling.editor.change({ fromFarEnd: event.target.checked })} />Start from the other end</label>;
}

/** A typed value of the check, kept as typed. Blank is not stated. */
function Stated({ label, quantity, value, placeholder, onChange }: {
  label: string; quantity: Quantity; value: number | undefined; placeholder: string; onChange: (value: number | undefined) => void;
}) {
  const units = useUnits();
  const [text, setText] = useState(value ? units.value(quantity, value) : '');
  const read = text.trim() ? units.read(quantity, text, value) : null;
  const usable = (result: typeof read) => result?.ok && result.value > 0 && result.value <= 1e9 ? result.value : undefined;
  return <label className="panel-field">{label} ({units.unit(quantity)})
    <input value={text} inputMode="decimal" autoComplete="off" placeholder={placeholder} aria-invalid={read && usable(read) === undefined ? true : undefined}
      onChange={event => {
        setText(event.target.value);
        onChange(usable(event.target.value.trim() ? units.read(quantity, event.target.value, undefined) : null));
      }} />
  </label>;
}

/** The questions asked only when wanted: it opens itself where a load is already stated. */
function Asked({ question, open, children }: { question: string; open: boolean; children: ReactNode }) {
  const [asked, setAsked] = useState(open);
  return <details className="panel-shear" open={asked} onToggle={event => {
    const opened = event.currentTarget.open;
    if (opened && !asked) event.currentTarget.scrollIntoView?.({ block: 'nearest' });
    setAsked(opened);
  }}>
    <summary>{question}</summary>
    {children}
  </details>;
}

function Verdict({ result }: { result: Judgement | undefined }) {
  if (!result) return null;
  return <p className={result.state === 'fail' ? 'panel-problem' : 'panel-note'} role="status">
    {result.state === 'pass' ? 'Pass. ' : result.state === 'fail' ? 'Fail. ' : 'Not checked. '}{[result.why, result.caution].filter(Boolean).join(' ')}
  </p>;
}

export function KeywayFields({ modeling, draft }: { modeling: Modeling; draft: KeywayDraft }) {
  const { units, editor, part } = modeling;
  const shown = useUnits();
  const factor = useContext(SafetyFactorContext);
  const surface = useSurface(modeling, draft);
  const diameterMm = surface ? surface.cylinder.radiusMm * 2 : undefined;
  const internal = surface?.cylinder.internal ?? false;
  const seat = diameterMm === undefined ? undefined : keySeat(draft.keyStandard, diameterMm);
  const problem = diameterMm === undefined ? null : keyProblem(draft.keyStandard, diameterMm);
  const lengthMm = draftKeyLength(draft, units), atMm = typedLength(draft.at, units);
  const place = surface && lengthMm > 0 && (internal || atMm >= 0) ? { internal, atMm, material: surface.material } : undefined;
  const size = (mm: number) => `${lengthText(mm, units)} ${units}`;
  const own = part ? partYield(part) : undefined;
  const check = draft.keyCheck;
  const keep = (patch: Partial<KeyCheck>) => {
    const next: KeyCheck = { torqueNm: 0, ...check, ...patch };
    // A blank field is left out, not stored as nothing.
    for (const key of Object.keys(next) as (keyof KeyCheck)[]) if (next[key] === undefined) delete next[key];
    editor.change({ keyCheck: { ...next, torqueNm: next.torqueNm ?? 0 } });
  };
  const result = seat && place && diameterMm !== undefined && check ? judgeKey({
    units: shown, factor, diameterMm, ...place, check, own,
    reference: { component: 'key', standard: draft.keyStandard, form: draft.form, lengthMm, grade: draft.grade },
  }) : undefined;
  const stress = (mpa: number) => shown.text('stress', mpa);

  return <>
    <SurfaceChoice modeling={modeling} draft={draft} label="Shaft or bore" />
    <div className="panel-pair">
      <label className="panel-field">Key standard
        <select value={draft.keyStandard} onChange={event => {
          const next = { ...draft, keyStandard: event.target.value as KeyStandard, length: '' };
          editor.change({ keyStandard: next.keyStandard, length: surface ? withKeyLength(next, surface, units).length : draft.length });
        }}>
          {keyStandards.map(standard => <option key={standard} value={standard}>{keyStandardNames[standard]}</option>)}
        </select>
      </label>
      <label className="panel-field">Key ends
        <select value={draft.form} onChange={event => editor.change({ form: event.target.value as KeyForm })}>
          <option value="A">A, rounded</option>
          <option value="B">B, square</option>
        </select>
      </label>
    </div>
    {problem && <p className="panel-problem">{problem}</p>}
    <label className="panel-field">Key length ({units})
      <input inputMode="decimal" value={draft.length} list={seat?.lengthsMm ? 'key-lengths' : undefined} onChange={event => editor.change({ length: event.target.value })} />
      {seat?.lengthsMm && <datalist id="key-lengths">{seat.lengthsMm.map(length => <option key={length} value={lengthFieldText(length, units)} />)}</datalist>}
    </label>
    {seat && <p className="panel-note">
      {keyName({ standard: draft.keyStandard, form: draft.form, lengthMm: lengthMm > 0 ? lengthMm : 0 }, seat)}. {internal
        ? `Hub keyseat ${size(seat.hubDepthMm)} deep, the whole length of the bore.` : `Shaft keyseat ${size(seat.shaftDepthMm)} deep; give the hub one ${size(seat.hubDepthMm)} deep.`}
      {seat.lengthsMm && lengthMm > 0 && !seat.lengthsMm.some(length => Math.abs(length - lengthMm) < 1e-6) ? ' This is not one of its standard lengths.' : ''}
    </p>}
    <div className="panel-pair">
      {!internal && <Field label={`From the end (${units})`} value={draft.at} onChange={at => editor.change({ at })} />}
      <Field label="Turned (degrees)" value={draft.angle} onChange={angle => editor.change({ angle })} />
    </div>
    {!internal && <EndChoice modeling={modeling} draft={draft} />}
    <Asked question="Will the key shear?" open={Boolean(check?.torqueNm)}>
      <Stated label="Torque through the key" quantity="torque" value={check?.torqueNm || undefined} placeholder="not stated" onChange={torqueNm => keep({ torqueNm: torqueNm ?? 0 })} />
      <label className="panel-field">Key steel
        <select value={draft.grade} onChange={event => editor.change({ grade: event.target.value as KeySteel })}>
          {keySteelIds.map(grade => <option key={grade} value={grade}>{keySteels[grade].label}, {stress(keyYieldMpa(grade, seat?.heightMm ?? 8))}</option>)}
        </select>
      </label>
      <Stated label="Key yield strength" quantity="stress" value={check?.keyStrengthMpa} placeholder="from the steel" onChange={keyStrengthMpa => keep({ keyStrengthMpa })} />
      <Stated label={`${internal ? 'Hub' : 'Shaft'} yield strength`} quantity="stress" value={check?.strengthMpa} placeholder={own ? `${shown.value('stress', own.mpa)} from material` : 'no material'} onChange={strengthMpa => keep({ strengthMpa })} />
      <Stated label={`${internal ? 'Shaft' : 'Hub'} yield strength`} quantity="stress" value={check?.matingStrengthMpa} placeholder="not stated" onChange={matingStrengthMpa => keep({ matingStrengthMpa })} />
      {result ? <Verdict result={result} /> : <p className="panel-note">State a torque to check the key and its keyseats{seat && place ? ` over ${size(bearingLengthMm({ form: draft.form, lengthMm }, seat.widthMm, place))} of straight key` : ''}.</p>}
    </Asked>
  </>;
}

export function GrooveFields({ modeling, draft }: { modeling: Modeling; draft: GrooveDraft }) {
  const { units, editor, part } = modeling;
  const shown = useUnits();
  const factor = useContext(SafetyFactorContext);
  const surface = useSurface(modeling, draft);
  const diameterMm = surface ? surface.cylinder.radiusMm * 2 : undefined;
  const ring = diameterMm === undefined ? undefined : ringSize(diameterMm);
  const problem = diameterMm === undefined ? null : ringProblem(diameterMm);
  const atMm = draftGrooveAt(draft, units);
  const size = (mm: number) => `${lengthText(mm, units)} ${units}`;
  const own = part ? partYield(part) : undefined;
  const check = draft.ringCheck;
  const keep = (patch: Partial<RingCheck>) => {
    const next: RingCheck = { axialN: 0, abutment: 'sharp', ...check, ...patch };
    if (next.strengthMpa === undefined) delete next.strengthMpa;
    editor.change({ ringCheck: next });
  };
  const result = ring && surface && atMm >= 0 ? judgeRing({ units: shown, factor, diameterMm: surface.cylinder.radiusMm * 2, material: surface.material, atMm, check: check ?? undefined, own }) : undefined;

  return <>
    <SurfaceChoice modeling={modeling} draft={draft} label="Shaft" outside />
    {problem && <p className="panel-problem">{problem}</p>}
    {ring && <p className="panel-note">{ringName(ring.diameterMm)}: groove ⌀ {size(ring.grooveDiameterMm)}, {size(ring.grooveWidthMm)} wide.</p>}
    <Field label={`From the end (${units})`} value={draft.at} onChange={at => editor.change({ at })} />
    <EndChoice modeling={modeling} draft={draft} />
    <Asked question="Will the ring hold?" open={Boolean(check?.axialN)}>
      <Stated label="Axial load on the ring" quantity="force" value={check?.axialN || undefined} placeholder="not stated" onChange={axialN => keep({ axialN: axialN ?? 0 })} />
      <label className="panel-field">What presses on it
        <select value={check?.abutment ?? 'sharp'} onChange={event => keep({ abutment: event.target.value as RingCheck['abutment'] })}>
          <option value="sharp">A sharp-edged face</option>
          <option value="chamfered">A chamfered or rounded edge</option>
        </select>
      </label>
      <Stated label="Shaft yield strength" quantity="stress" value={check?.strengthMpa} placeholder={own ? `${shown.value('stress', own.mpa)} from material` : 'no material'} onChange={strengthMpa => keep({ strengthMpa })} />
    </Asked>
    {result ? <Verdict result={result} /> : ring && <p className="panel-note">State a load to check the ring and its groove.</p>}
  </>;
}
