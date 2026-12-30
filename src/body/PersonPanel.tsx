/* The panel of a design for a person: who it is for, the sizes taken for the parts of the body it is for, the tools that
 * are there for it and which checks are shown. See docs/body-outline.md. */
import { useState } from 'react';
import { BodyOutline } from './BodyOutline';
import { SideChoose } from './SideChoose';
import { hasArms, hasLegs, type SideChoice } from './sides';
import { measuresFromPhotos, regionOf, regionsNoun, sizesOf } from './regions';
import { measuresArm, personSetup, personTitle } from './person';
import { HEIGHT_RANGE_MM } from './proportions';
import type { PersonBrief } from '../precision/documents';
import './body.css';

export function PersonPanel({ person, hidden, showAll, onShowAll, onHeight, onSides, onOpenMeasure, onOpenStandard, onOpenArmStandard, onOpenHipsStandard, hasMeasurements, onClose }: {
  person: PersonBrief;
  /** How many checks the person's region leaves out of the Checks panel. */
  hidden: number;
  /** Whether every check is shown, whatever the region. */
  showAll: boolean;
  onShowAll: (on: boolean) => void;
  onHeight: (heightMm: number) => void;
  /** The side of the arms or of the legs is changed: the design then holds those limbs. */
  onSides?: (sides: { arms?: SideChoice; legs?: SideChoice }) => void;
  onOpenMeasure: () => void;
  /** For the hand or wrist: open the hand assist standard. */
  onOpenStandard?: () => void;
  /** For the shoulder, elbow and forearm together: open the arm assist standard. */
  onOpenArmStandard?: () => void;
  /** The hip assist standard, for a design for the hips and legs. */
  onOpenHipsStandard?: () => void;
  /** Whether the design holds an arm that was measured or simulated. */
  hasMeasurements: boolean;
  onClose: () => void;
}) {
  const photos = measuresArm(person);
  const noun = regionsNoun(person.regions, null);
  const hint = person.regions.length === 1 ? `${regionOf(person.regions[0]!).hint} ` : '';
  /** Once the arm is measured its sizes are in Measurements, and only the other regions are sized from the proportions here. */
  const proportioned = photos && hasMeasurements ? person.regions.filter(id => !measuresFromPhotos(id)) : person.regions;
  const title = personTitle(person);
  const [height, setHeight] = useState(String(Math.round(person.heightMm / 10)));
  const [shownFor, setShownFor] = useState(person.heightMm);
  if (shownFor !== person.heightMm) {
    setShownFor(person.heightMm);
    setHeight(String(Math.round(person.heightMm / 10)));
  }
  const heightMm = Number(height) * 10;
  const heightOk = Number.isFinite(heightMm) && heightMm >= HEIGHT_RANGE_MM[0] && heightMm <= HEIGHT_RANGE_MM[1];
  const commit = () => { if (heightOk && Math.round(heightMm) !== Math.round(person.heightMm)) onHeight(Math.round(heightMm)); };
  return <aside className="person-panel" aria-label="Designing for a person">
    <div className="queue-heading">
      <h2>For a person</h2>
      <button type="button" className="panel-close" aria-label="Close the person panel" onClick={onClose}>×</button>
    </div>
    <div className="person-scroll">
      <section aria-label="Who it is for">
        <BodyOutline selected={person.regions} sides={person} shows />
        <p className="person-region">{title}</p>
        {onSides && hasArms(person.regions) && <SideChoose id="person-arms" legend="Which arms?" value={person.arms} onChange={arms => onSides({ arms })} />}
        {onSides && hasLegs(person.regions) && <SideChoose id="person-legs" legend="Which legs?" value={person.legs} onChange={legs => onSides({ legs })} />}
        <p className="person-hint">{hint}{personSetup(person)}</p>
      </section>

      <section aria-label="Sizes">
        <h3>Sizes</h3>
        {photos && hasMeasurements && <p>This arm is measured in the design. Its sizes are in Measurements.</p>}
        {proportioned.length > 0 && <>
            <ul className="person-sizes" aria-label={`Sizes of the ${regionsNoun(proportioned, null)} on a standard body`}>
              {sizesOf(proportioned, person.heightMm).map(item => <li key={item.name}><span>{item.name}</span><strong>{(item.mm / 10).toFixed(1)} cm</strong></li>)}
            </ul>
            <label className="person-height">Standing height
              <span><input type="number" inputMode="numeric" min={HEIGHT_RANGE_MM[0] / 10} max={HEIGHT_RANGE_MM[1] / 10} step={1} value={height} aria-invalid={!heightOk || undefined}
                onChange={event => setHeight(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') commit(); }} /> cm</span>
            </label>
            <p className="person-hint">From standard body proportions, not measured. Lengths only: how round it is has to be taken by hand.</p>
          </>}
        {photos && <button type="button" onClick={onOpenMeasure}>{hasMeasurements ? 'Open measurements and the forearm cuff' : 'Measure their arm'}</button>}
      </section>

      <section aria-label="Tools for these parts of the body">
        <h3>Tools</h3>
        {onOpenStandard && <>
          <p><strong>Hand assist standard.</strong> Seven steps from their measurements to the parts of a hand assist that springs hold open and their own grip closes, with no motor. Each step says what it decided and why.</p>
          <button type="button" onClick={onOpenStandard}>Open the hand assist standard</button>
        </>}
        {onOpenArmStandard && <>
          <p><strong>Arm assist standard.</strong> Nine steps from their sizes to a lift rating, a motor check and the parts of a cable-tension arm worn on the back. Each step says what it decided and why.</p>
          <button type="button" onClick={onOpenArmStandard}>Open the arm assist standard</button>
        </>}
        {onOpenHipsStandard && <>
          <p><strong>Hip assist standard.</strong> Ten steps on a lifelike simulated wearer to an elastic suit worn on one leg or both, with no motor, that helps them stand up and steadies the knees, out of the way of sitting, walking and the hands. Each step says what it decided and why.</p>
          <button type="button" onClick={onOpenHipsStandard}>Open the hip assist standard</button>
        </>}
        {photos ? <ul className="person-tools">
          <li><strong>Forearm cuff.</strong> A padded cuff made to the measured arm, with a soft liner against the skin, so a cable can pull without rubbing.</li>
        </ul> : <p>Photo measuring and the padded cuff cover the forearm, wrist and hand so far. The general layout, parts and checks work here as they do anywhere.</p>}
      </section>

      <section aria-label="Checks shown">
        <h3>Checks</h3>
        <p>{showAll ? 'Every check is listed.' : `Only the checks that matter on the ${noun} are listed${hidden ? `. ${hidden} that ${hidden === 1 ? 'does' : 'do'} not apply ${hidden === 1 ? 'is' : 'are'} left out` : ''}. Anything that fails is always shown.`}</p>
        <label className="person-all"><input type="checkbox" checked={showAll} onChange={event => onShowAll(event.target.checked)} /> Show every check</label>
      </section>
    </div>
  </aside>;
}
