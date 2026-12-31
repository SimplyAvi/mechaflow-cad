/* Starting a suit: pick the limbs that need help on the body, see what the person will wear, then choose the simulated
 * wearer it is sized on. Nothing is made until the wearer is chosen. See docs/suit-standard.md. */
import { useEffect, useId, useRef, useState } from 'react';
import { capital, type Side } from '../body/sides';
import { WEARERS, type WearerId } from '../measure/hips/design';
import type { SuitConfig } from './core';
import { SuitFigure } from './SuitFigure';
import { Tiles, WornList } from './SuitWorn';
import { SETS, hasLimb, motorsOf, setOf, stopReason, suitName, toggled, wearersStop } from './standard';
import { typicalRows } from './rows';
import './suit.css';

const NOTHING: SuitConfig = { arms: [], legs: [] };
const LIMBS = [['arm', 'right'], ['arm', 'left'], ['leg', 'right'], ['leg', 'left']] as const;

export function SuitStart({ onStart, onBack, onHandOnly }: {
  onStart: (config: SuitConfig, wearer: WearerId) => void;
  onBack: () => void;
  /** A hand end worn alone needs no core: the design for a person's forearm, wrist and fingers. */
  onHandOnly: () => void;
}) {
  const id = useId();
  const [config, setConfig] = useState<SuitConfig>(NOTHING);
  const [sizing, setSizing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const picked = hasLimb(config), set = setOf(config);
  const rows = typicalRows(config);
  const totalKg = rows.reduce((sum, row) => sum + (row.kg ?? 0), 0);

  // Keyboard users land on the first answer of each step.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('[data-first]')?.focus();
  }, [sizing]);

  const has = (limb: 'arm' | 'leg', side: Side) => (limb === 'arm' ? config.arms : config.legs).includes(side);

  if (sizing) return <div ref={root} className="start suit-start" role="group" aria-labelledby={`${id}-wearer`}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setSizing(false); } }}>
    <div className="start-way">
      <button type="button" className="start-back" onClick={() => setSizing(false)}>Back</button>
      <h3 id={`${id}-wearer`}>Who is the {suitName(config).toLowerCase()} sized on?</h3>
    </div>
    <p className="start-note">A lifelike simulated person, not a real one, with {Math.round(WEARERS[0].strength * 100)}% of a healthy older adult’s leg strength. Each arm module takes a simulated arm of the same build. You can choose another wearer later, in step 1 of the suit standard.</p>
    <ul className="start-choices suit-wearers" aria-label="Simulated wearers">
      {WEARERS.map((wearer, i) => <li key={wearer.id}>
        <button type="button" className="start-choice" data-first={i === 1 || undefined} data-wearer={wearer.id} onClick={() => onStart(config, wearer.id)}>
          <span className="start-title">{wearer.name}</span>
          <span className="start-hint">{Math.round(wearer.heightMm / 10)} cm, {wearer.massKg} kg</span>
        </button>
      </li>)}
    </ul>
    <p className="start-note">Next: the suit opens on the lifelike simulated body, with the suit standard beside it.</p>
  </div>;

  return <div ref={root} className="start suit-start" role="group" aria-labelledby={`${id}-title`}>
    <div className="start-way">
      <button type="button" className="start-back" onClick={onBack}>Back</button>
      <h3 id={`${id}-title`}>Which limbs need help?</h3>
      <p className="suit-hint">Click an arm or a leg on the body. Each limb you pick gets its own module on one shared core.</p>
    </div>
    <div className="suit-pick">
      <div className="suit-pick-body">
        <SuitFigure config={config} onToggle={(limb, side) => setConfig(current => toggled(current, limb, side))}
          label={picked ? `The wearer from the front in the ${suitName(config).toLowerCase()}` : 'The wearer from the front, with no limb picked'} />
        <div className="suit-limbs" role="group" aria-label="Limbs">
          {LIMBS.map(([limb, side], i) => <label key={`${limb}-${side}`}>
            <input type="checkbox" data-first={i === 0 || undefined} checked={has(limb, side)} onChange={() => setConfig(current => toggled(current, limb, side))} />
            {capital(side)} {limb}
          </label>)}
        </div>
        <div className="suit-sets" role="group" aria-label="Sets">
          {SETS.map(item => <button key={item.id} type="button" aria-pressed={set === item.id} onClick={() => { if (set !== item.id) setConfig(item.config); }}>{item.label}</button>)}
        </div>
      </div>
      <div className="suit-pick-worn">
        <h4 id={`${id}-worn`}>What they will wear</h4>
        {/* The three figures first: in a short window the list below them scrolls. */}
        <Tiles motors={motorsOf(config)} weight={picked ? `About ${totalKg.toFixed(1)} kg` : 'None yet'} stop={wearersStop(config)} />
        {picked ? <WornList rows={rows} labelledBy={`${id}-worn`} about /> : <p className="suit-none">Nothing yet.</p>}
        <p className="suit-note" role="status">
          {picked ? <><strong>{suitName(config)}.</strong> {stopReason(config)} Click another limb to add it, or a picked one to drop it.</> : 'Click an arm or a leg on the body, or pick a set below.'}
        </p>
        {picked && <p className="start-note">Weights are those of the middling simulated wearer. The suit standard weighs every part for the wearer you choose next.</p>}
        <p className="start-note">Only the hand? A hand end worn alone needs no core: <button type="button" className="suit-link" onClick={onHandOnly}>Forearm, wrist and fingers</button></p>
      </div>
    </div>
    <div className="suit-pick-foot">
      <button type="button" className="suit-continue" disabled={!picked} onClick={() => setSizing(true)}>Continue</button>
      <p className="start-note">Next: size the wearer, then the suit opens on the lifelike simulated body.<br />Drawn to standard body proportions. A picker, not a medical model.</p>
    </div>
  </div>;
}
