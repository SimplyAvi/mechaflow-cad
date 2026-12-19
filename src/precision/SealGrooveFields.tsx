/* The seal groove panel: where it goes, what seals in it, its size from the cited standard with anything
 * typed over, and whether the ring is squeezed and stretched within the published limits. */
import { useMemo } from 'react';
import { faceAxes, faceKey } from '../kernel/references';
import {
  as568Sizes, cordSections, glandFor, grooveOf, grooveProblem, judgeGroove, measureText, metricSections, sealName,
  type SealJudgement, type SealSurface,
} from '../library/seals';
import type { SealReference } from './documents';
import { componentSources } from '../library/standards';
import { lengthFieldText } from '../units/typedLength';
import type { AuthoringUnit } from '../types';
import { draftSeal, fittingSeal, grooveSpec, type GrooveDraft } from './featureDraft';
import { axisName } from './FeatureDraftFields';
import { faceLabels } from './topologyLabels';
import { noHighlight } from './TopologyScene';
import { lengthText, type Modeling } from './useModeling';

const sections = [...new Set(as568Sizes.map(size => size.crossSectionMm))];

/** The AS568 sizes, grouped by how thick the ring is. */
function dashOptions(units: AuthoringUnit) {
  return sections.map(section => <optgroup key={section} label={`${lengthText(section, units)} ${units} thick`}>
    {as568Sizes.filter(size => size.crossSectionMm === section).map(size =>
      <option key={size.dash} value={size.dash}>-{size.dash}, {lengthText(size.insideDiameterMm, units)} {units} inside</option>)}
  </optgroup>);
}

/** The size fields a chosen ring fills in. */
const ringPatch = (seal: SealReference, units: AuthoringUnit) => seal.series === 'as568' ? { dash: seal.dash }
  : seal.series === 'metric' ? { inside: lengthFieldText(seal.insideDiameterMm, units) } : {};

export function SealGrooveFields({ modeling, draft }: { modeling: Modeling; draft: GrooveDraft }) {
  const { units, editor, topology, part, setPreview } = modeling;
  const faces = useMemo(() => topology && part ? faceLabels(topology, part).filter(face => face.item.surface === 'plane' || face.item.cylinder) : [], [topology, part]);
  const chosen = faces.find(face => draft.face && face.key === faceKey(draft.face));
  const cylinder = draft.on === 'round' ? chosen?.item.cylinder : undefined;
  const axes = draft.on === 'face' && chosen?.item.normal ? faceAxes(chosen.item.normal) : null;
  const surface: SealSurface | null = cylinder ? { diameterMm: cylinder.radiusMm * 2, internal: cylinder.internal } : null;

  const held = part?.features.find(item => item.id === draft.id);
  const seal = draftSeal(draft, units, held?.kind === 'seal-groove' ? held.seal : undefined);
  const gland = glandFor(seal, draft.on);
  let spec: ReturnType<typeof grooveSpec> | null = null, missing = '';
  try { spec = grooveSpec(draft, units, held?.kind === 'seal-groove' ? held : undefined); } catch (cause) { missing = cause instanceof Error ? cause.message : String(cause); }
  const problem = spec ? grooveProblem(spec) : missing;
  const judged = spec && !problem ? judgeGroove(spec, surface) : null;
  const standard = spec ? grooveOf({ ...spec, depthMm: undefined, widthMm: undefined, gapMm: undefined }) : null;
  const shown = (mm: number | undefined) => mm === undefined ? '' : `${lengthFieldText(mm, units)} standard`;
  // A ring size typed or picked is the designer's own from here on. Until then a shaft or bore picks it,
  // so another kind or thickness of ring takes the size that fits.
  const kind = (patch: Partial<Pick<GrooveDraft, 'series' | 'section'>>) => {
    if (draft.sized || !surface) { editor.change(patch); return; }
    editor.change({ ...patch, ...ringPatch(fittingSeal({ ...draft, ...patch }, units, surface), units) });
  };
  const size = (patch: Partial<Pick<GrooveDraft, 'dash' | 'inside'>>) => editor.change({ ...patch, sized: true });
  const field = (label: string, value: string, change: (value: string) => void, placeholder?: string) => <label className="panel-field">{label}
    <input inputMode="decimal" autoComplete="off" value={value} placeholder={placeholder} onChange={event => change(event.target.value)} />
  </label>;

  return <>
    {judged && <Verdict judged={judged} />}
    <label className="panel-field">Groove in
      <select value={chosen?.key ?? ''} onBlur={() => setPreview(noHighlight)}
        onChange={event => { const face = faces.find(item => item.key === event.target.value); if (face) editor.chooseFace(face.item); }}>
        <option value="" disabled>Choose a face</option>
        {faces.map(face => <option key={face.key} value={face.key}>{face.label}</option>)}
      </select>
    </label>
    <p className="panel-note">Or click in the view: a flat face for a face seal, a shaft or bore for a ring round it.</p>
    <label className="panel-field">Seal
      <select value={draft.series} onChange={event => kind({ series: event.target.value as GrooveDraft['series'] })}>
        <option value="metric">Metric O-ring</option>
        <option value="as568">AS568 O-ring (inch sizes)</option>
        {draft.on === 'face' && <option value="cord">Gasket from O-ring cord</option>}
      </select>
    </label>
    {draft.series === 'as568' ? <label className="panel-field">Ring size
      <select value={draft.dash} onChange={event => size({ dash: event.target.value })}>{dashOptions(units)}</select>
    </label> : <div className="panel-pair">
      <label className="panel-field">{draft.series === 'cord' ? 'Cord thickness' : 'Ring thickness'}
        <select value={seal.series === 'as568' ? '' : seal.crossSectionMm} onChange={event => kind({ section: event.target.value })}>
          {(draft.series === 'cord' ? cordSections : metricSections).map(item => <option key={item} value={item}>{lengthText(item, units)} {units}</option>)}
        </select>
      </label>
      {draft.series === 'metric' && field(`Inside diameter (${units})`, draft.inside, inside => size({ inside }))}
    </div>}
    {draft.on === 'round' ? <>
      {field(`From the end to the groove's middle (${units})`, draft.offset, offset => editor.change({ offset }))}
      <label className="panel-check"><input type="checkbox" checked={draft.fromFarEnd} onChange={event => editor.change({ fromFarEnd: event.target.checked })} />Measure from the other end</label>
    </> : <>
      <div className="panel-pair">
        {field(`Center ${axes ? axisName(axes.u, 'U') : 'U'} (${units})`, draft.u, u => editor.change({ u }))}
        {field(`Center ${axes ? axisName(axes.v, 'V') : 'V'} (${units})`, draft.v, v => editor.change({ v }))}
      </div>
      {draft.series === 'cord' && <label className="panel-field">Path
        <select value={draft.shape} onChange={event => editor.change({ shape: event.target.value as GrooveDraft['shape'] })}>
          <option value="circle">Circle</option>
          <option value="rectangle">Rounded rectangle</option>
        </select>
      </label>}
      {draft.series === 'cord' && draft.shape === 'rectangle' ? <div className="panel-pair">
        {field(`Length (${units})`, draft.length, length => editor.change({ length }))}
        {field(`Width (${units})`, draft.rectWidth, rectWidth => editor.change({ rectWidth }))}
        {field(`Corner radius (${units})`, draft.corner, corner => editor.change({ corner }))}
      </div> : field(`Groove center diameter (${units})`, draft.diameter, diameter => editor.change({ diameter }),
        draft.series === 'cord' ? 'needed' : 'to suit the ring')}
      {draft.series !== 'cord' && <label className="panel-field">Pressure comes from
        <select value={draft.pressure} onChange={event => editor.change({ pressure: event.target.value as GrooveDraft['pressure'] })}>
          <option value="internal">Inside the ring</option>
          <option value="external">Outside the ring</option>
        </select>
      </label>}
    </>}
    <fieldset className="panel-choice">
      <legend>Groove and limits</legend>
      <p className="panel-note">Blank follows the standard, and moves with the seal.</p>
      <div className="panel-pair">
        {field(`Groove depth (${units})`, draft.depth, depth => editor.change({ depth }), shown(standard?.depthMm))}
        {field(`Groove width (${units})`, draft.grooveWidth, grooveWidth => editor.change({ grooveWidth }), shown(standard?.widthMm))}
      </div>
      {field(`Gap to the mating part (${units})`, draft.gap, gap => editor.change({ gap }), shown(gland?.gapMm))}
      <div className="panel-pair">
        {field('Least squeeze (%)', draft.squeezeMin, squeezeMin => editor.change({ squeezeMin }), gland ? `${gland.squeezePct[0]} standard` : '')}
        {field('Most squeeze (%)', draft.squeezeMax, squeezeMax => editor.change({ squeezeMax }), gland ? `${gland.squeezePct[1]} standard` : '')}
      </div>
    </fieldset>
    {judged && spec ? <Judgement modeling={modeling} judged={judged} draft={draft} spec={spec} surface={surface} />
      : <p className="panel-note" role="status">{problem || (draft.on === 'round' ? 'Choose the shaft or bore to check the seal.' : '')}</p>}
    {gland && <Source gland={gland} units={units} />}
  </>;
}

/** Whether it seals, kept in view however far the panel is scrolled. */
function Verdict({ judged }: { judged: SealJudgement }) {
  const failed = judged.measures.filter(item => !item.ok);
  const said = (item: SealJudgement['measures'][number]) => `${item.name.toLowerCase()} ${item.percent}%`;
  return <div className="seal-glance">
    <p className={failed.length ? 'seal-verdict is-fail' : 'seal-verdict'} role="status" aria-label="Seal check">
      {failed.length ? `Outside the limits: ${failed.map(said).join(', ')}` : `Within the limits: ${said(judged.measures[0])}`}
    </p>
  </div>;
}

function Judgement({ modeling, judged, draft, spec, surface }: { modeling: Modeling; judged: SealJudgement; draft: GrooveDraft; spec: ReturnType<typeof grooveSpec>; surface: SealSurface | null }) {
  const { units, editor } = modeling;
  const loose = (found: SealJudgement | null) => found?.measures.some(item => item.id === 'stretch' && !item.ok);
  const fits = surface && loose(judged) ? fittingSeal(draft, units, surface) : null;
  // No size of this thickness may fit, and one that fails as well is not offered.
  const other = fits && !loose(judgeGroove({ ...spec, seal: fits }, surface)) ? fits : null;
  return <div className="seal-check">
    <ul aria-label="Seal limits">{judged.measures.map(item => <li key={item.id} className={item.ok ? '' : 'panel-problem'}>{measureText(item)}{item.fix && ` ${item.fix}`}</li>)}</ul>
    {other && <button type="button" className="panel-aim" onClick={() => editor.change({ sized: true, ...ringPatch(other, units) })}>Use the {sealName(other)}</button>}
    {judged.cautions.map(text => <p key={text} className="panel-note">{text}</p>)}
    {judged.cordLengthMm !== null && <p className="panel-note">Cut {lengthText(judged.cordLengthMm, units)} {units} of cord, measured along the groove.</p>}
  </div>;
}

function Source({ gland, units }: { gland: NonNullable<ReturnType<typeof glandFor>>; units: AuthoringUnit }) {
  const source = componentSources.find(item => item.id === gland.sourceId)!;
  return <p className="panel-note">
    {gland.gasWidthMm !== undefined && `For vacuum or gas Parker narrows the groove to ${lengthText(gland.gasWidthMm, units)} ${units}. `}
    Corner radius about {lengthText(gland.cornerRadiusMm, units)} {units}, not modeled. Nominal sizes, without tolerances.
    {' '}<a href={source.url} target="_blank" rel="noreferrer">{gland.basis}</a>, read {source.retrievedOn}.
  </p>;
}
