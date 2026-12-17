import { useEffect, useId } from 'react';
import { CheckMark, type CheckMarkData } from '../checks/CheckMark';
import { jointText } from './AssemblyPanels';
import { isModifier, isStandardPart, resolvePart, type AssemblyInstance } from './documents';
import { NewerRevision } from './NewerRevision';
import { stateNames } from './SketchBrowser';
import { SystemTreeView } from './SystemTreeView';
import { builtTree, type TreeEntry } from './systemTree';
import type { NodeModel } from './nodeParts';
import { studyFor, studyStatus, subjectOf } from './studies';
import { mateValues } from './mates';
import { componentMotions, roleStates, type ComponentMotion } from './motion';
import { featureDetail, lengthText, type Modeling } from './useModeling';
import { useRovingTree } from './useRovingTree';

interface RowProps {
  glyph: string;
  label: string;
  detail?: string;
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
  /** A check of the component fails or is out of date. */
  check?: CheckMarkData;
  locked: boolean;
}

function Row({ glyph, label, detail, selected, onSelect, onOpen, visible, failed, column, subject, onToggle, study, newer, check, locked }: RowProps) {
  const newerId = useId(), checkId = useId();
  return <div className={`tree-row${selected ? ' is-selected' : ''}${visible === false ? ' is-hidden' : ''}${failed ? ' is-failed' : ''}`}>
    <button type="button" className="tree-item" data-tree-item="" aria-current={selected ? 'true' : undefined} disabled={locked}
      aria-describedby={[check && checkId, newer && newerId].filter(Boolean).join(' ') || undefined} onClick={onSelect} onDoubleClick={onOpen}>
      <span className={`tree-glyph glyph-${glyph}`} aria-hidden="true" />
      <span className="tree-label">{label}</span>
      {detail && <><span className="sr-only">, </span><span className="tree-detail">{detail}</span></>}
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

/** The model tree. Its selection is the viewport's selection. */
export function FeatureTree({ modeling, loading, busy, nodeId, onSelectNode, onOpenNode, treeParts, progress, solved, checks, nodeChecks }: {
  modeling: Modeling; loading: boolean;
  /** A document is being read or written. */
  busy: boolean;
  /** The selected system tree node of an assembly. */
  nodeId: string | null;
  onSelectNode: (id: string) => void;
  onOpenNode: (id: string) => void;
  /** The system tree nodes that stand for a part. */
  treeParts: { entry: TreeEntry; model: NodeModel }[];
  /** How far each node's part has come, by node id. */
  progress: ReadonlyMap<string, string>;
  /** The studied components, or null for the open part, with a current solver result. */
  solved: ReadonlySet<string | null>;
  /** What the checks say about each component, by component id. */
  checks: ReadonlyMap<string, CheckMarkData>;
  /** The same for each system tree node, by node id. */
  nodeChecks: ReadonlyMap<string, CheckMarkData>;
}) {
  const { document, part, units, extrusion, visibility, selection, failure, sketching: locked, assembling } = modeling;
  const assembly = assembling.shown;
  const failedAt = failure ? part?.features.findIndex(item => item.id === failure.featureId) ?? -1 : -1;
  // A new selection takes the tab stop with it.
  const roving = useRovingTree<HTMLElement>(JSON.stringify(selection && [selection.kind, selection.id]));
  const is = (kind: 'solid' | 'sketch' | 'plane' | 'feature' | 'mate' | 'port', id: string) => selection?.kind === kind && selection.id === id;
  const connectors = part?.ports.filter(port => port.kind === 'electrical') ?? [];

  // A pick in the viewport may select a row that is scrolled out of sight.
  useEffect(() => {
    roving.ref.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selection, roving.ref]);

  const motions = assembly && componentMotions(assembly);
  const built = document?.kind === 'assembly' && document.nodes.length ? builtTree(document) : [];
  const isStandard = (instance: AssemblyInstance) =>
    document?.kind === 'assembly' && isStandardPart(resolvePart(document, instance.reference));
  const newerThan = (instanceId: string) => {
    const part = assembling.newer.get(instanceId);
    return part && { revision: part.revision, busy, onUpdate: () => assembling.update(instanceId, part) };
  };
  // A node is marked when any component standing for it is behind.
  const outdatedNodes = new Map(treeParts.flatMap(({ entry, model }) => {
    const behind = model.instances.find(instance => assembling.newer.has(instance.id));
    return behind ? [[entry.node.id, newerThan(behind.id)!] as const] : [];
  }));
  const statusOf = (instanceId: string | null) => {
    const subject = document && subjectOf(document, instanceId);
    return subject ? studyStatus(document, instanceId, modeling.facesOf(subject.part).known, solved.has(instanceId)) : 'No study';
  };

  return <nav {...roving} className="feature-tree" aria-label="Feature tree" aria-describedby="tree-keys">
    <span id="tree-keys" className="sr-only">Up and down arrows move between rows. Right arrow reaches Show, Hide, the row’s study or its update.</span>
    {built.length > 0 && <>
      <h2>System tree</h2>
      <SystemTreeView entries={built} label="System tree" selectedId={nodeId} onSelect={onSelectNode} onOpen={onOpenNode} progress={progress} newer={outdatedNodes} checks={nodeChecks} />
    </>}
    {(!built.length || (document?.kind === 'assembly' && document.instances.length > 0))
      && <h2>{document?.kind === 'assembly' ? 'Components' : 'Features'}</h2>}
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
        if (isModifier(feature)) {
          const broken = failure?.featureId === feature.id, unbuilt = failedAt >= 0 && position > failedAt;
          return <li key={feature.id}>
            <Row glyph={feature.kind} label={feature.name} failed={broken} column
              detail={broken ? 'Failed' : unbuilt ? 'Not built' : featureDetail(feature, units).split(', ')[0]}
              locked={locked} selected={is('feature', feature.id)}
              onSelect={() => modeling.select({ kind: 'feature', id: feature.id })} onOpen={() => modeling.openFeature(feature.kind, feature.id)} />
          </li>;
        }
        return <li key={feature.id}>
          <Row glyph="solid" label={feature.name} detail={feature === extrusion ? `${lengthText(extrusion.depthMm, units)} ${units}` : undefined}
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
      <h2 id="connectors-title" className="tree-section">Connectors</h2>
      <ul aria-labelledby="connectors-title">{connectors.map(port => <li key={port.id}>
        <Row glyph="port" label={port.name} detail={`${port.pins.length} ${port.pins.length === 1 ? 'pin' : 'pins'}`} locked={locked} selected={is('port', port.id)}
          onSelect={() => modeling.select({ kind: 'port', id: port.id })} onOpen={() => modeling.openConnector(port.id)} />
      </li>)}</ul>
    </>}

    {part?.body && <>
      <h2 className="tree-section">Analysis</h2>
      <ul><li>
        <Row glyph="study" label="Study" detail={statusOf(null)} locked={locked}
          onSelect={() => modeling.setStudying({ instanceId: null })} />
      </li></ul>
    </>}

    {assembly && (assembly.instances.length
      ? <ul>{assembly.instances.map(instance => <li key={instance.id}>
        <Row glyph="solid" label={instance.name} locked={locked} selected={is('solid', instance.id)} newer={newerThan(instance.id)} check={checks.get(instance.id)}
          detail={[roleState(motions!.get(instance.id)!.role), isStandard(instance) && 'standard'].filter(Boolean).join(' · ') || undefined}
          onSelect={() => modeling.select({ kind: 'solid', id: instance.id })}
          // A standard part has nothing to analyze, so it offers no way in unless a study is left over.
          study={isStandard(instance) && !studyFor(assembly, instance.id) ? undefined
            : { status: statusOf(instance.id), onOpen: () => { modeling.select({ kind: 'solid', id: instance.id }); modeling.setStudying({ instanceId: instance.id }); } }} />
      </li>)}</ul>
      : !built.length && <p className="tree-empty">No components in this assembly.</p>)}

    {assembly && assembly.instances.length > 0 && <>
      <h2 id="mates-title" className="tree-section">Mates</h2>
      {assembly.mates.length
        ? <ul aria-labelledby="mates-title" className="tree-mates">{assembly.mates.map(mate => <li key={mate.id}>
          <Row glyph="mate" label={mate.name} detail={jointText(mate, mateValues(assembly, mate), units)} locked={locked} selected={is('mate', mate.id)}
            onSelect={() => modeling.select({ kind: 'mate', id: mate.id })} />
        </li>)}</ul>
        : <p className="tree-empty">No mates yet. Components move only when mated.</p>}
    </>}
  </nav>;
}
