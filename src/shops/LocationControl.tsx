/* Where the user is: typed as latitude and longitude, or asked of the device once, on a click.
 * The point is kept in the workspace folder with the shop directory and in no export. The
 * device is never asked unless the button is pressed, and the page never watches it. */

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { parsePosition, positionText } from './shopDraft';
import type { Shops } from './useShops';
import './shopParts.css';

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

/** The desktop app has no location permission handler and no verified way to ask the system, so the button is for the browser. */
export const canAskDevice = (): boolean =>
  typeof navigator !== 'undefined' && Boolean(navigator.geolocation) && typeof window !== 'undefined' && !('mechaflowProject' in window);

/** About 100 metres: enough to rank shops, little enough to share nothing more. */
const roundCoordinate = (degrees: number) => Math.round(degrees * 1000) / 1000;

const refusals: Record<number, string> = {
  1: 'Your browser did not share your location. Type it instead.',
  2: 'Your device could not work out where it is. Type your location instead.',
  3: 'Finding your location took too long. Try again, or type it.',
};

export function LocationControl({ shops, label, children }: {
  shops: Shops;
  /** The form's accessible name. */
  label: string;
  /** More fields on the same line, such as how far the user would go. */
  children?: ReactNode;
}) {
  const saved = positionText(shops.location);
  const [position, setPosition] = useState(saved);
  // The directory dialog may change it behind this line: show what is kept.
  const [shown, setShown] = useState(saved);
  if (shown !== saved) { setShown(saved); setPosition(saved); }
  const [problem, setProblem] = useState('');
  const [status, setStatus] = useState('');
  const [asking, setAsking] = useState(false);
  const changed = position.trim() !== saved;
  const id = useId();

  const keep = async (coordinates: { latitudeDeg: number; longitudeDeg: number } | null, from: string) => {
    await shops.change(directory => ({ ...directory, location: coordinates && { ...coordinates, label: from } }));
    setPosition(positionText(coordinates));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await keep(parsePosition(position, 'Your location'), '');
      setProblem('');
      setStatus('');
    } catch (cause) {
      setProblem(message(cause));
    }
  };

  const ask = () => {
    setProblem('');
    setStatus('');
    setAsking(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const point = { latitudeDeg: roundCoordinate(coords.latitude), longitudeDeg: roundCoordinate(coords.longitude) };
          await keep(point, 'This device');
          setStatus(`Set to ${positionText(point)} from this device, rounded to about 100 m. It is kept in your workspace folder and in no export.`);
        } catch (cause) {
          setProblem(message(cause));
        } finally {
          setAsking(false);
        }
      },
      error => { setProblem(refusals[error.code] ?? refusals[2]!); setAsking(false); },
      // One reading, from what the device already knows if it can: not a track.
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000 },
    );
  };

  return <form className="shop-where" aria-label={label} noValidate onSubmit={event => void submit(event)}>
    <label htmlFor={`${id}-position`}>Your location</label>
    <input id={`${id}-position`} name="my-location" value={position} placeholder="latitude, longitude" autoComplete="off" spellCheck={false}
      aria-invalid={problem !== ''} aria-describedby={`${id}-note`} onChange={event => { setPosition(event.target.value); setProblem(''); setStatus(''); }} />
    <button type="submit" disabled={!changed}>{changed && !position.trim() && saved ? 'Clear' : 'Set'}</button>
    {canAskDevice() && <button type="button" disabled={asking} onClick={ask}>{asking ? 'Asking your device…' : 'Use my location'}</button>}
    {children}
    <p id={`${id}-note`} className={problem ? 'shop-where-problem' : 'shop-where-hint'} role={problem ? 'alert' : 'status'}>
      {problem || status || (shops.location
        ? 'Straight-line distance; roads are longer. Your exact location stays on this computer.'
        : `Set your location to see distances. Copy it from any map, such as 40.015, -105.27${canAskDevice() ? ', or let your device say once' : ''}. Your exact location stays on this computer.`)}
    </p>
  </form>;
}
