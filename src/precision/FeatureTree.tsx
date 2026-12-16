import { useEffect } from 'react';
import { stateNames } from './SketchBrowser';
import { lengthText, type Modeling } from './useModeling';
import { useRovingTree } from './useRovingTree';

interface RowProps {
  glyph: string;
  label: string;
  detail?: string;
  selected?: boolean;
  onSelect: () => void;
  onOpen?: () => void;
  visible?: boolean;
  /** Names the thing in the show/hide button. */
  subject?: string;
  onToggle?: () => void;
  locked: boolean;
}

function Row({ glyph, label, detail, selected, onSelect, onOpen, visible, subject, onToggle, locked }: RowProps) {
  return <div className={`tree-row${selected ? ' is-selected' : ''}${visible === false ? ' is-hidden' : ''}`}>
    <button type="button" className="tree-item" data-tree-item="" aria-current={selected ? 'true' : undefined} disabled={locked}
      onClick={onSelect} onDoubleClick={onOpen}>
      <span className={`tree-glyph glyph-${glyph}`} aria-hidden="true" />
      <span className="tree-label">{label}</span>
      {detail && <><span className="sr-only">, </span><span className="tree-detail">{detail}</span></>}
    </button>
    {onToggle && <button type="button" className="tree-toggle" disabled={locked} aria-pressed={!visible}
      aria-label={`Hide ${subject}`} title={`${visible ? 'Hide' : 'Show'} ${subject} (H when selected)`} onClick={onToggle}>
      {visible ? 'Hide' : 'Show'}
    </button>}
  </div>;
}

/** The model tree. Its selection is the viewport's selection. */
export function FeatureTree({ modeling, loading }: { modeling: Modeling; loading: boolean }) {
  const { document, part, units, sketch, extrusion, visibility, selection, sketching: locked } = modeling;
  // A new selection takes the tab stop with it.
  const roving = useRovingTree<HTMLElement>(JSON.stringify(selection && [selection.kind, selection.id]));
  const is = (kind: 'solid' | 'sketch' | 'plane', id: string) => selection?.kind === kind && selection.id === id;

  // A pick in the viewport may select a row that is scrolled out of sight.
  useEffect(() => {
    roving.ref.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selection, roving.ref]);

  return <nav {...roving} className="feature-tree" aria-label="Feature tree" aria-describedby="tree-keys">
    <span id="tree-keys" className="sr-only">Up and down arrows move between rows. Right arrow reaches Show or Hide.</span>
    <h2>{document?.kind === 'assembly' ? 'Components' : 'Features'}</h2>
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
      {sketch && <li>
        <Row glyph="sketch" label={sketch.name} detail={modeling.analysis ? stateNames[modeling.analysis.state] : undefined} locked={locked} selected={is('sketch', sketch.id)}
          onSelect={() => modeling.select({ kind: 'sketch', id: sketch.id })} onOpen={modeling.editSketch}
          visible={visibility!.sketch(sketch.id)} subject="sketch"
          onToggle={() => modeling.setVisible({ kind: 'sketch', id: sketch.id }, !visibility!.sketch(sketch.id))} />
      </li>}
      {part.features.filter(feature => feature.kind !== 'sketch').map(feature => <li key={feature.id}>
        <Row glyph="solid" label={feature.name} detail={feature === extrusion ? `${lengthText(extrusion.depthMm, units)} ${units}` : undefined}
          locked={locked} selected={part.body?.featureId === feature.id && is('solid', part.body.id)}
          onSelect={() => { if (part.body) modeling.select({ kind: 'solid', id: part.body.id }); }}
          visible={visibility!.body} subject="solid"
          onToggle={() => modeling.setVisible({ kind: 'body' }, !visibility!.body)} />
      </li>)}
    </ul>}

    {part && !part.features.length && <p className="tree-empty">{part.proposals.some(item => item.status === 'pending')
      ? 'No features yet. Accept a proposal or start with a sketch.' : 'No features yet. Start with a sketch.'}</p>}

    {document?.kind === 'assembly' && (document.instances.length
      ? <ul>{document.instances.map(instance => <li key={instance.id}>
        <Row glyph="solid" label={instance.name} locked={locked} selected={is('solid', instance.id)}
          onSelect={() => modeling.select({ kind: 'solid', id: instance.id })} />
      </li>)}</ul>
      : <p className="tree-empty">No components in this assembly.</p>)}

    {document?.kind === 'assembly' && document.mates.length > 0 && <>
      <h2 id="joints-title">Joints</h2>
      <ul aria-labelledby="joints-title">{document.mates.map(mate => <li key={mate.id} className="tree-row tree-joint">
        <span className="tree-glyph glyph-joint" aria-hidden="true" />
        <span className="tree-label">{mate.name}</span>
        <span className="sr-only">, </span><span className="tree-detail">{mate.kind}, not solved</span>
      </li>)}</ul>
    </>}
  </nav>;
}
