import { memo, useMemo, useRef, useState } from 'react';
import { useUnits } from '../units/UnitsContext';
import { lineMassKg, type CarDesign, type CarPart } from './design';
import { carModel, drawing, type Drawn } from './modelSketch';

const WIDTH = 216, HEIGHT = 122;
/** Seen from ahead of the car's left front corner, as a car is most often pictured. */
const START_YAW = 40;
const DEGREES_PER_PIXEL = 1;
/** One press of an arrow key on the slider: a full turn in 24. */
const KEY_STEP = 15;
const arrows: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };

const Faces = ({ faces }: { faces: readonly Drawn[] }) => <>{faces.map((face, i) => <polygon key={i} className={`is-${face.tone}`} points={face.points} />)}</>;

/** The car as a see-through sketch that turns, with the system of the picked part lit. A drive redraws the lab every
 * frame; the model is drawn again only when the pick or its own turn changes. */
export const ModelView = memo(function ModelView({ design, picked }: { design: CarDesign; picked: CarPart | null }) {
  const units = useUnits();
  const [yaw, setYaw] = useState(START_YAW);
  const grabbed = useRef<{ x: number; yaw: number } | null>(null);
  const model = useMemo(() => carModel(design.car), [design.car]);
  const shown = useMemo(() => drawing(model, yaw, WIDTH, HEIGHT), [model, yaw]);
  const system = picked ? design.systems.find(item => item.id === picked.system)! : null;
  const mass = picked ? units.text('mass', lineMassKg(picked)) : '';
  const turn = (to: number): void => setYaw(((Math.round(to) % 360) + 360) % 360);
  // The body has no block: it is the skin, so a body part lights the skin itself.
  const skinLit = system?.id === 'body';
  const skin = (faces: readonly Drawn[], near: boolean) => <g className={`car-lab-model-shell${near ? ' is-near' : ''}${skinLit ? ' is-lit' : ''}`}
    data-system={skinLit ? 'body' : undefined}><Faces faces={faces} /></g>;
  const solid = (item: typeof shown.solids[number]) => <g key={item.name} className={item.system === 'wheels' ? 'is-wheel' : undefined}><Faces faces={item.faces} /></g>;

  return <section className="car-lab-model" aria-label="Model">
    <h3 className="car-lab-kicker">Model</h3>
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img"
      aria-label={system ? `The ${design.name} as a see-through sketch, with ${system.name} lit` : `The ${design.name} as a see-through sketch`}
      onPointerDown={event => {
        // Another button opens a menu, and its release may never reach the drawing to end the turn.
        if (event.button !== 0) return;
        grabbed.current = { x: event.clientX, yaw }; event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => { if (grabbed.current) turn(grabbed.current.yaw + (event.clientX - grabbed.current.x) * DEGREES_PER_PIXEL); }}
      onPointerUp={() => { grabbed.current = null; }} onPointerCancel={() => { grabbed.current = null; }}>
      {skin(shown.far, false)}
      <g className="car-lab-model-solids">{shown.solids.filter(item => item.system !== system?.id).map(solid)}</g>
      {skin(shown.near, true)}
      {/* Drawn last, the lit system shows through whatever stands in front of it. */}
      {system && !skinLit && <g className="car-lab-model-solids is-lit" data-system={system.id}>{shown.solids.filter(item => item.system === system.id).map(solid)}</g>}
    </svg>
    <p className="car-lab-model-lit" aria-live="polite">
      {picked && system ? <><strong>{system.name}</strong><span>{picked.name}, {picked.quantity > 1 ? `${picked.quantity} pieces, ${mass} in all` : mass}</span></>
        : <span>Pick a part in the parts list of step 1 to light its system here.</span>}
    </p>
    {/* The slider holds every degree a drag can leave the model at; an arrow key turns it by more, and on round past either end. */}
    <label className="car-lab-slider">Turn the model
      <input type="range" min={0} max={359} step={1} value={yaw} aria-valuetext={`${yaw}°`} onChange={event => turn(Number(event.target.value))}
        onKeyDown={event => { const way = arrows[event.key]; if (way) { event.preventDefault(); turn(yaw + way * KEY_STEP); } }} />
    </label>
    <p className="car-lab-quiet">A sketch of where each system sits, not of its shape. Drag it to turn it.</p>
  </section>;
});
