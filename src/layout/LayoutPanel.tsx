/* The Layout panel: what each joint needs, and every point, stand-in and cable as a row that can be
 * edited. It is the keyboard path for everything the view does by pointer. */
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { poundsText } from '../library/lifting';
import { candidateMassText, liftLines, liftStatusText, personText, verdictText } from '../library/motorTorque';
import { positionText } from '../library/travel';
import { resolvePart, type AssemblyDocument, type LayoutPoint, type StandIn, type SystemNode } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import type { Units } from '../units/units';
import {
  addLink, addPoint, movePoint, removeCable, reorderStandIn, setLiftLoad, setLinkLength, undrawnGroups, updatePoint, updateStandIn,
} from './edit';
import { CableDetail } from './CableDetail';
import { judgeCable, type CableJudgement } from './cableCheck';
import { Figure, Name, Plain, Selected } from './fields';
import { LiftReadoutCard } from './LiftCard';
import { LinkSection } from './LinkSection';
import { AXES, axisName, isLink, linkLengthMm, pointOf, positionOf, type AxisName } from './geometry';
import { leftOutOf, setGearRatio, type JointLoad } from './loads';
import { standInSpeaks } from './massBudget';
import { MassBudgetSection } from './MassBudgetSection';
import { bodyOf } from './mounts';
import { STARTER_DRAG, starterLayouts } from './starter';
import { jointFigure, toolHints, torqueLabel, type LayoutSession, type LayoutTool } from './useLayout';
import './layout.css';

const motions = (['turns', 'slides'] as const).flatMap(kind => (Object.keys(AXES) as AxisName[]).map(axis => ({
  value: `${kind}-${axis}`, label: `${kind === 'turns' ? 'Turns about' : 'Slides along'} ${axis}`, joint: { kind, axis: AXES[axis] },
})));
const motionValue = (point: LayoutPoint) => {
  if (!point.joint) return 'rigid';
  const axis = axisName(point.joint.axis);
  return axis ? `${point.joint.kind}-${axis}` : 'other';
};

interface Props {
  session: LayoutSession;
  assembly: AssemblyDocument;
  units: Units;
  locked: boolean;
  onClose: () => void;
  onBrowseMotors: () => void;
  onOpenPart: (standInId: string) => void;
  /** A starter is picked up to be dragged into the view, or let go. */
  onDragStarter: (templateId: string | null) => void;
  /** A starter is taken in hand to be put down by click or key. */
  onAddStarter: (templateId: string) => void;
}

export function LayoutPanel({ session, assembly, units, locked, onClose, onBrowseMotors, onOpenPart, onDragStarter, onAddStarter }: Props) {
  const { layout, loads, budget, tool, selected, change } = session;
  if (!layout) return null;
  const point = selected ? pointOf(layout, selected) : undefined;
  const standIn = selected ? layout.standIns.find(item => item.id === selected) : undefined;
  const cable = selected ? layout.cables.find(item => item.id === selected) : undefined;
  const load = point ? loads.find(item => item.pointId === point.id) : undefined;
  const nameOf = (id: string) => pointOf(layout, id)?.name ?? 'a point';

  const groups = undrawnGroups(assembly);
  const reachMm = Math.max(0, ...loads.map(item => item.reachMm));

  /** A link from the selected point, or from where the drawing ends, for those not clicking in the view.
   * Drawn for a group of the plan, it stands for that group. */
  const addFromHere = (group?: SystemNode) => change(current => {
    const drawn = current.layout;
    const links = drawn?.standIns.filter(isLink) ?? [];
    const last = links.at(-1);
    const fromId = point?.id ?? last?.shape.to;
    const base = fromId && drawn ? [...positionOf(drawn, fromId).toArray()] as [number, number, number] : [0, 0, 100] as [number, number, number];
    const reached = base[0] + 200;
    const made = addLink(current, fromId ? { pointId: fromId } : { atMm: base }, { atMm: [reached, base[1], base[2]] });
    session.select(made.standInId);
    return group ? updateStandIn(made.assembly, made.standInId, { nodeId: group.id }) : made.assembly;
  }, group ? `Draw ${group.name}` : 'Draw link', `Added a link${group ? ` for ${group.name}` : ''}. Set its length and ends here.`);

  const tools: [LayoutTool, string][] = [['select', 'Select'], ['link', 'Link'], ['box', 'Envelope'], ['cable', 'Cable']];

  return <aside className="precision-queue layout-panel" aria-label="Layout">
    <div className="queue-heading">
      <h2>Layout</h2>
      <span>{loads.length === 1 ? '1 joint' : `${loads.length} joints`}</span>
      <button type="button" className="panel-close" aria-label="Close layout" onClick={onClose}>×</button>
    </div>
    <div className="layout-scroll">
      <div className="layout-tools" role="group" aria-label="Drawing tool">
        {tools.map(([id, label]) => <button key={id} type="button" aria-pressed={tool === id} disabled={locked} onClick={() => session.chooseTool(id)}>{label}</button>)}
      </div>
      <p className="layout-hint" role="status">{toolHints[tool]}</p>
      {tool === 'cable' && <div className="layout-actions" role="group" aria-label="Points the cable runs through">
        {layout.points.map(item => <button key={item.id} type="button" disabled={locked || item.id === session.via.at(-1)} aria-label={`Run through ${item.name}`}
          onClick={() => session.click({ pointId: item.id, lineId: null, atMm: item.atMm })}>{item.name}</button>)}
      </div>}
      {tool === 'cable' && session.via.length > 0 && <div className="layout-actions">
        <span>{session.via.map(nameOf).join(' → ')}</span>
        <button type="button" disabled={session.via.length < 2} onClick={() => session.finishCable()}>Finish cable</button>
      </div>}
      <div className="layout-actions">
        <button type="button" disabled={locked} onClick={() => addFromHere()}>{layout.standIns.length ? `Add link from ${point?.name ?? 'the end'}` : 'Add a first link'}</button>
        <button type="button" disabled={locked} onClick={() => change(current => {
          const made = addPoint(current, point ? [point.atMm[0], point.atMm[1], point.atMm[2] + 100] : [0, 0, 200], { fixed: true });
          session.select(made.pointId);
          return made.assembly;
        }, 'Add anchor', 'Added a fixed anchor point, such as for a cable.')}>Add anchor point</button>
      </div>
      <label className="layout-check"><input type="checkbox" checked={!session.hidden} onChange={event => session.setHidden(!event.target.checked)} />Show the layout in the view</label>

      {loads.length > 0 && session.loadContext && <LiftReadoutCard assembly={assembly} context={session.loadContext} units={units} locked={locked}
        onSetLoad={kg => change(current => setLiftLoad(current, kg), 'Set lifting load', kg === null ? 'The load in the hand is back to 25 lb.' : `The motors are checked with ${poundsText(kg)} in the hand.`)} />}

      {loads.length > 0 && <section aria-label="Joints">
        <h3>Joints</h3>
        {reachMm > 0 && <p className="layout-note">Reach, stretched out <strong>{units.text('length', Math.round(reachMm * 10) / 10)}</strong></p>}
        <ul className="layout-list">
          {loads.map(item => <li key={item.pointId}>
            <button type="button" className="layout-row" aria-pressed={selected === item.pointId} onClick={() => session.select(item.pointId)}>
              <span>{item.name}</span>
              <span className="layout-figure">{jointFigure(item, units)}</span>
              <JointState load={item} />
            </button>
          </li>)}
        </ul>
        <LiftingNote loads={loads} />
        <p className="layout-note">A rough static estimate with each arm held level, not a dynamic analysis. A link with no mass is weighed from its mass for each metre where it has one, otherwise from its size: as solid PLA, or as the tube and material set for it.</p>
      </section>}

      {budget && <MassBudgetSection budget={budget} units={units} locked={locked} session={session} />}

      {point && <Selected title={point.name} removeLabel={`Delete ${point.name}`} locked={locked} onRemove={session.remove}>
        {load && <JointDetail load={load} units={units} locked={locked} onBrowse={onBrowseMotors} onMount={(itemId, name, ratio) => session.mountMotor(point.id, itemId, name, ratio)}
          onRatio={ratio => load.motor && change(current => setGearRatio(current, load.motor!.id, ratio), 'Set gear ratio', `Set the reduction on ${point.name}.`)} />}
        <Name label="Name" value={point.name} disabled={locked} onApply={name => change(current => updatePoint(current, point.id, { name }), 'Rename point', `Renamed to ${name}.`)} />
        <label className="layout-field is-wide"><span>Joint</span>
          <select value={motionValue(point)} disabled={locked} onChange={event => {
            const picked = motions.find(item => item.value === event.target.value);
            change(current => updatePoint(current, point.id, { joint: picked?.joint ?? null }), 'Change joint',
              picked ? `${point.name} ${picked.label.toLowerCase()}.` : `${point.name} is rigid now.`);
          }}>
            <option value="rigid">Rigid, no joint</option>
            {motions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            {motionValue(point) === 'other' && <option value="other">On its own axis</option>}
          </select>
        </label>
        <div className="layout-fields">
          {(['X', 'Y', 'Z'] as const).map((axis, i) => <Figure key={axis} label={axis} quantity="length" value={point.atMm[i]!} units={units} disabled={locked}
            onApply={value => value !== null && change(current => movePoint(current, point.id, point.atMm.map((was, at) => at === i ? value : was) as unknown as Vec3), 'Move point', `Moved ${point.name}.`)} />)}
        </div>
        <label className="layout-check"><input type="checkbox" checked={Boolean(point.fixed)} disabled={locked}
          onChange={event => change(current => updatePoint(current, point.id, { fixed: event.target.checked }), event.target.checked ? 'Fix point' : 'Free point',
            event.target.checked ? `${point.name} is fixed to the ground.` : `${point.name} is free of the ground.`)} />Fixed to the ground</label>
      </Selected>}

      {standIn && <StandInDetail item={standIn} assembly={assembly} session={session} units={units} locked={locked} onOpenPart={onOpenPart} />}

      {cable && <CableDetail key={cable.id} cable={cable} session={session} units={units} locked={locked} />}

      <section aria-label="Stand-ins">
        <h3>Stand-ins</h3>
        {!layout.standIns.length && <p className="layout-note">Nothing drawn yet. Draw a link in the view, or add one here.</p>}
        <ul className="layout-list">
          {layout.standIns.map((item, i) => <li key={item.id} className="layout-standin">
            <button type="button" className="layout-row" aria-pressed={selected === item.id} onClick={() => session.select(item.id)}>
              <span>{item.name}</span>
              <span className="layout-figure">{isLink(item) ? units.text('length', Math.round(linkLengthMm(layout, item) * 10) / 10) : 'Envelope'}</span>
              {bodyOf(assembly, item.id) && <span className="layout-tag">Part</span>}
            </button>
            <button type="button" className="layout-icon" aria-label={`Move ${item.name} up`} disabled={locked || i === 0} onClick={() => change(current => reorderStandIn(current, item.id, -1), 'Reorder', `Moved ${item.name} up.`)}><ChevronUp aria-hidden="true" /></button>
            <button type="button" className="layout-icon" aria-label={`Move ${item.name} down`} disabled={locked || i === layout.standIns.length - 1} onClick={() => change(current => reorderStandIn(current, item.id, 1), 'Reorder', `Moved ${item.name} down.`)}><ChevronDown aria-hidden="true" /></button>
          </li>)}
        </ul>
        {groups.length > 0 && <>
          <p className="layout-note">Groups of the part plan not drawn yet:</p>
          <ul className="layout-motors" aria-label="Groups not drawn yet">
            {groups.map(group => <li key={group.id}>
              <span>{group.name}</span>
              <button type="button" disabled={locked} aria-label={`Draw ${group.name}`} onClick={() => addFromHere(group)}>Draw</button>
            </li>)}
          </ul>
        </>}
      </section>

      {layout.cables.length > 0 && <section aria-label="Cables">
        <h3>Cables</h3>
        <ul className="layout-list">
          {layout.cables.map(drawn => { const strung = (session.tensioned ?? layout).cables.find(entry => entry.id === drawn.id) ?? drawn; return <li key={drawn.id} className="layout-standin">
            <button type="button" className="layout-row" aria-pressed={selected === drawn.id} onClick={() => session.select(drawn.id)}>
              <span>{drawn.name}</span><span className="layout-figure">{units.text('force', strung.tensionN)}</span>
              <CableState judged={judgeCable(session.tensioned ?? layout, strung, units, session.safetyFactor)} />
            </button>
            <button type="button" className="layout-icon" aria-label={`Delete ${drawn.name}`} disabled={locked} onClick={() => change(current => removeCable(current, drawn.id), 'Delete cable', `Deleted ${drawn.name}.`)}><Trash2 aria-hidden="true" /></button>
          </li>; })}
        </ul>
      </section>}

      <section aria-label="Starter layouts">
        <h3>Starters</h3>
        <p className="layout-note">A machine already drawn, to change as you like. Drag one into the view, or choose Add and click where it goes.</p>
        <ul className="layout-list">
          {starterLayouts.map(starter => <li key={starter.templateId} className="layout-starter" draggable={!locked}
            onDragStart={event => {
              event.dataTransfer.setData(STARTER_DRAG, starter.templateId);
              event.dataTransfer.effectAllowed = 'copy';
              onDragStarter(starter.templateId);
            }}
            onDragEnd={() => onDragStarter(null)}>
            <div><strong>{starter.name}</strong><span>{starter.hint}</span></div>
            <button type="button" disabled={locked} aria-label={`Add the ${starter.name} starter`} onClick={() => onAddStarter(starter.templateId)}>Add</button>
          </li>)}
        </ul>
      </section>
    </div>
  </aside>;
}

function CableState({ judged: { state, caution } }: { judged: CableJudgement }) {
  if (state === 'note') return <span className="layout-tag">Slack</span>;
  if (state === 'not-checked') return <span className="layout-tag">Not checked</span>;
  return <span className={`layout-tag ${state === 'pass' ? 'is-pass' : 'is-fail'}`}>{state === 'fail' ? 'Fails' : caution ? 'Holds - read first' : 'Holds'}</span>;
}

/** Whether the list's verdicts count a person lifting, for an arm. */
function LiftingNote({ loads }: { loads: JointLoad[] }) {
  const judged = loads.filter(load => load.verdict && load.need!.forPerson);
  if (!judged.length) return null;
  const lifting = judged.filter(load => load.need!.lift).length;
  const load = poundsText(judged[0]!.need!.liftKg);
  if (lifting === judged.length) return <p className="layout-note">These motor verdicts include the {load} lifting case.</p>;
  return <p className="layout-note is-warning">{lifting ? `The ${load} lifting case is included at only some of these joints: select a joint to see.`
    : `The ${load} lifting case is not included at these joints: select a joint to see why.`}</p>;
}

function JointState({ load }: { load: JointLoad }) {
  if (load.why || load.kind === 'slides') return null;
  if (!load.motor) return <span className="layout-tag">No motor</span>;
  if (!load.state) return <span className="layout-tag">Not rated</span>;
  if (load.state === 'not-checked') return <span className="layout-tag">Not checked</span>;
  return <span className={`layout-tag ${load.state === 'pass' ? 'is-pass' : 'is-fail'}`}>{load.state === 'pass' ? 'Motor holds' : 'Motor short'}</span>;
}

function JointDetail({ load, units, locked, onMount, onRatio, onBrowse }: {
  load: JointLoad; units: Units; locked: boolean; onMount: (itemId: string, name: string, ratio: number) => void; onRatio: (ratio: number) => void; onBrowse: () => void;
}) {
  if (load.why) return <p className="layout-note is-warning">{load.why}</p>;
  const leftOut = load.missing.length > 0 && <p className="layout-note is-warning">{leftOutOf(load)} The total is only a floor.</p>;
  if (load.kind === 'slides') {
    return <>
      <p className="layout-note">Holding it takes {jointFigure(load, units)} along its axis. A screw or rack's motor torque is not worked out here.</p>
      {leftOut}
    </>;
  }
  const need = load.need!;
  return <div className="layout-joint">
    <dl>
      <div><dt>Needs at its worst pose</dt><dd>{torqueLabel(units, need.totalNm)}</dd></div>
      {need.lift && <div><dt>With the design's own payload only</dt><dd>{torqueLabel(units, need.designNm)}</dd></div>}
      {!need.lift && <>
      <div><dt>Weight beyond ({units.text('mass', need.beyondKg)})</dt><dd>{torqueLabel(units, need.weightNm)}</dd></div>
      {need.payloadKg ? <div><dt>{need.payloadOnJoint ? `Payload at ${units.text('length', need.leverM * 1000)}` : `Payload, held on ${need.graspName}`}</dt><dd>{torqueLabel(units, need.payloadNm)}</dd></div> : null}
      {load.cables.length > 0 && <div><dt>{load.cables.join(', ')}</dt><dd>{load.cableNm < 0 ? '−' : '+'}{torqueLabel(units, Math.abs(load.cableNm))}</dd></div>}
      <div><dt>Speeding up</dt><dd>{torqueLabel(units, need.accelerationNm)}</dd></div>
      </>}
      <div><dt>Reach, stretched out</dt><dd>{units.text('length', load.reachMm)}</dd></div>
    </dl>
    {need.slides.length > 0 && <p className="layout-note">Worst with {positionText(need.slides, units)}.</p>}
    {need.lift && <section className="layout-lift" aria-label={`Lifting at ${load.name}`}>
      <h3>Lifting for a person</h3>
      <ul>{liftLines(need.lift, need, units).map(line => <li key={line}>{line}</li>)}</ul>
      <p className="layout-note">{personText(need.lift, units)}</p>
    </section>}
    {leftOut}
    {load.motor && <label className="layout-field is-wide">
      <span>Gear ratio on {load.name} (:1)</span>
      <input key={load.gearRatio} inputMode="decimal" autoComplete="off" defaultValue={String(load.gearRatio)} disabled={locked}
        onBlur={event => applyRatio(event.currentTarget, load.gearRatio, onRatio)}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); applyRatio(event.currentTarget, load.gearRatio, onRatio); } }} />
    </label>}
    {need.forPerson && <p className={`layout-note ${need.lift ? '' : 'is-warning'}`}>{liftStatusText(need)}</p>}
    {load.verdict && <p className={`layout-note ${load.state === 'pass' ? '' : 'is-warning'}`}>{load.item!.name}: {load.state === 'not-checked' && 'holds so far, not counting what has no mass. '}{verdictText(load.verdict, need, units)}</p>}
    {load.state !== 'pass' && <>
      <p className="layout-note">{load.candidates.length ? load.missing.length ? 'Motors that would carry what is weighed so far:' : 'Motors that would carry it:' : 'No library motor carries it, even geared. Shorten the reach, lighten what hangs beyond, or add a counterweight or cable.'}</p>
      <ul className="layout-motors">
        {load.candidates.slice(0, 3).map(found => <li key={found.item.itemId}>
          <span>{found.item.name}{found.ratio > 1 ? `, ${found.ratio}:1` : ''}<small className="layout-motor-mass">{candidateMassText(found, units)}</small></span>
          <button type="button" disabled={locked} aria-label={`Mount ${found.item.name} on ${load.name}`} onClick={() => onMount(found.item.itemId, found.item.name, found.ratio)}>Mount</button>
        </li>)}
      </ul>
    </>}
    <button type="button" className="layout-link" onClick={onBrowse}>Drag any motor from Standard parts onto the joint</button>
  </div>;
}

function applyRatio(field: HTMLInputElement, was: number, onRatio: (ratio: number) => void) {
  const typed = Number(field.value.trim());
  if (typed === was) return;
  if (Number.isFinite(typed) && typed >= 1) onRatio(typed);
  field.value = String(was);
}

function StandInDetail({ item, assembly, session, units, locked, onOpenPart }: {
  item: StandIn; assembly: AssemblyDocument; session: LayoutSession; units: Units; locked: boolean; onOpenPart: (standInId: string) => void;
}) {
  const { change } = session;
  const layout = session.layout!;
  const placed = bodyOf(assembly, item.id);
  const part = placed && resolvePart(assembly, placed.reference);
  const measuredKg = part && part.measuredMassKg;
  const group = assembly.nodes.find(node => node.id === item.nodeId), free = undrawnGroups(assembly);
  const rename = (name: string) => change(current => updateStandIn(current, item.id, { name }), 'Rename stand-in', `Renamed to ${name}.`);
  return <Selected title={item.name} removeLabel={`Delete ${item.name}`} locked={locked} onRemove={session.remove}>
    <Name label="Name" value={item.name} disabled={locked} onApply={rename} />
    {(group || free.length > 0) && <label className="layout-field is-wide"><span>Group in the part plan</span>
      <select value={group?.id ?? ''} disabled={locked} onChange={event => change(current => updateStandIn(current, item.id, { nodeId: event.target.value || null }), 'Set group',
        event.target.value ? `${item.name} stands for ${free.find(node => node.id === event.target.value)?.name ?? item.name}.` : `${item.name} stands for no group.`)}>
        <option value="">None</option>
        {[...group ? [group] : [], ...free].map(node => <option key={node.id} value={node.id}>{node.name}</option>)}
      </select>
    </label>}
    <div className="layout-fields">
      {isLink(item) ? <>
        <Figure label="Length" quantity="length" value={linkLengthMm(layout, item)} units={units} disabled={locked}
          onApply={value => value !== null && change(current => setLinkLength(current, item.id, value), 'Set length', `Set ${item.name}'s length.`)} />
        {!item.shape.hollow && <>
          <Figure label="Width" quantity="length" value={item.shape.widthMm} units={units} disabled={locked}
            onApply={value => value !== null && change(current => updateStandIn(current, item.id, { widthMm: value }), 'Set width', `Set ${item.name}'s width.`)} />
          <Figure label="Thickness" quantity="length" value={item.shape.thicknessMm} units={units} disabled={locked}
            onApply={value => value !== null && change(current => updateStandIn(current, item.id, { thicknessMm: value }), 'Set thickness', `Set ${item.name}'s thickness.`)} />
        </>}
      </> : item.shape.kind === 'box' && (['X size', 'Y size', 'Z size'] as const).map((label, i) => <Figure key={label} label={label} quantity="length" value={(item.shape as { sizeMm: Vec3 }).sizeMm[i]!} units={units} disabled={locked}
        onApply={value => value !== null && change(current => updateStandIn(current, item.id, { sizeMm: (item.shape as { sizeMm: Vec3 }).sizeMm.map((was, at) => at === i ? value : was) as unknown as Vec3 }), 'Set size', `Set ${item.name}'s size.`)} />)}
      <Figure label="Mass" quantity="mass" value={item.massKg ?? null} units={units} disabled={locked} empty={isLink(item) ? item.kgPerMetre === undefined ? 'from size' : 'from g/m' : 'not stated'}
        onApply={value => change(current => updateStandIn(current, item.id, { massKg: value }), 'Set mass', `Set ${item.name}'s mass.`)} />
      {isLink(item) && <Plain label="Per metre (g/m)" value={item.kgPerMetre === undefined ? null : item.kgPerMetre * 1000} min={0} max={10000000} empty="not stated" disabled={locked}
        onApply={value => change(current => updateStandIn(current, item.id, { kgPerMetre: value === null ? null : value / 1000 }), 'Set mass per metre', `Set ${item.name}'s mass for each metre.`)} />}
    </div>
    {(item.massKg !== undefined || item.kgPerMetre !== undefined) && <label className="layout-check"><input type="checkbox" checked={Boolean(item.allowance)} disabled={locked}
      onChange={event => change(current => updateStandIn(current, item.id, { allowance: event.target.checked }), event.target.checked ? 'Mark as allowance' : 'Mark as chosen part',
        event.target.checked ? `${item.name}'s mass is an allowance.` : `${item.name}'s mass is a part chosen.`)} />An allowance, not a part chosen</label>}
    {isLink(item) && item.massKg === undefined && item.kgPerMetre !== undefined && <p className="layout-note">Weighed at {units.text('mass', item.kgPerMetre * linkLengthMm(layout, item) / 1000)} for its length, from its mass for each metre.</p>}
    {isLink(item) && item.massKg !== undefined && item.kgPerMetre !== undefined && <p className="layout-note">The mass stated here is used, not the mass for each metre.</p>}
    {isLink(item) && <LinkSection item={item} assembly={assembly} session={session} units={units} locked={locked} part={part || undefined} />}
    <div className="layout-actions">
      {placed ? <button type="button" disabled={locked} onClick={() => onOpenPart(item.id)}>Open part</button>
        : <button type="button" className="is-primary" disabled={locked || Boolean(isLink(item) && item.shape.hollow)} onClick={() => session.turnInto(item.id)}>Turn into part</button>}
    </div>
    {isLink(item) && item.shape.hollow && !placed && <p className="layout-note">A tube is bought as stock, so there is no printed part to start from it. It stays a tube here, weighed and checked by its section.</p>}
    {placed && <p className="layout-note">Its part follows the stand-in: {isLink(item) ? 'changing the length changes the part.' : 'it stays on this envelope.'}</p>}
    {placed && standInSpeaks(layout, item) && <p className="layout-note">{measuredKg === undefined
      ? 'The joints and the machine mass count the mass given here until the part has a measured weight.'
      : `The joints and the machine mass count the part's measured weight, ${units.text('mass', measuredKg)}, instead of the mass given here.`}</p>}
  </Selected>;
}
