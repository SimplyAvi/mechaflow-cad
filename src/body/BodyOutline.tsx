/* The standard human figure, drawn from the proportions in `proportions.ts` inside the classical circle and square,
 * with each region of the body a place to click. A picker, not a medical model: the list beside it does the same
 * for the keyboard, so the figure itself is not a tab stop. */
import { useId } from 'react';
import { type BodyRegionId } from './regions';
import { ARM_REGIONS, LEG_REGIONS, sidesOf, type SideChoice } from './sides';
import { HEIGHT_OF, LENGTH_OF, NAVEL_HEIGHT, joints, type Point } from './proportions';

/** The drawing is in thousandths of the standing height, with the floor at y 1210 so the circle's top stays in view. */
const FLOOR = 1210;
const at = ([x, y]: Point): [number, number] => [Math.round(x * 1000), Math.round(FLOOR - y * 1000)];
const toward = (from: Point, to: Point, by: number): Point => {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return [from[0] + (to[0] - from[0]) * by / length, from[1] + (to[1] - from[1]) * by / length];
};

type Shape =
  | { kind: 'capsule'; from: Point; to: Point; width: number }
  | { kind: 'circle'; centre: Point; radius: number }
  | { kind: 'ellipse'; centre: Point; rx: number; ry: number }
  | { kind: 'block'; points: Point[] };
interface Piece { region: BodyRegionId; side: 'left' | 'right' | null; shape: Shape }

/** Every piece of the figure, big segments first and the joints after them so a joint is clicked where it overlaps a limb. */
function pieces(): Piece[] {
  const out: Piece[] = [];
  const crown = HEIGHT_OF.crown, chin = HEIGHT_OF.chin;
  out.push({ region: 'trunk', side: null, shape: { kind: 'block', points: [
    [-LENGTH_OF.shoulderWidth / 2 - 0.012, HEIGHT_OF.shoulder - 0.012], [LENGTH_OF.shoulderWidth / 2 + 0.012, HEIGHT_OF.shoulder - 0.012],
    [LENGTH_OF.hipWidth / 2 + 0.03, HEIGHT_OF.hip + 0.04], [-LENGTH_OF.hipWidth / 2 - 0.03, HEIGHT_OF.hip + 0.04],
  ] } });
  out.push({ region: 'head-neck', side: null, shape: { kind: 'capsule', from: [0, chin + 0.008], to: [0, HEIGHT_OF.shoulder + 0.012], width: 48 } });
  out.push({ region: 'head-neck', side: null, shape: { kind: 'ellipse', centre: [0, (crown + chin) / 2], rx: 52, ry: Math.round((crown - chin) * 500) } });
  for (const sign of [-1, 1] as const) {
    const side = sign === 1 ? 'left' : 'right';
    const j = joints(sign);
    out.push({ region: 'thigh', side, shape: { kind: 'capsule', from: toward(j.hip, j.knee, 0.045), to: toward(j.knee, j.hip, 0.04), width: 92 } });
    out.push({ region: 'lower-leg', side, shape: { kind: 'capsule', from: toward(j.knee, j.ankle, 0.04), to: toward(j.ankle, j.knee, 0.02), width: 68 } });
    out.push({ region: 'upper-arm', side, shape: { kind: 'capsule', from: toward(j.shoulder, j.elbow, 0.04), to: toward(j.elbow, j.shoulder, 0.03), width: 58 } });
    out.push({ region: 'forearm', side, shape: { kind: 'capsule', from: toward(j.elbow, j.wrist, 0.03), to: toward(j.wrist, j.elbow, 0.025), width: 50 } });
    out.push({ region: 'hand', side, shape: { kind: 'capsule', from: toward(j.wrist, j.fingertip, 0.02), to: j.fingertip, width: 48 } });
    out.push({ region: 'foot', side, shape: { kind: 'ellipse', centre: [j.ankle[0] + sign * 0.012, 0.022], rx: 62, ry: 26 } });
    out.push({ region: 'shoulder', side, shape: { kind: 'circle', centre: j.shoulder, radius: 44 } });
    out.push({ region: 'elbow', side, shape: { kind: 'circle', centre: j.elbow, radius: 38 } });
    out.push({ region: 'wrist', side, shape: { kind: 'circle', centre: j.wrist, radius: 29 } });
    out.push({ region: 'hip', side, shape: { kind: 'circle', centre: j.hip, radius: 52 } });
    out.push({ region: 'knee', side, shape: { kind: 'circle', centre: j.knee, radius: 46 } });
  }
  return out;
}
const PIECES = pieces();
/** The joints are drawn a shade darker than the segments between them, so the limb reads as parts. */
const JOINTS: readonly BodyRegionId[] = ['shoulder', 'elbow', 'wrist', 'hip', 'knee'];

function Drawn({ shape }: { shape: Shape }) {
  switch (shape.kind) {
    case 'capsule': {
      const [x1, y1] = at(shape.from), [x2, y2] = at(shape.to);
      return <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={shape.width} strokeLinecap="round" />;
    }
    case 'circle': {
      const [cx, cy] = at(shape.centre);
      return <circle cx={cx} cy={cy} r={shape.radius} />;
    }
    case 'ellipse': {
      const [cx, cy] = at(shape.centre);
      return <ellipse cx={cx} cy={cy} rx={shape.rx} ry={shape.ry} />;
    }
    case 'block':
      return <polygon points={shape.points.map(point => at(point).join(',')).join(' ')} strokeWidth={26} strokeLinejoin="round" />;
  }
}

export interface BodyOutlineProps {
  /** The regions picked, none before any is. */
  selected: readonly BodyRegionId[];
  /** Which side of the arms and of the legs is selected; both sides are when this is left out. */
  sides?: { arms: SideChoice; legs: SideChoice } | null;
  /** The region under the pointer or the list's focus, lit on the figure. */
  active?: BodyRegionId | null;
  onHover?: (region: BodyRegionId | null) => void;
  /** A click on the figure, which picks or drops a region: the region, and the side of the picture it was on (the person's own left or right). */
  onPick?: (region: BodyRegionId, side: 'left' | 'right' | null) => void;
  /** The figure only shows where on the body a design is; nothing on it can be clicked. */
  shows?: boolean;
}

export function BodyOutline({ selected, sides = null, active = null, onHover, onPick, shows = false }: BodyOutlineProps) {
  const id = useId();
  const [navelX, navelY] = at([0, NAVEL_HEIGHT]);
  const [left, top] = at([-0.5, 1]);
  return <svg className={`body-outline${shows ? ' is-shown' : ''}`} viewBox="-640 0 1280 1230" role="img" aria-labelledby={`${id}-title`}>
    <title id={`${id}-title`}>A standing human figure inside a circle and a square, drawn to standard body proportions</title>
    <rect className="body-frame" x={left} y={top} width={1000} height={1000} />
    <circle className="body-frame" cx={navelX} cy={navelY} r={NAVEL_HEIGHT * 1000} />
    <g className="body-figure">
      {PIECES.map((piece, index) => {
        const { region, side } = piece;
        const chosen = selected.includes(region) && (!sides || !side || sidesOf(ARM_REGIONS.includes(region) ? sides.arms : LEG_REGIONS.includes(region) ? sides.legs : null).includes(side));
        return <g key={index} className="body-part" data-region={region} data-side={side ?? undefined}
          data-joint={JOINTS.includes(region) || undefined} data-lit={(active ? active === region : chosen) || undefined} data-selected={chosen || undefined}
          onPointerEnter={() => onHover?.(region)} onPointerLeave={() => onHover?.(null)} onClick={() => onPick?.(region, side)}>
          <Drawn shape={piece.shape} />
        </g>;
      })}
    </g>
  </svg>;
}
