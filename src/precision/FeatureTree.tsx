import { useEffect, useRef } from 'react';
import { moveFocus } from './keyboard';
import { stateNames } from './SketchBrowser';
import { lengthText, type Modeling } from './useModeling';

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
    <button type="button" className="tree-item" aria-current={selected ? 'true' : undefined} disabled={locked}
      onClick={onSelect} onDoubleClick={onOpen}>
      <span className={`tree-glyph glyph-${glyph}`} aria-hidden="true" />
      <span className="tree-label">{label}</span>
      {detail && <><span className="sr-only">, </span><span className="tree-detail">{detail}</span></>}
    </button>
    {onToggle && <button type="button" className="tree-toggle" disabled={locked} aria-pressed={!visible}
      aria-label={`Hide ${subject}`} title={`${visible ? 'Hide' : 'Show'} ${subject}`} onClick={onToggle}>
      {visible ? 'Hide' : 'Show'}
    </button>}
  </div>;
}

/** The model tree. Its selection is the viewport's selection. */
export function FeatureTree({ modeling }: { modeling: Modeling }) {
  const { document, part, units, sketch, extrusion, visibility, selection, sketching: locked } = modeling;
  const tree = useRef<HTMLElement>(null);
  const is = (kind: 'solid' | 'sketch' | 'plane', id: string) => selection?.kind === kind && selection.id === id;

  // A pick in the viewport may select a row that is scrolled out of sight.
  useEffect(() => {
    tree.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selection]);

  return <nav ref={tree} className="feature-tree" aria-label="Feature tree" onKeyDown={event => moveFocus(event, 'vertical', '.tree-item')}>
    <h2>{document?.kind === 'assembly' ? 'Components' : 'Features'}</h2>
    {!document && <p className="tree-empty">Open or create a document to see its tree.</p>}

    {part && <ul>
      <li>
        <div className="tree-row tree-heading">
          <span className="tree-label">Datum planes</span>
          <button type="button" className="tree-toggle" disabled={locked} aria-pressed={!visibility!.planes} aria-label="Hide datum planes"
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

    {part && !part.features.length && <p className="tree-empty">No features yet. Start with a sketch.</p>}

    {document?.kind === 'assembly' && (document.instances.length
      ? <ul>{document.instances.map(instance => <li key={instance.id}>
        <Row glyph="solid" label={instance.name} locked={locked} selected={is('solid', instance.id)}
          onSelect={() => modeling.select({ kind: 'solid', id: instance.id })} />
      </li>)}</ul>
      : <p className="tree-empty">No components in this assembly.</p>)}
  </nav>;
}
