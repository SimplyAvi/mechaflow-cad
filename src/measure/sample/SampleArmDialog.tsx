/* Choosing a sample arm to try measuring from photos with: the simulated forearms from smallest
 * round to largest, each drawn from above to one scale, so their sizes can be told apart. */
import { useEffect, useId, useRef } from 'react';
import type { Units } from '../../units/units';
import { SAMPLE_ARMS, sampleTitle, type SampleArm } from './arms';
import './sample.css';

const BY_SIZE = [...SAMPLE_ARMS].sort((a, b) => a.forearmCircumferenceMm - b.forearmCircumferenceMm || a.forearmLengthMm - b.forearmLengthMm);
/** The arm offered first: of average length and girth for a man, or on the side asked for the man's arm nearest to it. */
const averageFor = (side: 'left' | 'right' | null): SampleArm =>
  SAMPLE_ARMS.filter(arm => arm.sex === 'male' && (!side || arm.side === side))
    .reduce((nearest, arm) => Math.abs(arm.lengthPercentile - 50) + Math.abs(arm.girthPercentile - 50) < Math.abs(nearest.lengthPercentile - 50) + Math.abs(nearest.girthPercentile - 50) ? arm : nearest);
/* One frame for every arm, in millimetres: from the longest fingertips to the longest elbow. */
const FROM = -225, TO = 355, HALF = 70;

/** `side` is the arm a design for a person is for: only arms of that side are offered. */
export function SampleArmDialog({ units, side = null, onChoose, onClose }: { units: Units; side?: 'left' | 'right' | null; onChoose: (arm: SampleArm) => void; onClose: () => void }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const arms = side ? BY_SIZE.filter(arm => arm.side === side) : BY_SIZE;
  const first = averageFor(side);
  const average = first.lengthPercentile === 50 && first.girthPercentile === 50;
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="precision-dialog sample-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-about`} onClose={onClose}>
    <div className="sample-head">
      <h2 id={`${id}-title`}>Try with a sample arm</h2>
      <button type="button" className="panel-close" aria-label="Close the sample arms" onClick={onClose}>×</button>
      <p id={`${id}-about`}>No photos of your own needed. Each of these {arms.length} {side ? `${side} ` : ''}forearms is simulated from published adult body sizes, not a real person. Its three photos are drawn for you and measured the same way yours would be. A woman’s arm is called short or long, slim or thick among women’s arms, and a man’s among men’s.</p>
      <button type="button" className="sample-average" autoFocus onClick={() => onChoose(first)}>{average ? 'Start with an average man’s arm' : `Start with the nearest to an average man’s arm: ${first.name}`}</button>
    </div>
    <ul className="sample-list" aria-label="Sample arms, smallest round first">
      {arms.map(arm => <li key={arm.id}>
        <button type="button" aria-labelledby={`${id}-${arm.id}-name`} aria-describedby={`${id}-${arm.id}-sizes`} onClick={() => onChoose(arm)}>
          <Silhouette arm={arm} />
          <span id={`${id}-${arm.id}-name`} className="sample-name">{sampleTitle(arm)}</span>
          <span id={`${id}-${arm.id}-sizes`} className="sample-sizes">
            <span>{units.text('length', arm.forearmLengthMm)} long, {units.text('length', arm.forearmCircumferenceMm)} round at most, {units.text('length', arm.wristCircumferenceMm)} at the wrist</span>
            <span>Body {units.text('mass', arm.bodyMassKg)}, forearm and hand {units.text('mass', arm.forearmMassKg + arm.handMassKg)}</span>
            <span>{arm.photo.skin.name} skin on a {arm.photo.table.name} table</span>
          </span>
        </button>
      </li>)}
    </ul>
  </dialog>;
}

/** The arm seen from above, hand to the left, from the same sections its photos are drawn from. */
function Silhouette({ arm }: { arm: SampleArm }) {
  // The right arm, palm down with the hand to the left, has its thumb toward the bottom of the view.
  const thumb = arm.side === 'right' ? 1 : -1;
  const edge = (side: 1 | -1) => arm.stations.map(({ atMm, halfWidthMm }) => `${atMm},${side * halfWidthMm}`);
  const [r, g, b] = arm.photo.skin.rgb;
  const wrist = arm.stations.find(station => station.atMm === 0)!.halfWidthMm;
  return <svg className="sample-shape" viewBox={`${FROM} ${-HALF} ${TO - FROM} ${2 * HALF}`} aria-hidden="true">
    <polygon points={[...edge(1), ...edge(-1).reverse()].join(' ')} fill={`rgb(${r} ${g} ${b})`} />
    <path className="sample-thumb" stroke={`rgb(${r} ${g} ${b})`} d={`M -20 ${thumb * wrist * 0.7} Q ${-0.25 * arm.handLengthMm} ${thumb * (wrist + 20)} ${-0.44 * arm.handLengthMm} ${thumb * (wrist + 18)}`} />
    <line className="sample-wrist" x1="0" x2="0" y1={-wrist} y2={wrist} />
  </svg>;
}
