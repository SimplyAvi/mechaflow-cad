import { useEffect, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react';
import { moveFocus } from './keyboard';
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

/** The tree is one tab stop: arrows move between rows and across to a row's toggle. */
function treeKeys(event: KeyboardEvent<HTMLElement>): void {
  const target = event.target as HTMLElement;
  const row = target.closest('.tree-row');
  const item = row?.querySelector<HTMLElement>('[data-tree-item]');
  if (!item) return;
  if (event.key === 'ArrowRight' && target === item) {
    const toggle = row!.querySelector<HTMLElement>('.tree-toggle');
    if (toggle && toggle !== item) { event.preventDefault(); toggle.focus(); }
  } else if (event.key === 'ArrowLeft') {
    // From a toggle back to its row, and from a datum plane up to the group.
    const parent = target === item ? item.closest('ul')?.parentElement?.querySelector<HTMLElement>(':scope > .tree-heading [data-tree-item]') : item;
    if (parent) { event.preventDefault(); parent.focus(); }
  } else if (target !== item && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    item.focus();
    item.dispatchEvent(new window.KeyboardEvent('keydown', { key: event.key, bubbles: true }));
  } else moveFocus(event, 'vertical', '[data-tree-item]');
}

/** The model tree. Its selection is the viewport's selection. */
export function FeatureTree({ modeling, loading }: { modeling: Modeling; loading: boolean }) {
  const { document, part, units, sketch, extrusion, visibility, selection, sketching: locked } = modeling;
  const tree = useRef<HTMLElement>(null);
  const lastRow = useRef<HTMLElement | null>(null);
  const is = (kind: 'solid' | 'sketch' | 'plane', id: string) => selection?.kind === kind && selection.id === id;

  // A pick in the viewport may select a row that is scrolled out of sight.
  useEffect(() => {
    tree.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selection]);

  /** Tab lands on the last used row, else the selected one, else the first. */
  const rove = () => {
    const items = [...tree.current?.querySelectorAll<HTMLElement>('[data-tree-item]') ?? []];
    const current = lastRow.current && items.includes(lastRow.current) ? lastRow.current
      : items.find(item => item.getAttribute('aria-current') === 'true') ?? items[0];
    for (const item of items) {
      item.tabIndex = item === current ? 0 : -1;
      const toggle = item.closest('.tree-row')!.querySelector<HTMLElement>('.tree-toggle');
      if (toggle && toggle !== item) toggle.tabIndex = item.tabIndex;
    }
  };
  const selectionKey = JSON.stringify(selection && [selection.kind, selection.id]);
  // A new selection takes the tab stop with it.
  useLayoutEffect(() => { if (!tree.current?.contains(window.document.activeElement)) lastRow.current = null; }, [selectionKey]);
  useLayoutEffect(rove);
  const remember = (event: FocusEvent<HTMLElement>) => {
    const item = event.target.closest('.tree-row')?.querySelector<HTMLElement>('[data-tree-item]');
    if (!item) return;
    lastRow.current = item;
    rove();
  };

  return <nav ref={tree} className="feature-tree" aria-label="Feature tree" aria-describedby="tree-keys" onKeyDown={treeKeys} onFocus={remember}>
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
        <Row glyph="sketch" label={sketch.name} detail={`${sketch.entities.length} edges`} locked={locked} selected={is('sketch', sketch.id)}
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
