import { useEffect, useMemo, useRef, type FormEvent } from 'react';
import { faceAxes } from '../kernel/references';
import type { Vec3 } from './model';
import { portFrame } from './portFrames';
import { connectorPresets } from './useConnectorEditor';
import { lengthText, type Modeling } from './useModeling';

/* The panels for a part's electrical connectors: adding or editing one, and the summary of
 * one picked in the tree. */

const connectorTypes = ['JST XH', 'JST PH', 'Molex Micro-Fit 3.0', 'Dupont 2.54 mm', 'Screw terminal'];
const axisName = (axis: Vec3 | undefined, fallback: string) => {
  const index = axis?.findIndex(value => Math.abs(value) === 1) ?? -1;
  return index < 0 ? fallback : 'XYZ'[index];
};

export function ConnectorDraftPanel({ modeling, onClose, onDone }: { modeling: Modeling; onClose: () => void; onDone: () => void }) {
  const { connector, places, units, kernelError, retryKernel, part } = modeling;
  const draft = connector.draft!;
  const chosen = places.find(place => place.key === draft.place);
  const axes = chosen ? faceAxes(chosen.normal) : null;
  const first = useRef<HTMLSelectElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  useEffect(() => { (first.current ?? nameField.current)?.focus({ preventScroll: true }); }, [draft.id]);
  // The faces arrive with the kernel; an existing connector then shows where it sits.
  const placeKeys = useMemo(() => places.map(place => place.key).join(), [places]);
  useEffect(() => { connector.locate(places); }, [placeKeys, draft.id]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the faces or the connector change.
  const send = (event: FormEvent) => {
    event.preventDefault();
    const made = connector.submit(places);
    if (made) { modeling.select({ kind: 'port', id: made }); onDone(); }
  };
  const title = draft.id ? `Edit ${part?.ports.find(port => port.id === draft.id)?.name ?? 'connector'}` : 'Connector';

  return <section className="task-panel is-tall" data-workspace-overlay="true" aria-label={draft.id ? title : 'New connector'}>
    <div className="panel-heading">
      <h2>{title}</h2>
      <button type="button" className="panel-close" aria-label="Close editor" onClick={onClose}>×</button>
    </div>
    <form className="feature-form" onSubmit={send} noValidate>
      {!draft.id && <label className="panel-field">Kind
        <select ref={first} value={draft.preset} onChange={event => connector.choosePreset(event.target.value)}>
          {connectorPresets.map(preset => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
        </select>
      </label>}
      <label className="panel-field">Connector name
        <input ref={nameField} value={draft.name} onChange={event => connector.change({ name: event.target.value })} />
      </label>
      <label className="panel-field">Pins, separated by commas
        <input value={draft.pins} placeholder="V+, GND, PWM" spellCheck={false} onChange={event => connector.change({ pins: event.target.value })} />
      </label>
      <label className="panel-field">Connector type (optional)
        <input list="connector-types" value={draft.connector} placeholder="For the bill of materials" onChange={event => connector.change({ connector: event.target.value })} />
        <datalist id="connector-types">{connectorTypes.map(type => <option key={type} value={type} />)}</datalist>
      </label>
      {!places.length
        ? !kernelError && <p role="status" aria-busy="true">Starting the geometry kernel…</p>
        : <>
          <label className="panel-field">Face
            <select value={chosen?.key ?? ''} onChange={event => { const place = places.find(item => item.key === event.target.value); if (place) connector.choosePlace(place); }}>
              <option value="" disabled>Choose a face</option>
              {places.map(place => <option key={place.key} value={place.key}>{place.label}</option>)}
            </select>
          </label>
          {places.some(place => place.ref) && <p className="panel-note">Or click a flat face in the view. The wire leaves straight out of it.</p>}
          <div className="panel-pair">
            {(['u', 'v'] as const).map(key => <label key={key} className="panel-field">Position {axisName(axes?.[key], key.toUpperCase())} ({units})
              <input inputMode="decimal" value={draft[key]} onChange={event => connector.change({ [key]: event.target.value })} />
            </label>)}
          </div>
        </>}
      {kernelError && <div role="alert" className="panel-problem">
        <p>The geometry kernel is not running. {kernelError}</p>
        <button type="button" onClick={retryKernel}>Retry</button>
      </div>}
      {connector.problem && <p className="panel-problem" role="alert">{connector.problem}</p>}
      <div className="panel-actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="submit" className="is-primary" disabled={!places.length}>{draft.id ? 'Apply' : 'Add connector'}</button>
      </div>
    </form>
  </section>;
}

export function ConnectorSummary({ modeling, portId, onDone }: { modeling: Modeling; portId: string; onDone: () => void }) {
  const { part, units, connector, openConnector, select } = modeling;
  const port = part?.ports.find(item => item.id === portId);
  if (!part || !port) return null;
  const frame = portFrame(part, port);
  return <section className="task-panel is-selection" data-workspace-overlay="true" aria-label="Selected connector">
    <div className="panel-heading">
      <h2>{port.name}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={() => { select(null); onDone(); }}>×</button>
    </div>
    <dl>
      <div><dt>Pins</dt><dd>{port.pins.join(', ') || 'None'}</dd></div>
      <div><dt>Type</dt><dd>{port.connector ?? 'Not specified'}</dd></div>
      <div><dt>Position</dt><dd>{frame ? `${frame.originMm.map(value => lengthText(value, units)).join(', ')} ${units}` : 'Not placed'}</dd></div>
    </dl>
    {connector.problem && <p className="panel-problem" role="alert">{connector.problem}</p>}
    <div className="panel-actions">
      <button type="button" onClick={() => { if (connector.remove(port.id)) { select(null); onDone(); } }}>Remove</button>
      <button type="button" className="is-primary" onClick={() => openConnector(port.id)}>{frame ? 'Edit' : 'Place…'}</button>
    </div>
  </section>;
}
