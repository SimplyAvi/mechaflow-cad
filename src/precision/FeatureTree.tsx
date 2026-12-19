import { useEffect, useId, useState } from 'react';
import { CheckMark, type CheckMarkData } from '../checks/CheckMark';
import { jointText } from './AssemblyPanels';
import { isModifier, isStandardPart, isBoss, resolvePart, type AssemblyInstance, type FastenerReference, type PartDocument } from './documents';
import { springSeriesInfo } from '../library/fittingStandards';
import { isFastenerPart } from '../library/fasteners';
import { NewerRevision } from './NewerRevision';
import { stateNames } from './SketchBrowser';
import { studyFor, studyStatus, subjectOf } from './studies';
import { useUnits } from '../units/UnitsContext';
import { mateValues } from './mates';
import { jointSentence } from './relations';
import { componentMotions, roleStates, type ComponentMotion } from './motion';
import { featureDetail, lengthText, type Modeling } from './useModeling';
import type { AuthoringUnit } from '../types';
import { useRovingTree } from './useRovingTree';

interface RowProps {
  glyph: string;
  label: string;
  detail?: string;
  /** A sentence under the name, part of the row's button. */
  note?: string;
  /** The row is pointed at or focused, or (false) let go. */
  onPeek?: (on: boolean) => void;
  selected?: boolean;
  onSelect: () => void;
  onOpen?: () => void;
  visible?: boolean;
  failed?: boolean;
  /** Leave room where the other rows have a show/hide button. */
  column?: boolean;
  /** Names the thing in the show/hide button. */
  subject?: string;
  onToggle?: () => void;
  /** The component's study: its status, and the way into it. */
  study?: { status: string; onOpen: () => void };
  /** The component's part has been saved since it was placed. */
  newer?: { revision: number; busy: boolean; onUpdate: () => void };
  /** The row's features, shown below it when open. Keys open and close it. */
  expand?: { open: boolean; onToggle: () => void };
  /** Keeps the row's name in line with rows that can open. */
  aligned?: boolean;
  /** A check of the component fails or is out of date. */
  check?: CheckMarkData;
  locked: boolean;
}

function Row({ glyph, label, detail, note, onPeek, selected, onSelect, onOpen, visible, failed, column, subject, onToggle, study, newer, expand, aligned, check, locked }: RowProps) {
  const newerId = useId(), checkId = useId();
  return <div className={`tree-row${selected ? ' is-selected' : ''}${visible === false ? ' is-hidden' : ''}${failed ? ' is-failed' : ''}`}
    onPointerEnter={onPeek && (() => onPeek(true))} onPointerLeave={onPeek && (() => onPeek(false))}
    onFocus={onPeek && (() => onPeek(true))} onBlur={onPeek && (() => onPeek(false))}>
    {/* The keyboard opens a row with Right and closes it with Left, so this is for the pointer. */}
    {expand && <button type="button" className="tree-expander" tabIndex={-1} aria-hidden="true" disabled={locked} onClick={expand.onToggle}>
      <span className={`tree-chevron${expand.open ? ' is-open' : ''}`} />
    </button>}
    {!expand && aligned && <span className="tree-expander-space" />}
    <button type="button" className={`tree-item${note ? ' has-note' : ''}`} data-tree-item="" aria-current={selected ? 'true' : undefined} disabled={locked}
      aria-expanded={expand?.open} aria-describedby={[check && checkId, newer && newerId].filter(Boolean).join(' ') || undefined} onClick={onSelect} onDoubleClick={onOpen}>
      <span className={`tree-glyph glyph-${glyph}`} aria-hidden="true" />
      <span className="tree-label" title={label}>{label}</span>
      {detail && <><span className="sr-only">, </span><span className="tree-detail">{detail}</span></>}
      {note && <><span className="sr-only">. </span><span className="tree-note">{note}</span></>}
    </button>
    {/* Keeps a feature's value in the same column as its neighbours'. */}
    {!onToggle && column && <span className="tree-toggle-space" />}
    {onToggle && <button type="button" className="tree-toggle" disabled={locked} aria-pressed={!visible}
      aria-label={`Hide ${subject}`} title={`${visible ? 'Hide' : 'Show'} ${subject} (H when selected)`} onClick={onToggle}>
      {visible ? 'Hide' : 'Show'}
    </button>}
    {check && <CheckMark id={checkId} mark={check} className="tree-check" />}
    {study && <button type="button" className={`tree-toggle tree-study ${studyClass(study.status)}`} disabled={locked}
      aria-label={`Study of ${label}: ${study.status}`} title={`Study of ${label}: ${study.status}`} onClick={study.onOpen}>{study.status}</button>}
    {newer && <NewerRevision id={newerId} name={label} revision={newer.revision} disabled={locked || newer.busy}
      onUpdate={event => {
        // The button leaves with the mark, so focus goes back to its row first.
        event.currentTarget.closest('.tree-row')!.querySelector<HTMLElement>('[data-tree-item]')!.focus();
        newer.onUpdate();
      }} />}
  </div>;
}

const roleState = (role: ComponentMotion['role']) =>
  role ? roleStates[role] : 'Not solved';
const studyClass = (status: string) => `is-${status.toLowerCase().replaceAll(' ', '-')}`;

/** The short of what a standard part feature is made of, beside a name that says its size. */
function fastenerDetail(standard: FastenerReference): string {
  switch (standard.component) {
    case 'screw': return standard.grade === 'tapping' ? 'hardened' : standard.grade;
    case 'pin': return standard.grade === 'St' ? 'steel' : standard.grade;
    case 'insert': return 'brass';
    case 'rivet': return `class ${standard.strengthClass}`;
    case 'spring': return springSeriesInfo[standard.series].color;
    case 'coupling': return `${standard.spider} spider`;
  }
}

/** A part's features, listed under the component that holds it. */
function ComponentFeatures({ part, units, label }: { part: PartDocument; units: AuthoringUnit; label: string }) {
  const system = useUnits();
  return <ul className="tree-features" aria-label={`Features of ${label}`}>
    {part.features.map(feature => {
      const detail = feature.kind === 'sketch' ? undefined
        : isModifier(feature) || feature.kind === 'plane' ? featureDetail(feature, units).split(', ')[0]
          : feature.kind === 'extrude' ? system.text('length', feature.depthMm)
            : feature.kind === 'revolve' || feature.kind === 'loft' ? featureDetail(feature, units) : undefined;
      return <li key={feature.id} className="tree-row tree-feature">
        <span className={`tree-glyph glyph-${feature.kind === 'imported-primitive' || feature.kind === 'extrude' ? 'solid' : feature.kind}`} aria-hidden="true" />
        <span className="tree-label">{feature.name}</span>
        {detail && <><span className="sr-only">, </span><span className="tree-detail">{detail}</span></>}
      </li>;
    })}
  </ul>;
}

/** The model tree. Its selection is the viewport's selection. For a part it lists the features;
 * for an assembly the components, the fasteners among them, and the mates. */
export function FeatureTree({ modeling, loading, busy, solved, checks }: {
  modeling: Modeling; loading: boolean;
  /** A document is being read or written. */
  busy: boolean;
  /** The studied components, or null for the open part, with a current solver result. */
  solved: ReadonlySet<string | null>;
  /** What the checks say about each component, by component id. */
  checks: ReadonlyMap<string, CheckMarkData>;
}) {
  const { document, part, units, visibility, selection, failure, sketching: locked, assembling } = modeling;
  const assembly = assembling.shown;
  const failedAt = failure ? part?.features.findIndex(item => item.id === failure.featureId) ?? -1 : -1;
  // A new selection takes the tab stop with it.
  const roving = useRovingTree<HTMLElement>(JSON.stringify(selection && [selection.kind, selection.id]));
  const is = (kind: 'solid' | 'sketch' | 'plane' | 'feature' | 'mate' | 'port', id: string) => selection?.kind === kind && selection.id === id;
  const connectors = part?.ports.filter(port => port.kind === 'electrical') ?? [];
  // The components whose features are listed.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggleOpen = (id: string) => setOpened(current => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  // A pick in the viewport may select a row that is scrolled out of sight.
  useEffect(() => {
    roving.ref.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selection, roving.ref]);

  const motions = assembly && componentMotions(assembly);
  const partOf = (instance: AssemblyInstance) => document?.kind === 'assembly' ? resolvePart(document, instance.reference) : null;
  const isStandard = (instance: AssemblyInstance) => {
    const found = partOf(instance);
    return found !== null && isStandardPart(found);
  };
  const isFastener = (instance: AssemblyInstance) => {
    const found = partOf(instance);
    return found !== null && isFastenerPart(found);
  };
  const newerThan = (instanceId: string) => {
    const part = assembling.newer.get(instanceId);
    return part && { revision: part.revision, busy, onUpdate: () => assembling.update(instanceId, part) };
  };
  const statusOf = (instanceId: string | null) => {
    const subject = document && subjectOf(document, instanceId);
    return subject ? studyStatus(document, instanceId, modeling.facesOf(subject.part).known, solved.has(instanceId)) : 'No study';
  };
  const componentRows = (instances: AssemblyInstance[], group: 'components' | 'fasteners') => <ul aria-labelledby={`${group}-title`}>{instances.map(instance => {
    const found = partOf(instance);
    // A bought part has no features of the user's to list.
    const listed = found && !isStandardPart(found) && found.features.length > 0 ? found : null;
    const open = opened.has(instance.id);
    return <li key={instance.id}>
      <Row glyph="solid" label={instance.name} locked={locked} selected={is('solid', instance.id)} newer={newerThan(instance.id)} check={checks.get(instance.id)} aligned
        detail={[roleState(motions!.get(instance.id)!.role), isStandard(instance) && 'standard'].filter(Boolean).join(' · ') || undefined}
        expand={listed ? { open, onToggle: () => toggleOpen(instance.id) } : undefined}
        onSelect={() => modeling.select({ kind: 'solid', id: instance.id })}
        onPeek={on => assembling.peek(on ? { kind: 'component', id: instance.id } : null)}
        // A standard part has nothing to analyze, so it offers no way in unless a study is left over.
        study={isStandard(instance) && !studyFor(assembly!, instance.id) ? undefined
          : { status: statusOf(instance.id), onOpen: () => { modeling.select({ kind: 'solid', id: instance.id }); modeling.setStudying({ instanceId: instance.id }); } }} />
      {listed && open && <ComponentFeatures part={listed} units={units} label={instance.name} />}
    </li>;
  })}</ul>;
  const fasteners = assembly?.instances.filter(isFastener) ?? [];
  const components = assembly?.instances.filter(instance => !isFastener(instance)) ?? [];

  return <nav {...roving} className="feature-tree" aria-label="Feature tree" aria-describedby="tree-keys">
    <span id="tree-keys" className="sr-only">Up and down arrows move between rows. Right arrow reaches Show, Hide, the row’s study or its update.</span>
    {document && (document.kind === 'assembly' ? assembly && <h3 id="components-title">Components</h3> : <h3>Features</h3>)}
    {!document && <p className="tree-empty">{loading ? 'Loading saved documents…' : 'Open or create a document to see its tree.'}</p>}

    {part && <ul>
      <li>
        <div className="tree-row tree-heading">
          <span className="tree-label">Datum planes</span>
          <button type="button" className="tree-toggle" data-tree-item="" disabled={locked} aria-pressed={!visibility!.planes} aria-label="Hide datum planes"
            title={visibility!.planes ? 'Hide datum planes' : 'Show datum planes'}
            onClick={() => modeling.setVisible({ kind: 'planes' }, !visibility!.planes)}>{visibility!.planes ? 'Hide' : 'Show'}</button>
        </div>
        <ul>{part.datumPlanes.map(plane => <li key={plane.id}>
          <Row glyph="plane" label={`${plane.name} plane`} locked={locked} selected={is('plane', plane.id)}
            onSelect={() => modeling.select({ kind: 'plane', id: plane.id })} />
        </li>)}</ul>
      </li>
      {part.features.map((feature, position) => {
        if (feature.kind === 'sketch') {
          const shown = visibility!.sketch(feature.id);
          const state = modeling.sketchState(feature.id);
          return <li key={feature.id}>
            <Row glyph="sketch" label={feature.name} detail={state ? stateNames[state] : undefined} locked={locked} selected={is('sketch', feature.id)}
              onSelect={() => modeling.select({ kind: 'sketch', id: feature.id })} onOpen={() => modeling.editSketch()}
              visible={shown} subject={feature.name.toLowerCase()}
              onToggle={() => modeling.setVisible({ kind: 'sketch', id: feature.id }, !shown)} />
          </li>;
        }
        if (feature.kind === 'plane') {
          const shown = visibility!.plane(feature.id);
          const broken = failure?.featureId === feature.id, unbuilt = failedAt >= 0 && position > failedAt;
          return <li key={feature.id}>
            <Row glyph="plane" label={feature.name} failed={broken}
              detail={broken ? 'Failed' : unbuilt ? 'Not built' : featureDetail(feature, units).split(', ')[0]}
              locked={locked} selected={is('feature', feature.id)}
              onSelect={() => modeling.select({ kind: 'feature', id: feature.id })} onOpen={() => modeling.openFeature('plane', feature.id)}
              visible={shown} subject={feature.name.toLowerCase()}
              onToggle={() => modeling.setVisible({ kind: 'plane', id: feature.id }, !shown)} />
          </li>;
        }
        // The first extrusion, revolve or loft stands for the solid; a later boss is a feature of its own.
        if (isModifier(feature) || (isBoss(feature) && feature.id !== part.body?.featureId)) {
          const broken = failure?.featureId === feature.id, unbuilt = failedAt >= 0 && position > failedAt;
          return <li key={feature.id}>
            <Row glyph={feature.kind === 'extrude' ? 'solid' : feature.kind} label={feature.name} failed={broken} column
              detail={broken ? 'Failed' : unbuilt ? 'Not built' : featureDetail(feature, units).split(', ')[0]}
              locked={locked} selected={is('feature', feature.id)}
              onSelect={() => modeling.select({ kind: 'feature', id: feature.id })}
              onOpen={() => feature.kind === 'extrude' ? modeling.editDepth(feature.id) : modeling.openFeature(feature.kind, feature.id)} />
          </li>;
        }
        if (feature.kind === 'fastener') {
          return <li key={feature.id}>
            <Row glyph="solid" label={feature.name} detail={fastenerDetail(feature.standard)}
              locked={locked} selected={is('feature', feature.id)}
              onSelect={() => modeling.select({ kind: 'feature', id: feature.id })} onOpen={() => modeling.openFeature('fastener', feature.id)}
              visible={visibility!.body} subject="solid"
              onToggle={() => modeling.setVisible({ kind: 'body' }, !visibility!.body)} />
          </li>;
        }
        return <li key={feature.id}>
          <Row glyph="solid" label={feature.name}
            detail={feature.kind === 'extrude' ? `${lengthText(feature.depthMm, units)} ${units}` : feature.kind === 'revolve' || feature.kind === 'loft' ? featureDetail(feature, units) : undefined}
            failed={failure?.featureId === feature.id}
            onOpen={feature.kind === 'revolve' || feature.kind === 'loft' ? () => modeling.openFeature(feature.kind, feature.id) : undefined}
            locked={locked} selected={part.body?.featureId === feature.id && is('solid', part.body.id)}
            onSelect={() => { if (part.body) modeling.select({ kind: 'solid', id: part.body.id }); }}
            visible={visibility!.body} subject="solid"
            onToggle={() => modeling.setVisible({ kind: 'body' }, !visibility!.body)} />
        </li>;
      })}
    </ul>}

    {part && !part.features.length && <p className="tree-empty">{part.proposals.some(item => item.status === 'pending')
      ? 'No features yet. Accept a proposal or start with a sketch.' : 'No features yet. Start with a sketch.'}</p>}

    {connectors.length > 0 && <>
      <h3 id="connectors-title" className="tree-section">Connectors</h3>
      <ul aria-labelledby="connectors-title">{connectors.map(port => <li key={port.id}>
        <Row glyph="port" label={port.name} detail={`${port.pins.length} ${port.pins.length === 1 ? 'pin' : 'pins'}`} locked={locked} selected={is('port', port.id)}
          onSelect={() => modeling.select({ kind: 'port', id: port.id })} onOpen={() => modeling.openConnector(port.id)} />
      </li>)}</ul>
    </>}

    {part?.body && <>
      <h3 className="tree-section">Analysis</h3>
      <ul><li>
        <Row glyph="study" label="Study" detail={statusOf(null)} locked={locked}
          onSelect={() => modeling.setStudying({ instanceId: null })} />
      </li></ul>
    </>}

    {assembly && (components.length
      ? componentRows(components, 'components')
      : <p className="tree-empty">{fasteners.length ? 'No components besides fasteners.' : 'No components in this assembly.'}</p>)}

    {fasteners.length > 0 && <>
      <h3 id="fasteners-title" className="tree-section">Fasteners</h3>
      {componentRows(fasteners, 'fasteners')}
    </>}

    {assembly && assembly.instances.length > 0 && <>
      <h3 id="mates-title" className="tree-section">Mates</h3>
      {assembly.mates.length
        ? <ul aria-labelledby="mates-title" className="tree-mates">{assembly.mates.map(mate => <li key={mate.id}>
          <Row glyph="mate" label={mate.name} detail={jointText(mate, mateValues(assembly, mate), units)} note={jointSentence(assembly, mate, units)}
            locked={locked} selected={is('mate', mate.id)} onSelect={() => modeling.select({ kind: 'mate', id: mate.id })}
            onPeek={on => assembling.peek(on ? { kind: 'mate', id: mate.id } : null)} />
        </li>)}</ul>
        : <p className="tree-empty">No mates yet. Components move only when mated.</p>}
    </>}
  </nav>;
}
