/* One tension cable in the Layout panel: whether it holds, what it is made of, what it runs over, and
 * what it does for each joint it crosses. */
import { useId } from 'react';
import { stateLabels } from '../checks/types';
import { items, sourceById } from '../library/catalog';
import { poundsText } from '../library/lifting';
import { liftGoverns, ratioText } from '../library/motorTorque';
import type { CableConstruction, LayoutCable } from '../precision/documents';
import { fromStored, toStored, type Units } from '../units/units';
import { fittingLabels, judgeCable, degrees } from './cableCheck';
import {
  CONSTRUCTIONS, constructionOf, DEFAULT_CABLE_FACTOR, DEFAULT_TERMINATION_SHARE, efficiencyOf, fittingAt, frictionOf, heldAt, kindOf, ropeSource,
  STRENGTH_SOURCE_ID, totalLoadAt,
} from './cables';
import { DEFAULT_DRUM_MM, ropeOf, updateCable, updateFitting, updateRope, windBy, type CablePatch } from './edit';
import { Figure, Name, Plain, Selected } from './fields';
import { pointOf } from './geometry';
import { adviceText, otherSideOf } from './windAdvice';
import { leftOutOf, type JointLoad } from './loads';
import { torqueLabel, type LayoutSession } from './useLayout';

const cables = items.filter(item => item.category === 'cable');

function Cite({ sourceId }: { sourceId: string }) {
  const source = sourceById(sourceId);
  return <a href={source.url} target="_blank" rel="noreferrer" title={source.title}>{source.issuingBody}<span className="sr-only">, {source.identifier}, opens in a new tab</span></a>;
}

/** Where a figure of the chosen cable comes from. */
function From({ cable, field, label }: { cable: LayoutCable; field: 'breakingN' | 'diameterMm'; label: string }) {
  if (cable.rope?.[field] === undefined) return null;
  const from = ropeSource(cable, field);
  return <>{label} {from?.kind === 'library' ? <>from <Cite sourceId={from.sourceId} /></> : from?.kind === 'earlier' ? `from library version ${from.version}` : 'as you entered it'}. </>;
}

export function CableDetail({ cable, session, units, locked }: { cable: LayoutCable; session: LayoutSession; units: Units; locked: boolean }) {
  const id = useId();
  const { layout, loads, change, safetyFactor, advice } = session;
  if (!layout) return null;
  const nameOf = (pointId: string) => pointOf(layout, pointId)!.name;
  // A wound cable is judged at the most its motor pulls.
  const strung = session.tensioned ?? layout, pulled = strung.cables.find(item => item.id === cable.id) ?? cable;
  const judged = judgeCable(strung, pulled, units, safetyFactor);
  const winder = cable.drive ? loads.find(load => load.winding?.cableId === cable.id) : undefined;
  const turning = layout.points.filter(point => point.joint?.kind === 'turns');
  const warned = advice.filter(item => item.cableId === cable.id);
  const force = (value: number) => units.text('force', Math.round(value * 10) / 10);
  const set = (patch: CablePatch, label: string, message: string) => change(current => updateCable(current, cable.id, patch), label, message);
  const rope = (patch: Parameters<typeof updateRope>[2]) => change(current => updateRope(current, cable.id, patch), 'Set cable', `Set what ${cable.name} is made of.`);
  const listed = cables.find(item => item.itemId === cable.rope?.itemId);
  const crossed = cable.drive ? [] : loads.flatMap(load => load.holds.filter(hold => hold.cableId === cable.id).map(hold => {
    const need = load.need!;
    const carrying = liftGoverns(need) ? `${poundsText(need.liftKg)} in the hand and the person's arm` : need.payloadNm > 0 ? 'its payload' : null;
    const withWhat = [...carrying ? [carrying] : [], ...need.slides.length ? ['its slides at their worst'] : []].join(', and ');
    return {
      load, holdN: hold.tensionN === null || hold.tensionN < 0.05 ? null : shownUp(hold.tensionN, units), slack: hold.tensionN !== null && hold.tensionN < 0.05,
      what: load.missing.length ? `what is weighed on ${load.name}` : load.name, unloaded: liftGoverns(need) ? ', or without that load,' : carrying ? ', or without the payload,' : '',
      pose: `as drawn${withWhat ? ` with ${withWhat}` : ''}`,
    };
  }));
  const across = cable.drive ? loads.filter(load => load.need && load.cableIds.includes(cable.id) && load.winding?.cableId !== cable.id) : [];
  const tag = judged.state === 'pass' ? 'is-pass' : judged.state === 'fail' ? 'is-fail' : '';

  return <Selected title={cable.name} removeLabel={`Delete ${cable.name}`} locked={locked} onRemove={session.remove}>
    <p className="layout-note">{cable.via.map(nameOf).join(' → ')}</p>
    <div className="layout-verdict" role="status" aria-label={`${cable.name} strength`}>
      <span className={`layout-tag ${tag}`}>{judged.state === 'pass' && (judged.caution || warned.length) ? 'Pass - read first' : stateLabels[judged.state]}</span>
      <p className={judged.state === 'fail' || warned.length ? 'is-warning' : ''}>{judged.why}{judged.fix && ` ${judged.fix}`}{warned.length > 0 && ` It passes the wrong side of a pulley at ${warned.map(item => item.jointName).join(' and ')}: see Wound by a motor.`}</p>
    </div>
    <Name label="Name" value={cable.name} disabled={locked} onApply={name => set({ name }, 'Rename cable', `Renamed to ${name}.`)} />
    <div className="layout-fields">
      {cable.drive
        ? <Figure label="Tension, most the motor pulls" quantity="force" value={pulled.tensionN} units={units} disabled onApply={() => undefined} />
        : <Figure label="Tension" quantity="force" value={cable.tensionN} units={units} disabled={locked}
          onApply={value => value !== null && set({ tensionN: value }, 'Set tension', `Set ${cable.name}'s tension.`)} />}
      <Plain label="Design factor" value={cable.safetyFactor ?? null} min={1} max={100} empty={String(DEFAULT_CABLE_FACTOR)} disabled={locked}
        onApply={value => set({ safetyFactor: value }, 'Set design factor', `Set ${cable.name}'s design factor.`)} />
      <Plain label="End fittings (%)" value={cable.terminationShare === undefined ? null : cable.terminationShare * 100} min={1} max={100} empty={String(DEFAULT_TERMINATION_SHARE * 100)} disabled={locked}
        onApply={value => set({ terminationShare: value === null ? null : value / 100 }, 'Set end fittings', `Set what ${cable.name}'s end fittings hold.`)} />
    </div>
    <label className="layout-field is-wide" htmlFor={`${id}-cable`}>
      <span>Cable, from Standard parts</span>
      <select id={`${id}-cable`} value={listed?.itemId ?? (cable.rope ? 'own' : '')} disabled={locked} onChange={event => {
        const item = cables.find(entry => entry.itemId === event.target.value);
        set({ rope: item ? ropeOf(item) : null }, 'Choose cable', item ? `${cable.name}: made of ${item.name}.` : `${cable.name} has no cable chosen.`);
      }}>
        <option value="">Not chosen</option>
        {cables.map(item => <option key={item.itemId} value={item.itemId}>{item.name}</option>)}
        {cable.rope && !listed && <option value="own">Entered here</option>}
      </select>
    </label>
    <div className="layout-fields">
      <Figure label="Diameter" quantity="length" value={cable.rope?.diameterMm ?? null} units={units} disabled={locked} empty="not stated"
        onApply={value => rope({ diameterMm: value })} />
      <Figure label="Breaking" quantity="force" value={cable.rope?.breakingN ?? null} units={units} disabled={locked} empty="not stated"
        onApply={value => rope({ breakingN: value })} />
      {!listed && <label className="layout-field" htmlFor={`${id}-made`}>
        <span>Made of</span>
        <select id={`${id}-made`} value={cable.rope?.construction ?? 'other'} disabled={locked} onChange={event => rope({ construction: event.target.value as CableConstruction })}>
          {(Object.keys(CONSTRUCTIONS) as CableConstruction[]).map(key => <option key={key} value={key}>{CONSTRUCTIONS[key].label}</option>)}
        </select>
      </label>}
    </div>
    <div className="layout-fields">
      <Plain label="Mass per metre (g/m)" value={cable.kgPerMetre === undefined ? null : cable.kgPerMetre * 1000} min={0} max={10000000} empty="not stated" disabled={locked}
        onApply={value => set({ kgPerMetre: value === null ? null : value / 1000 }, 'Set mass per metre', `Set ${cable.name}'s mass for each metre.`)} />
    </div>
    <p className="layout-note layout-sources">
      <From cable={cable} field="breakingN" label="Breaking strength" />
      <From cable={cable} field="diameterMm" label="Diameter" />
      Design factor {DEFAULT_CABLE_FACTOR} and fittings at {DEFAULT_TERMINATION_SHARE * 100}% are from <Cite sourceId={STRENGTH_SOURCE_ID} />.
      {safetyFactor > (cable.safetyFactor ?? DEFAULT_CABLE_FACTOR) && ` The project’s safety factor of ${safetyFactor} asks for more and is used.`}
    </p>

    <section aria-label={`Motor that winds ${cable.name}`}>
      <h3>Wound by a motor</h3>
      <label className="layout-field is-wide" htmlFor={`${id}-wind`}>
        <span>Motor of</span>
        <select id={`${id}-wind`} value={cable.drive?.pointId ?? ''} disabled={locked} onChange={event => {
          const pointId = event.target.value;
          set({ drive: pointId ? windBy(pointId, cable.drive?.drumDiameterMm ?? DEFAULT_DRUM_MM) : null }, 'Wind cable',
            pointId ? `A motor at ${nameOf(pointId)} winds ${cable.name}: its tension follows the load.` : `${cable.name} has the tension stated.`);
        }}>
          <option value="">No motor: the tension is as stated</option>
          {turning.map(point => <option key={point.id} value={point.id}>{point.name}{loads.find(load => load.pointId === point.id)?.motor ? `, ${loads.find(load => load.pointId === point.id)!.motor!.name}` : ''}</option>)}
        </select>
      </label>
      {cable.drive && <div className="layout-fields">
        <Figure label="Drum diameter" quantity="length" value={cable.drive.drumDiameterMm} units={units} disabled={locked}
          onApply={value => value !== null && set({ drive: windBy(cable.drive!.pointId, value) }, 'Set drum', `Set the drum ${cable.name} winds on.`)} />
      </div>}
      {cable.drive && winder?.winding && winder.need?.stage && <p className="layout-note" role="status">
        {winder.need.stage.wrongWay
          ? `It pulls the way gravity does at ${winder.name}, so it cannot hold it${warned.some(item => item.jointId === winder.pointId) ? ': see below.' : `. Run ${cable.name} the other side of a pulley at ${winder.name}, or change where it is anchored.`}`
          : `Holding ${winder.need.lift && liftGoverns(winder.need) ? `${poundsText(winder.need.liftKg)} in the hand and the person's arm` : 'the load'} takes ${force(winder.need.stage.holdN)} at the drum, and at most ${force(winder.need.stage.peakN)} speeding it up: ${torqueLabel(units, winder.need.stage.peakN * cable.drive.drumDiameterMm / 2000)} at the drum.`}
      </p>}
      {cable.drive && winder?.need?.stage && !winder.need.stage.wrongWay && <p className="layout-note">
        From the drum to {winder.name} the cable steps the motor up {ratioText(winder.need.stage.ratio)}, with {Math.round(winder.need.stage.efficiency * 1000) / 10}% of the tension passed on by its pulleys. The motor check counts this stage.
      </p>}
      {cable.drive && winder === undefined && !loads.find(load => load.pointId === cable.drive!.pointId)?.unreached && <p className="layout-note is-warning">{nameOf(cable.drive.pointId)} is not worked out, so what the motor pulls is not known yet.</p>}
      {cable.drive && loads.find(load => load.pointId === cable.drive!.pointId)?.unreached && <p className="layout-note is-warning">{cable.name} does not cross {nameOf(cable.drive.pointId)}, so the motor there pulls nothing with it.</p>}
      {warned.length > 0 && <ul className="layout-motors" aria-label={`Where ${cable.name} passes the wrong side`}>
        {warned.map(item => {
          const other = otherSideOf(item);
          return <li key={item.pointId} className="is-wrong">
            <span className="is-warning"><strong>{item.jointName}</strong>: {adviceText(item, units)}</span>
            <button type="button" disabled={locked} aria-label={other ? `Pass ${other} ${item.pulleyName}` : `Pass the other side of ${item.pulleyName}`}
              onClick={() => change(current => updateFitting(current, cable.id, item.pointId, { otherSide: !fittingAt(cable, item.pointId)?.otherSide }), 'Flip cable side', `${cable.name} passes ${other ?? 'the other side'} of ${item.pulleyName}.`)}>
              Pass {other ?? 'the other side'}
            </button>
          </li>;
        })}
      </ul>}
      {across.length > 0 && <ul className="layout-motors" aria-label={`Joints ${cable.name} crosses`}>
        {across.filter(load => !warned.some(item => item.jointId === load.pointId)).map(load => <li key={load.pointId}><span><strong>{load.name}</strong>: {cablePull(load, units)}{load.missing.length > 0 && ` This counts only what has been weighed. ${leftOutOf(load)}`}</span></li>)}
      </ul>}
    </section>

    {crossed.length > 0 && <section aria-label={`Joints ${cable.name} crosses`}>
      <h3>Joints it crosses</h3>
      <ul className="layout-motors">
        {crossed.map(({ load, holdN, slack, what, unloaded, pose }) => <li key={load.pointId}>
          <span><strong>{load.name}</strong>: {cablePull(load, units)} {slack ? `It needs no pull from this cable ${pose}.`
            : holdN === null ? `This cable pulls the wrong way to hold it ${pose}.` : `Holding it with no motor, ${pose}, takes ${units.text('force', holdN)}. In any other pose${unloaded} the motor makes up the difference.`}{load.missing.length > 0 && ` This counts only what has been weighed. ${leftOutOf(load)}`}</span>
          {holdN !== null && <button type="button" disabled={locked} aria-label={`Set ${cable.name} to ${units.text('force', holdN)} to hold ${what} ${pose}`}
            onClick={() => set({ tensionN: holdN }, 'Set tension', `Set ${cable.name} to the tension that holds ${what} ${pose}.`)}>Use {units.text('force', holdN)}</button>}
        </li>)}
      </ul>
    </section>}

    <section aria-label={`Pulleys and anchors of ${cable.name}`}>
      <h3>Pulleys and anchors</h3>
      {judged.analysis.points.map(point => {
        const fitting = fittingAt(cable, point.pointId), kind = kindOf(fitting), name = nameOf(point.pointId);
        const total = totalLoadAt(strung, point.pointId), held = heldAt(strung, point.pointId);
        const fit = (patch: Parameters<typeof updateFitting>[3]) => change(current => updateFitting(current, cable.id, point.pointId, patch), 'Set fitting', `Set what ${cable.name} runs over at ${name}.`);
        const holds = <Figure label="Holds" quantity="force" value={fitting?.holdsN ?? null} units={units} disabled={locked} empty="not stated" onApply={value => fit({ holdsN: value })} />;
        return <details key={point.pointId} className="layout-point" aria-label={name}>
          <summary>
            <span>{name}</span>
            <span className="layout-figure">{point.role === 'anchor' ? 'Anchor' : `${degrees(point.wrapRad ?? 0)} round`} · {force(point.loadN)}</span>
          </summary>
          {Math.abs(total - point.loadN) > 0.05 && <p className="layout-note">All the cables together put up to {force(total)} on {name}.</p>}
          {held && held.cable.id !== cable.id && <p className="layout-note">It is judged at the {force(held.holdsN)} entered for {held.cable.name}.</p>}
          {point.role === 'anchor' ? <div className="layout-fields">{holds}</div> : <>
            <label className="layout-field is-wide" htmlFor={`${id}-${point.pointId}`}>
              <span>At {name}</span>
              <select id={`${id}-${point.pointId}`} value={kind} disabled={locked} onChange={event => fit({ kind: event.target.value as keyof typeof fittingLabels, efficiency: null, friction: null })}>
                {(Object.keys(fittingLabels) as (keyof typeof fittingLabels)[]).map(key => <option key={key} value={key}>{fittingLabels[key]}</option>)}
              </select>
            </label>
            <div className="layout-fields">
              <Figure label="Across" quantity="length" value={fitting?.diameterMm ?? null} units={units} disabled={locked} empty="a point" onApply={value => fit({ diameterMm: value })} />
              {kind === 'guide'
                ? <Plain label="Friction (μ)" value={fitting?.friction ?? null} min={0} max={2} empty={String(frictionOf(cable, undefined))} disabled={locked} onApply={value => fit({ friction: value })} />
                : <Plain label="Passes on (%)" value={fitting?.efficiency === undefined ? null : fitting.efficiency * 100} min={50} max={100} empty={String(Math.round(efficiencyOf(fitting) * 100))} disabled={locked}
                  onApply={value => fit({ efficiency: value === null ? null : value / 100 })} />}
              {holds}
            </div>
            {fitting?.diameterMm !== undefined && <label className="layout-check"><input type="checkbox" checked={Boolean(fitting.otherSide)} disabled={locked} onChange={event => fit({ otherSide: event.target.checked })} />Pass the other side of this pulley</label>}
            <p className="layout-note">{kind === 'guide'
              ? <>Friction {fitting?.friction === undefined ? <>for {constructionOf(cable).guideNote}, <Cite sourceId={constructionOf(cable).frictionSourceId} /></> : 'as you entered it'}.</>
              : <>Share of tension passed on {fitting?.efficiency === undefined ? <>from <Cite sourceId="crosby-sheave-efficiency" /></> : 'as you entered it'}.</>}</p>
          </>}
        </details>;
      })}
    </section>

    <details className="layout-working">
      <summary>How this was worked out</summary>
      <ul>{judged.steps.map(step => <li key={step}>{step}</li>)}</ul>
    </details>
  </Selected>;
}

/** A tension rounded up to the figure it is shown as, so the value set is the value read, and no less than asked:
 * to a tenth of a newton or a hundredth of another unit, and to three figures from 100. */
function shownUp(tensionN: number, units: Units): number {
  const { unit } = units.format('force', tensionN);
  const value = fromStored('force', tensionN, unit);
  const scale = 10 ** Math.min(unit === 'N' ? 1 : 2, 2 - Math.floor(Math.log10(value)));
  return Number(toStored('force', Math.ceil(value * scale - 1e-9) / scale, unit).toPrecision(12));
}

/** What all the cables across a joint do to the torque its motor has to hold. */
function cablePull(load: JointLoad, units: Units): string {
  if (Math.abs(load.cableNm) < 0.005) return 'The cables leave its motor’s torque as it is.';
  return `The cables ${load.cableNm < 0 ? 'take' : 'add'} ${torqueLabel(units, Math.abs(load.cableNm))} ${load.cableNm < 0 ? 'off' : 'to'} its motor’s torque.`;
}
