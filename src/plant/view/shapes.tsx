/* How each kind of machine is drawn on a process flow drawing and on its data sheet: plain outlines in the drawing's
 * own units, from the top left corner of the machine's box. A tank or a vessel shows what it holds as a grey fill, and
 * what is on its way into it as a lighter fill with a dashed edge above that. A boxed machine's marks keep clear of the
 * box's top right corner, where its stack light stands on the drawing. The stack light is drawn here too. */
import { LAMPS, type FlowShape, type Lamp } from '../sim';

interface ShapeProps {
  shape: FlowShape;
  w: number;
  h: number;
  /** What it holds and what is on its way in, as shares of its capacity; drawn for the shapes that hold something. */
  fill?: number;
  arriving?: number;
}

const INSET = 1.5;

/** The level inside a box with square lower corners: the fill from the bottom, and what is arriving on top of it. */
function Level({ w, h, fill, arriving }: { w: number; h: number; fill: number; arriving: number }) {
  const room = h - 2 * INSET;
  const held = room * fill;
  const coming = room * arriving;
  return <>
    {held > 0 && <rect className="plant-shape-level" x={INSET} y={h - INSET - held} width={w - 2 * INSET} height={held} />}
    {coming > 0 && <rect className="plant-shape-arriving" x={INSET} y={h - INSET - held - coming} width={w - 2 * INSET} height={coming} />}
  </>;
}

/** A vessel's inside from the height `top` down: straight walls, then a dished bottom of radius `r`. */
const dished = (w: number, h: number, r: number, top: number, inset: number): string => {
  const left = inset;
  const right = w - inset;
  const bottom = h - inset;
  if (top <= h - r) return `M${left},${top} H${right} V${h - r} Q${right},${bottom} ${w - r},${bottom} H${r} Q${left},${bottom} ${left},${h - r} Z`;
  // Inside the dish the walls close in, so a low level is narrower than the vessel.
  const narrow = r * (1 - Math.max(0, bottom - top) / (r - inset));
  return `M${left + narrow},${top} H${right - narrow} Q${right - narrow * 0.4},${bottom} ${w - r},${bottom} H${r} Q${left + narrow * 0.4},${bottom} ${left + narrow},${top} Z`;
};

function Vessel({ w, h, fill, arriving }: { w: number; h: number; fill: number; arriving: number }) {
  const r = Math.min(14, w / 4);
  const room = h - 2 * INSET;
  const level = h - INSET - room * fill;
  const above = level - room * arriving;
  const shaft = h * 0.7;
  const blade = w * 0.24;
  return <>
    <path className="plant-shape-body" d={dished(w, h, r, 0, 0)} />
    {arriving > 0 && <path className="plant-shape-arriving" d={dished(w, h, r, above, INSET)} />}
    {fill > 0 && <path className="plant-shape-level" d={dished(w, h, r, level, INSET)} />}
    <rect className="plant-shape-body" x={w / 2 - 5} y={-7} width={10} height={7} rx={1.5} />
    <path className="plant-shape-detail" d={`M${w / 2},0 V${shaft} M${w / 2 - blade},${shaft - 4} L${w / 2 + blade},${shaft + 4} M${w / 2 - blade},${shaft + 4} L${w / 2 + blade},${shaft - 4}`} />
  </>;
}

/** A machine's outline in its box. */
export function MachineShape({ shape, w, h, fill = 0, arriving = 0 }: ShapeProps) {
  const box = <rect className="plant-shape-body" width={w} height={h} rx={3} />;
  const line = <path className="plant-shape-detail" d={`M${w * 0.12},${h * 0.82} H${w * 0.88}`} />;
  switch (shape) {
    case 'tank':
      return <>
        <path className="plant-shape-body" d={`M0,5 Q0,0 5,0 H${w - 5} Q${w},0 ${w},5 V${h} H0 Z`} />
        <Level w={w} h={h} fill={fill} arriving={arriving} />
      </>;
    case 'vessel':
      return <Vessel w={w} h={h} fill={fill} arriving={arriving} />;
    case 'column':
      return <>
        <rect className="plant-shape-body" width={w} height={h} rx={Math.min(9, w / 3)} />
        <path className="plant-shape-detail" d={`M2,${h * 0.34} H${w - 2} M2,${h * 0.66} H${w - 2}`} />
      </>;
    case 'pump': {
      const r = Math.min(w, h) / 2;
      return <>
        <circle className="plant-shape-body" cx={w / 2} cy={h / 2} r={r} />
        <path className="plant-shape-detail" d={`M${w / 2 - r * 0.45},${h / 2 - r * 0.6} L${w / 2 + r * 0.7},${h / 2} L${w / 2 - r * 0.45},${h / 2 + r * 0.6} Z`} />
      </>;
    }
    case 'filter':
      return <>
        <path className="plant-shape-body" d={`M0,3 Q0,0 3,0 H${w - 3} Q${w},0 ${w},3 V${h * 0.72} L${w / 2},${h} L0,${h * 0.72} Z`} />
        <path className="plant-shape-detail is-dashed" d={`M${w * 0.3},${h * 0.16} V${h * 0.62} M${w * 0.7},${h * 0.16} V${h * 0.62}`} />
      </>;
    case 'skid':
      return <>
        <rect className="plant-shape-body" width={w} height={h} rx={2} />
        <path className="plant-shape-detail" d={`M${w * 0.14},${h * 0.34} H${w * 0.86} M${w * 0.14},${h * 0.66} H${w * 0.86}`} />
      </>;
    case 'bay':
      return <>
        <rect className="plant-shape-body" width={w} height={h} rx={2} />
        <rect className="plant-shape-detail" x={w * 0.16} y={h * 0.34} width={w * 0.68} height={h * 0.26} rx={h * 0.12} />
        <circle className="plant-shape-detail" cx={w * 0.3} cy={h * 0.7} r={h * 0.07} />
        <circle className="plant-shape-detail" cx={w * 0.7} cy={h * 0.7} r={h * 0.07} />
      </>;
    case 'rotary':
      return <>
        <rect className="plant-shape-body" width={w} height={h} rx={3} />
        <circle className="plant-shape-detail" cx={w / 2} cy={h * 0.58} r={Math.min(w, h) * 0.26} />
        <circle className="plant-shape-detail" cx={w / 2} cy={h * 0.58} r={1.2} />
      </>;
    case 'conveyor': {
      // Units queue at the end they leave by: a drawing reads left to right and top to bottom.
      const along = w >= h;
      const length = (along ? w : h) - 2;
      const queued = length * fill;
      return <>
        <rect className="plant-shape-body" width={w} height={h} rx={Math.min(w, h) / 3} />
        {queued > 0 && (along
          ? <rect className="plant-shape-level" x={w - 1 - queued} y={1} width={queued} height={h - 2} rx={1} />
          : <rect className="plant-shape-level" x={1} y={h - 1 - queued} width={w - 2} height={queued} rx={1} />)}
      </>;
    }
    case 'robot':
      return <>
        <rect className="plant-shape-body" width={w} height={h} rx={3} />
        <path className="plant-shape-detail" d={`M${w * 0.2},${h * 0.86} H${w * 0.46} M${w * 0.33},${h * 0.86} L${w * 0.42},${h * 0.44} L${w * 0.7},${h * 0.56} L${w * 0.7},${h * 0.7}`} />
        <circle className="plant-shape-detail" cx={w * 0.42} cy={h * 0.44} r={1.6} />
      </>;
    case 'bench':
      return <>
        <rect className="plant-shape-body" width={w} height={h} rx={2} />
        <path className="plant-shape-detail" d={`M0,${h * 0.36} H${w} M${w * 0.14},${h * 0.36} V${h} M${w * 0.86},${h * 0.36} V${h}`} />
      </>;
    case 'cabinet':
      return <>
        <rect className="plant-shape-body" width={w} height={h} rx={2} />
        <path className="plant-shape-detail" d={`M${w / 2},0 V${h} M${w / 2 - 4},${h * 0.44} V${h * 0.56} M${w / 2 + 4},${h * 0.44} V${h * 0.56}`} />
      </>;
    case 'utility':
      return <>
        <rect className="plant-shape-body" width={w} height={h} rx={3} />
        <rect className="plant-shape-gauge" x={5} y={h - 10} width={w - 10} height={5} rx={2.5} />
        {fill > 0 && <rect className="plant-shape-level" x={5} y={h - 10} width={(w - 10) * fill} height={5} rx={2.5} />}
      </>;
    case 'hopper':
      // A bin of loose units over the disc that sorts them onto the line.
      return <>
        {box}
        <path className="plant-shape-detail" d={`M${w * 0.14},${h * 0.2} H${w * 0.6} L${w * 0.46},${h * 0.5} H${w * 0.28} Z`} />
        <ellipse className="plant-shape-detail" cx={w / 2} cy={h * 0.74} rx={w * 0.3} ry={h * 0.1} />
      </>;
    case 'jets':
      return <>
        {box}
        <path className="plant-shape-detail" d={`M${w * 0.14},${h * 0.3} H${w * 0.62} M${w * 0.22},${h * 0.3} V${h * 0.42} M${w * 0.38},${h * 0.3} V${h * 0.42} M${w * 0.54},${h * 0.3} V${h * 0.42}`} />
        <path className="plant-shape-detail is-dashed" d={`M${w * 0.22},${h * 0.46} V${h * 0.74} M${w * 0.38},${h * 0.46} V${h * 0.74} M${w * 0.54},${h * 0.46} V${h * 0.74}`} />
        {line}
      </>;
    case 'reel': {
      // A roll, the web that leaves it, and a label coming off the web.
      const r = Math.min(w, h) * 0.19;
      const web = h * 0.48 + r;
      return <>
        {box}
        <circle className="plant-shape-detail" cx={w * 0.34} cy={h * 0.48} r={r} />
        <circle className="plant-shape-detail" cx={w * 0.34} cy={h * 0.48} r={1.2} />
        <path className="plant-shape-detail" d={`M${w * 0.34},${web} H${w * 0.8}`} />
        <rect className="plant-shape-detail" x={w * 0.62} y={web + 2} width={w * 0.18} height={h * 0.14} />
      </>;
    }
    case 'printer':
      // A print head over the unit it marks.
      return <>
        {box}
        <rect className="plant-shape-detail" x={w * 0.2} y={h * 0.2} width={w * 0.34} height={h * 0.2} rx={1} />
        <path className="plant-shape-detail is-dashed" d={`M${w * 0.37},${h * 0.4} V${h * 0.58}`} />
        <rect className="plant-shape-detail" x={w * 0.24} y={h * 0.58} width={w * 0.26} height={h * 0.24} />
        {line}
      </>;
    case 'scale': {
      const r = Math.min(w, h) * 0.13;
      return <>
        {box}
        <circle className="plant-shape-detail" cx={w * 0.36} cy={h * 0.36} r={r} />
        <path className="plant-shape-detail" d={`M${w * 0.36},${h * 0.36} l${r * 0.6},${-r * 0.6} M${w * 0.16},${h * 0.6} H${w * 0.84} M${w * 0.28},${h * 0.6} L${w * 0.36},${h * 0.8} H${w * 0.64} L${w * 0.72},${h * 0.6}`} />
      </>;
    }
    case 'camera':
      return <>
        {box}
        <rect className="plant-shape-detail" x={w * 0.2} y={h * 0.2} width={w * 0.32} height={h * 0.18} rx={1} />
        <path className="plant-shape-detail" d={`M${w * 0.3},${h * 0.38} V${h * 0.44} H${w * 0.42} V${h * 0.38}`} />
        <path className="plant-shape-detail is-dashed" d={`M${w * 0.3},${h * 0.44} L${w * 0.14},${h * 0.8} M${w * 0.42},${h * 0.44} L${w * 0.58},${h * 0.8}`} />
        {line}
      </>;
    case 'case-open':
      return <>
        {box}
        <path className="plant-shape-detail" d={`M${w * 0.1},${h * 0.24} L${w * 0.2},${h * 0.46} V${h * 0.82} H${w * 0.56} V${h * 0.46} L${w * 0.66},${h * 0.24} M${w * 0.2},${h * 0.46} H${w * 0.56}`} />
      </>;
    case 'case-packed':
      // An open case with the units standing in it, and one on its way down.
      return <>
        {box}
        <path className="plant-shape-detail" d={`M${w * 0.12},${h * 0.36} L${w * 0.2},${h * 0.5} V${h * 0.84} H${w * 0.6} V${h * 0.5} L${w * 0.68},${h * 0.36}`} />
        <path className="plant-shape-detail" d={`M${w * 0.3},${h * 0.58} V${h * 0.84} M${w * 0.4},${h * 0.58} V${h * 0.84} M${w * 0.5},${h * 0.58} V${h * 0.84}`} />
        <path className="plant-shape-detail" d={`M${w * 0.4},${h * 0.18} V${h * 0.44} m${-w * 0.06},${-h * 0.08} l${w * 0.06},${h * 0.08} l${w * 0.06},${-h * 0.08}`} />
      </>;
    case 'case-sealed':
      // A closed case with the tape over its top seam.
      return <>
        {box}
        <rect className="plant-shape-detail" x={w * 0.18} y={h * 0.44} width={w * 0.46} height={h * 0.4} />
        <path className="plant-shape-detail" d={`M${w * 0.18},${h * 0.54} H${w * 0.64} M${w * 0.41},${h * 0.44} V${h * 0.64}`} />
      </>;
    case 'turntable':
      // A load on a turntable, wrapped from a mast beside it.
      return <>
        {box}
        <path className="plant-shape-detail" d={`M${w * 0.16},${h * 0.2} V${h * 0.84}`} />
        <rect className="plant-shape-detail" x={w * 0.36} y={h * 0.36} width={w * 0.3} height={h * 0.38} />
        <ellipse className="plant-shape-detail" cx={w * 0.51} cy={h * 0.8} rx={w * 0.25} ry={h * 0.06} />
        <path className="plant-shape-detail is-dashed" d={`M${w * 0.16},${h * 0.44} L${w * 0.36},${h * 0.48} M${w * 0.16},${h * 0.58} L${w * 0.36},${h * 0.62}`} />
      </>;
    case 'machine':
      return box;
  }
}

export const LAMP_WORDS: Readonly<Record<Lamp, string>> = { red: 'Red', blue: 'Blue', amber: 'Amber', green: 'Green' };
/** What each lamp means, in the words of the plant's design. */
export const LAMP_MEANS: Readonly<Record<Lamp, string>> = {
  red: 'stopped or faulted', blue: 'needs a person', amber: 'needs attention', green: 'running',
};

/** A stack light: four lamps in a column, red at the top, with the one that is lit in its colour. The lamp's place
 * tells its meaning as well as its colour does. `unit` is one lamp's height. */
export function StackLamp({ x, y, lamp, unit = 3.5 }: { x: number; y: number; lamp: Lamp | null; unit?: number }) {
  return <g className="plant-lamp" aria-hidden="true">
    {LAMPS.map((colour, index) => <rect key={colour} x={x} y={y + index * unit} width={unit * 1.5} height={unit}
      className={colour === lamp ? `is-lit lamp-${colour}` : undefined} />)}
  </g>;
}
