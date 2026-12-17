import { useEffect, useId, useState } from 'react';
import { Vector3 } from 'three';
import { kernelPart, type KernelEvaluation, type KernelPart } from '../kernel/types';
import { useUnits } from '../units/UnitsContext';
import { resolvePart, type AssemblyDocument } from './documents';
import type { Vec3 } from './model';
import { heatAllowance } from './wireHeat';
import { passageOptions, planOf, type PassageOptions } from './wirePassage';
import type { BlockedCrossing, OpeningCrossing, WireCrossing, WireFitResult } from './wireFit';

/* Openings for cables, in the wiring panel: the user pins a point on a part in the view, and this lists where the
 * cables cross that part and what could be given them. A hole or groove is proposed only where no opening is
 * there already, as a review in the queue; nothing about the part changes until it is accepted. */

export interface Pin { instanceId: string; at: Vec3 }

interface Props {
  assembly: AssemblyDocument;
  /** How the cables stand against the parts, when that is as the wiring is now. */
  result: WireFitResult | undefined;
  pinning: boolean;
  pin: Pin | null;
  onPinning: (on: boolean) => void;
  onClear: () => void;
  /** Pin a component without clicking it in the view, at the middle of it. */
  onPinPart: (instanceId: string) => void;
  evaluate: (part: KernelPart) => Promise<KernelEvaluation>;
  /** Puts the review in the queue; throws what stops it. */
  onPropose: (crossingId: string, kind: 'hole' | 'groove') => Promise<void>;
}

const distanceFrom = (pin: Vec3, crossing: WireCrossing): number => {
  const at = new Vector3(...pin);
  if (crossing.kind === 'opening') return at.distanceTo(new Vector3(...crossing.atMm));
  const from = new Vector3(...crossing.entryMm), line = new Vector3(...crossing.exitMm).sub(from);
  const t = Math.max(0, Math.min(1, at.clone().sub(from).dot(line) / (line.lengthSq() || 1)));
  return at.distanceTo(from.addScaledVector(line, t));
};

type Worked = { state: 'working' } | { state: 'ready'; options: Map<string, PassageOptions> } | { state: 'failed'; message: string };

export function PassagePanel({ assembly, result, pinning, pin, onPinning, onClear, onPinPart, evaluate, onPropose }: Props) {
  const id = useId();
  const units = useUnits();
  const [problem, setProblem] = useState<{ crossing: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [worked, setWorked] = useState<{ key: string; value: Worked } | null>(null);

  const instance = pin && assembly.instances.find(item => item.id === pin.instanceId);
  const part = instance ? resolvePart(assembly, instance.reference) : null;
  const here = pin && result ? result.runs.flatMap(run => run.crossings.map(crossing => ({ crossing, run }))).filter(item => item.crossing.instanceId === pin.instanceId)
    .sort((a, b) => distanceFrom(pin.at, a.crossing) - distanceFrom(pin.at, b.crossing)) : [];
  const blocked = here.filter((item): item is { crossing: BlockedCrossing; run: typeof item.run } => item.crossing.kind === 'blocked');
  // What could be made for each place, worked out from the exact solid of the pinned part.
  const key = pin && result ? `${result.fingerprint}|${pin.instanceId}` : '';
  useEffect(() => {
    if (!key || !part || !blocked.length || part.source.kind !== 'custom') return;
    let current = true;
    void (async () => {
      try {
        const built = await evaluate(kernelPart(part));
        if (!current) return;
        if (!built.solid) { setWorked({ key, value: { state: 'failed', message: `${part.name} could not be built${built.failure ? `: ${built.failure.message}` : ''}.` } }); return; }
        setWorked({ key, value: { state: 'ready', options: new Map(blocked.map(item => [item.crossing.id, passageOptions(assembly, item.crossing, item.run.bundleMm, built.solid!, heatAllowance(assembly, item.run.key, item.crossing.instanceId, units))])) } });
      } catch (cause) {
        if (current) setWorked({ key, value: { state: 'failed', message: cause instanceof Error ? cause.message : String(cause) } });
      }
    })();
    return () => { current = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the result and the pinned part decide it.
  }, [key]);
  useEffect(() => {
    if (!pinning) return;
    const stop = (event: KeyboardEvent) => { if (event.key === 'Escape') onPinning(false); };
    window.addEventListener('keydown', stop);
    return () => window.removeEventListener('keydown', stop);
  }, [pinning, onPinning]);

  const state = worked?.key === key ? worked.value : null;
  const propose = async (crossing: BlockedCrossing, kind: 'hole' | 'groove') => {
    setBusy(`${crossing.id}:${kind}`);
    setProblem(null);
    try {
      await onPropose(crossing.id, kind);
    } catch (cause) {
      setProblem({ crossing: crossing.id, text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setBusy(null);
    }
  };
  const cable = (item: { run: WireFitResult['runs'][number] }) => `${item.run.names[0]} to ${item.run.names[1]} cable`;
  const length = (mm: number) => units.text('length', mm);

  return <section aria-labelledby={id} className="passages">
    <h3 id={id}>Openings for cables</h3>
    <p className="wiring-note">Pin a point on a part where a cable has to go through. This lists where the cables cross it and offers a hole through a wall or a straight groove along a surface, for you to review. A part that already has an opening is not given another.</p>
    <div className="wiring-actions">
      <button type="button" aria-pressed={pinning} disabled={!result} onClick={() => onPinning(!pinning)}>
        {pinning ? 'Stop pinning' : pin ? 'Pin another point' : 'Pin a point on a part'}
      </button>
      {pin && <button type="button" onClick={onClear}>Clear pin</button>}
    </div>
    <label>Or choose a part to pin, without clicking in the view
      <select value="" disabled={!result} onChange={event => { if (event.target.value) onPinPart(event.target.value); }}>
        <option value="">Choose a component</option>
        {assembly.instances.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    {!result && <p className="wiring-note">The cables are being checked against the parts. A point can be pinned when that is done.</p>}
    {pinning && <p className="wiring-note" role="status">Click the part in the view where the cable should go through. Esc stops.</p>}
    {pin && part && <div className="passage-list" role="group" aria-label={`Where cables cross ${part.name}`}>
      <p className="passage-pinned"><strong>{part.name}</strong> pinned.</p>
      {part.source.kind !== 'custom' && <p className="wiring-note">{part.name} is a standard part from a library and is used as it is, so it is not drilled. Move a waypoint so the cable goes round it.</p>}
      {!here.length && <p className="wiring-note">No cable goes through {part.name} as the wiring stands, so it needs no opening.</p>}
      {state?.state === 'failed' && <p className="wiring-problem" role="alert">{state.message}</p>}
      <ul>{here.map(item => {
        const { crossing } = item;
        const away = length(distanceFrom(pin.at, crossing));
        if (crossing.kind === 'opening') {
          const through: OpeningCrossing = crossing;
          return <li key={crossing.id} className="passage is-pass">
            <p>The {cable(item)} already goes through the {length(through.opening.diameterMm)} hole in {part.name}, {length(through.clearanceMm)} to spare, {away} from your pin. Nothing to add.</p>
          </li>;
        }
        const room = crossing.nearestOpening;
        const options = state?.state === 'ready' ? state.options.get(crossing.id) : undefined;
        const hole = options && planOf(options.hole), groove = options && planOf(options.groove);
        return <li key={crossing.id} className="passage is-fail" aria-label={`${cable(item)} through ${part.name}`}>
          <p>The {cable(item)} goes through {length(crossing.wallMm)} of {part.name} with no opening, {away} from your pin.</p>
          {room?.fits ? <p className="wiring-note">{part.name} already has a {length(room.diameterMm)} hole wide enough for it, {length(room.offsetMm)} out of line with the cable. Nothing is proposed: move a waypoint to that hole.</p>
            : <>
              {room && <p className="wiring-note">The nearest hole, {length(room.diameterMm)} across, is too narrow for the {length(item.run.bundleMm)} bundle.</p>}
              {!options && part.source.kind === 'custom' && state?.state !== 'failed' && <p className="wiring-note" role="status">Working out what fits…</p>}
              <div className="wiring-actions">
                {hole && <button type="button" className="is-primary" disabled={busy !== null} onClick={() => void propose(crossing, 'hole')}>
                  {busy === `${crossing.id}:hole` ? 'Preparing…' : `Review a ${length(hole.sizeMm)} hole`}
                </button>}
                {groove && <button type="button" className={hole ? undefined : 'is-primary'} disabled={busy !== null} onClick={() => void propose(crossing, 'groove')}>
                  {busy === `${crossing.id}:groove` ? 'Preparing…' : `Review a ${length(groove.sizeMm)} groove`}
                </button>}
              </div>
              {options && !hole && 'why' in options.hole && <p className="wiring-note">{options.hole.why}</p>}
              {options && !hole && !groove && 'why' in options.groove && 'why' in options.hole && options.groove.why !== options.hole.why && <p className="wiring-note">{options.groove.why}</p>}
            </>}
          {problem?.crossing === crossing.id && <p className="wiring-problem" role="alert">{problem.text}</p>}
        </li>;
      })}</ul>
      {blocked.length > 0 && <p className="wiring-note">Heat is not looked at yet: a wire that carries current warms, and a plastic part may need a wider opening or a sleeve.</p>}
    </div>}
  </section>;
}
