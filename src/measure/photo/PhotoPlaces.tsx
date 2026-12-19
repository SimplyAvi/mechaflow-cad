/* A picture of where the three photos are taken from, since few people know what an angle up from a
 * table looks like: the arm seen from the wrist end, to scale, on white paper wider than itself. */
import { SIDE_ASKED } from './viewpoint';

/** The table's height in the drawing, and the middle of the arm's cross-section. */
const TABLE = 150, MIDDLE = 180, ARM_X = 30, ARM_Y = 22;
/** How far from the arm's middle each phone is drawn, and each side of the white paper reaches. */
const AWAY = 118, PAPER = 150, ARC = 46;

const turn = SIDE_ASKED * Math.PI / 180;
const AIM = TABLE - ARM_Y;

export function PhotoPlaces() {
  return <figure className="photo-places">
    <svg viewBox="0 0 360 160" role="img" aria-label={`Seen from the wrist end: one phone straight above the arm, and one on each side about ${SIDE_ASKED} degrees up from the table, with white paper reaching well past both sides of the arm.`}>
      <rect className="photo-places-table" x={4} y={TABLE + 4} width={352} height={6} />
      <rect className="photo-places-paper" x={MIDDLE - PAPER} y={TABLE} width={2 * PAPER} height={4} />
      <ellipse className="photo-places-arm" cx={MIDDLE} cy={AIM} rx={ARM_X} ry={ARM_Y} />
      {[-90, -SIDE_ASKED, SIDE_ASKED - 180].map(degrees => {
        const at = degrees * Math.PI / 180, x = MIDDLE + AWAY * Math.cos(at), y = AIM + AWAY * Math.sin(at);
        return <g key={degrees}>
          <line className="photo-places-sight" x1={x} y1={y} x2={MIDDLE} y2={AIM} />
          {/* The phone's long side lies across its line of sight. */}
          <rect className="photo-places-phone" x={-3} y={-15} width={6} height={30} rx={2} transform={`translate(${x} ${y}) rotate(${degrees})`} />
        </g>;
      })}
      {[-1, 1].map(side => <g key={side}>
        <path className="photo-places-angle" d={`M ${MIDDLE + side * ARC} ${AIM} A ${ARC} ${ARC} 0 0 ${side > 0 ? 0 : 1} ${MIDDLE + side * ARC * Math.cos(turn)} ${AIM - ARC * Math.sin(turn)}`} />
        <line className="photo-places-angle" x1={MIDDLE + side * ARM_X} y1={AIM} x2={MIDDLE + side * (ARC + 16)} y2={AIM} />
        <text x={MIDDLE + side * (ARC + 24)} y={AIM - 8}>{SIDE_ASKED}°</text>
      </g>)}
    </svg>
    <figcaption>Where to hold the phone, seen from the wrist end. White paper reaches well past the arm on both sides.</figcaption>
  </figure>;
}
