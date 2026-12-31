/* Starting a design for a person: pick the parts of the body on the outline, then say how this person's size is
 * taken. Nothing is made until the second step is answered. See docs/body-outline.md. */
import { useEffect, useId, useRef, useState } from 'react';
import { BodyOutline } from './BodyOutline';
import { SideChoose } from './SideChoose';
import { personBrief } from './person';
import { ARM_REGIONS, LEG_REGIONS, hasArms, hasLegs, sidesOf, unnamedLegs, type Side, type SideChoice } from './sides';
import { inBodyOrder, leadsToArmStandard, leadsToHandStandard, leadsToHipsStandard, measuresFromPhotos, REGIONS, regionOf, regionsNoun, regionsTitle, sizesOf, type BodyRegionId } from './regions';
import { DEFAULT_HEIGHT_MM, HEIGHT_RANGE_MM } from './proportions';
import type { PersonBrief } from '../precision/documents';
import { SAMPLE_ARMS } from '../measure/sample/arms';
import './body.css';

/** How the person's size is to be taken: from photos of their arm, from a simulated arm, from the standard proportions, or
 * from a simulated wearer of the hip assist. */
export type SizeHow = 'photos' | 'sample' | 'proportions' | 'wearer';

/** The wearable most asked for: wrapped round the forearm, across the wrist and onto the fingers. */
const WRAP: readonly BodyRegionId[] = ['forearm', 'wrist', 'hand'];

const centimetres = (mm: number) => String(Math.round(mm / 10));

export function PersonStart({ onStart, onBack }: { onStart: (person: PersonBrief, how: SizeHow) => void; onBack: () => void }) {
  const id = useId();
  const [chosen, setChosen] = useState<BodyRegionId[]>([]);
  const [sizing, setSizing] = useState(false);
  const [active, setActive] = useState<BodyRegionId | null>(null);
  // null until a click on the figure or a radio names it, so a part picked from the list is not taken as a chosen side.
  const [armsAsked, setArms] = useState<SideChoice | null>(null);
  const [legsAsked, setLegs] = useState<SideChoice | null>(null);
  const arms = armsAsked ?? 'right', legs = legsAsked ?? unnamedLegs(chosen);
  const [height, setHeight] = useState(centimetres(DEFAULT_HEIGHT_MM));
  const root = useRef<HTMLDivElement>(null);
  const wasSizing = useRef(false);

  // Keyboard users land on the first answer of a step, and on the way back on the first part they picked.
  useEffect(() => {
    if (sizing) root.current?.querySelector<HTMLElement>('[data-first]')?.focus();
    else root.current?.querySelector<HTMLElement>(wasSizing.current && chosen.length ? `[data-region-button][data-region="${chosen[0]}"]` : '[data-region-button]')?.focus();
    wasSizing.current = sizing;
  }, [sizing]); // eslint-disable-line react-hooks/exhaustive-deps -- only a change of step moves the focus.

  const armsPicked = hasArms(chosen), legsPicked = hasLegs(chosen);
  const sides = { arms: armsPicked ? arms : null, legs: legsPicked ? legs : null };
  /** A click on the figure picks or drops a region, on the side of the figure it was on: the first of a limb picked sets its side, and
   * a click on the other side of a limb already picked adds that side, so the limb is for both. Legs that start as both, for the
   * hip assist, are held as both: a click adds or drops a part on both legs rather than leaving the other leg out. */
  const toggle = (region: BodyRegionId, from: Side | null) => {
    const group = ARM_REGIONS.includes(region) ? 'arms' : LEG_REGIONS.includes(region) ? 'legs' : null;
    const unnamedBoth = unnamedLegs(chosen) === 'both' ? 'both' : null;
    const held = group === 'arms' ? armsAsked : group === 'legs' ? legsAsked ?? unnamedBoth : null, set = group === 'arms' ? setArms : setLegs;
    const first = group !== null && !chosen.some(id => (group === 'arms' ? ARM_REGIONS : LEG_REGIONS).includes(id));
    const other = group !== null && from !== null && held !== null && !sidesOf(held).includes(from);
    if (group && from) {
      if (first || held === null) set(from);
      else if (other) set('both');
    }
    setChosen(current => current.includes(region) && !(other || (group !== null && from !== null && held === null)) ? current.filter(item => item !== region) : inBodyOrder([...current, region]));
  };
  const wrapped = chosen.length === WRAP.length && WRAP.every(region => chosen.includes(region));

  if (sizing && chosen.length) {
    const only = chosen.length === 1 ? regionOf(chosen[0]!) : null;
    const photos = chosen.some(measuresFromPhotos);
    const noun = regionsNoun(chosen, null);
    const [lowest, highest] = HEIGHT_RANGE_MM.map(mm => mm / 10);
    const heightMm = Number(height) * 10;
    const heightOk = Number.isFinite(heightMm) && heightMm >= HEIGHT_RANGE_MM[0] && heightMm <= HEIGHT_RANGE_MM[1];
    const person = () => personBrief(chosen, sides, heightOk ? heightMm : DEFAULT_HEIGHT_MM);
    // The hip assist's suit is worn on both legs, so the design its simulated wearer starts is for both whichever leg is named.
    const wearer = () => personBrief(chosen, { ...sides, legs: 'both' }, heightOk ? heightMm : DEFAULT_HEIGHT_MM);
    return <div ref={root} className="start start-person start-sizing" role="group" aria-labelledby={`${id}-region`}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setSizing(false); } }}>
      <h3 id={`${id}-region`}>{regionsTitle(chosen, sides)}</h3>
      {only && <p className="start-note">{only.hint}</p>}
      {armsPicked && <SideChoose id={`${id}-arms`} legend="Which arms?" value={arms} onChange={setArms} />}
      {legsPicked && <SideChoose id={`${id}-legs`} legend="Which legs?" value={legs} onChange={setLegs} />}
      {photos ? <>
        <p className="person-how" id={`${id}-how`}>How should we get their size?</p>
        <ul className="start-choices person-choices" aria-labelledby={`${id}-how`}>
          <li><button type="button" className="start-choice" data-first onClick={() => onStart(person(), 'photos')}>
            <span className="start-title">Measure their arm</span>
            <span className="start-hint">From three photos on a sheet of paper, or with a tape.</span>
          </button></li>
          <li><button type="button" className="start-choice" onClick={() => onStart(person(), 'sample')}>
            <span className="start-title">Try a simulated arm</span>
            <span className="start-hint">{arms === 'both' ? 'A simulated left forearm and a simulated right forearm, one for each arm, no photos needed.' : `${SAMPLE_ARMS.filter(arm => arm.side === arms).length} simulated ${arms} forearms, no photos needed.`}</span>
          </button></li>
        </ul>
        {leadsToArmStandard(chosen) && <p className="start-note">Then the arm assist standard takes it, in nine steps, from their sizes to a lift rating, a motor check and the parts of a cable-tension arm.</p>}
        {!leadsToArmStandard(chosen) && leadsToHandStandard(chosen) && <p className="start-note">Then the hand assist standard takes it, in seven steps, from their measurements to the parts of a hand assist that springs hold open and their own grip closes.</p>}
      </> : <>
        <label className="person-height">Standing height
          <span><input type="number" inputMode="numeric" data-first min={lowest} max={highest} step={1} value={height} aria-invalid={!heightOk || undefined}
            onChange={event => setHeight(event.target.value)} /> cm</span>
        </label>
        <ul className="person-sizes" aria-label={`Sizes of the ${noun} on a standard body`}>
          {sizesOf(chosen, heightOk ? heightMm : DEFAULT_HEIGHT_MM).map(item => <li key={item.name}><span>{item.name}</span><strong>{(item.mm / 10).toFixed(1)} cm</strong></li>)}
        </ul>
        <p className="start-note">From standard body proportions, not measured. Photo measuring covers the forearm, wrist and hand so far, so how round it is has to be taken by hand.</p>
        <button type="button" className="person-go" disabled={!heightOk} onClick={() => onStart(person(), 'proportions')}>Start designing for the {noun}</button>
        {leadsToHipsStandard(chosen) && <>
          <p className="start-note">Or try the hip assist standard on a lifelike simulated wearer: ten steps from their body to an elastic suit worn on both legs, with no motor, that helps them stand up, steadies the knees and stays out of the way.{legs !== 'both' && ` Trying it starts a design for both legs, not the ${legs} leg alone.`}</p>
          <button type="button" className="person-go" disabled={!heightOk} onClick={() => onStart(wearer(), 'wearer')}>Try a simulated wearer</button>
        </>}
      </>}
      <button type="button" className="start-back" onClick={() => setSizing(false)}>Back to the body</button>
    </div>;
  }

  return <div ref={root} className="start start-person" role="group" aria-labelledby={`${id}-pick`}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onBack(); } }}>
    <div className="start-way">
      <button type="button" className="start-back" onClick={onBack}>Back</button>
      <h3 id={`${id}-pick`}>Which parts of the body is it for?</h3>
    </div>
    <div className="person-pick">
      <BodyOutline selected={chosen} sides={sides} active={active} onHover={setActive} onPick={toggle} />
      <div className="person-side-by">
      <button type="button" className="person-wrap" aria-pressed={wrapped} onClick={() => setChosen([...WRAP])}>
        <span className="start-title">Forearm, wrist and fingers</span>
        <span className="start-hint">A wrap round the forearm that works the hand.</span>
      </button>
      <ul className="person-regions" aria-label="Parts of the body">
        {REGIONS.map(item => <li key={item.id}>
          <button type="button" data-region-button data-region={item.id} aria-pressed={chosen.includes(item.id)} aria-labelledby={`${id}-${item.id}-label`} aria-describedby={`${id}-${item.id}-hint`}
            onClick={() => toggle(item.id, null)} onPointerEnter={() => setActive(item.id)} onPointerLeave={() => setActive(null)}
            onFocus={() => setActive(item.id)} onBlur={() => setActive(null)}>
            <span id={`${id}-${item.id}-label`} className="start-title">{item.label}</span>
            <span id={`${id}-${item.id}-hint`} className="sr-only">{item.hint}</span>
          </button>
        </li>)}
      </ul>
      <p className="person-aim" aria-hidden="true">{active ? <><strong>{regionOf(active).label}.</strong> {regionOf(active).hint}</>
        : chosen.length ? <><strong>{regionsTitle(chosen, sides)}.</strong> Pick more, or continue.</> : 'Pick the parts of the body to design for, on the figure or from the list.'}</p>
      <button type="button" className="person-go" disabled={!chosen.length} onClick={() => setSizing(true)}>Continue</button>
      </div>
    </div>
    <p className="start-note">Drawn to standard body proportions. A picker, not a medical model.</p>
  </div>;
}
