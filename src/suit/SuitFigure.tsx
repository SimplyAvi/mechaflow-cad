/* The wearer drawn flat from the front with the suit's core and a module on each picked limb, for picking limbs. The
 * wearer faces you, so their right is on your left. It places things in principle only: the suit itself is drawn on the
 * lifelike simulated body in the 3D view. Each limb is also a button beside the figure, so nothing needs a pointer. */
import type { ReactNode } from 'react';
import type { Side } from '../body/sides';
import type { SuitConfig } from './core';
import { freeHand, noFreeHand } from './standard';

const SKIN = '#e0ad8a', SKIN_EDGE = '#b9825f', SHELL = '#e8eef4', SHELL_EDGE = '#6f8194', STRAP = '#2c3946', CABLE = '#1c6dd0',
  CORD = '#e3a21a', CORD_DARK = '#7d5a10', DOCK = '#225f9f';
type Point = [number, number];
/** The joints of the side drawn on the viewer's left, which is the wearer's right. */
const JOINT = { shoulder: [96, 138], elbow: [80, 252], wrist: [70, 352], hand: [66, 390], hip: [136, 338], knee: [132, 466], ankle: [130, 572], foot: [123, 596] } as const satisfies Record<string, Point>;
const WIDTH = 320;
const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const SIDES: readonly Side[] = ['right', 'left'];

function Bar({ a, b, width, stroke, ...rest }: { a: Point; b: Point; width: number; stroke: string } & React.SVGProps<SVGLineElement>) {
  return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={stroke} strokeWidth={width} strokeLinecap="round" {...rest} />;
}
const Limb = ({ a, b, width }: { a: Point; b: Point; width: number }) => <><Bar a={a} b={b} width={width + 2.4} stroke={SKIN_EDGE} /><Bar a={a} b={b} width={width} stroke={SKIN} /></>;
function Shell({ a, b, from, to, width }: { a: Point; b: Point; from: number; to: number; width: number }) {
  const p = lerp(a, b, from), q = lerp(a, b, to);
  return <><Bar a={p} b={q} width={width + 2.6} stroke={SHELL_EDGE} /><Bar a={p} b={q} width={width} stroke={SHELL} /></>;
}

export function SuitFigure({ config, onToggle, label }: {
  config: SuitConfig;
  /** A click on a limb picks or drops it. Left out, the figure only shows the suit. */
  onToggle?: (limb: 'arm' | 'leg', side: Side) => void;
  label: string;
}) {
  const x = (side: Side, value: number) => side === 'right' ? value : WIDTH - value;
  const at = (side: Side, point: Point): Point => [x(side, point[0]), point[1]];
  const arm = (side: Side) => config.arms.includes(side), leg = (side: Side) => config.legs.includes(side);
  const group = (limb: 'arm' | 'leg', side: Side, on: boolean, children: ReactNode) =>
    <g key={`${limb}-${side}`} className="suit-limb" data-limb={`${limb}-${side}`} data-picked={on || undefined} onClick={onToggle ? () => onToggle(limb, side) : undefined}>{children}</g>;
  const free = freeHand(config);

  return <svg className="suit-figure" viewBox="-10 0 340 620" role="img" aria-label={label} data-pick={onToggle ? true : undefined}>
    <ellipse cx="160" cy="606" rx="112" ry="11" fill="rgba(38,52,68,0.09)" />
    <text x="84" y="22" textAnchor="middle" className="suit-figure-side">WEARER’S RIGHT</text>
    <text x="236" y="22" textAnchor="middle" className="suit-figure-side">WEARER’S LEFT</text>
    {/* Each arm module's two motors sit on the back panel: from the front they show above the shoulder. */}
    {SIDES.filter(arm).map(side => <g key={side}><circle cx={x(side, 118)} cy="104" r="10" fill="#3a4654" stroke="#1f2a36" strokeWidth="1.5" /><circle cx={x(side, 118)} cy="104" r="3.5" fill="#8a98a8" /></g>)}

    {SIDES.map(side => {
      const hip = at(side, JOINT.hip), knee = at(side, JOINT.knee), ankle = at(side, JOINT.ankle), foot = at(side, JOINT.foot), on = leg(side);
      return group('leg', side, on, <>
        <Bar a={hip} b={knee} width={56} stroke={DOCK} className="suit-limb-lit" />
        <Bar a={knee} b={ankle} width={42} stroke={DOCK} className="suit-limb-lit" />
        <Limb a={hip} b={knee} width={46} /><Limb a={knee} b={ankle} width={33} />
        <ellipse cx={foot[0]} cy={foot[1]} rx="19" ry="8" fill={SKIN} stroke={SKIN_EDGE} strokeWidth="1.2" />
      </>);
    })}
    <path d="M106,118 C128,108 192,108 214,118 C234,124 242,136 236,158 L222,248 C217,280 214,304 216,338 C217,356 204,370 190,370 L130,370 C116,370 103,356 104,338 C106,304 103,280 98,248 L84,158 C78,136 86,124 106,118 Z" fill={SKIN} stroke={SKIN_EDGE} strokeWidth="1.4" />
    <rect x="147" y="88" width="26" height="34" rx="9" fill={SKIN} stroke={SKIN_EDGE} strokeWidth="1.2" />
    <ellipse cx="160" cy="60" rx="28" ry="35" fill={SKIN} stroke={SKIN_EDGE} strokeWidth="1.4" />
    <path d="M150,58 q4,-3 8,0 M162,58 q4,-3 8,0 M154,76 q6,4 12,0" stroke="#a8724f" strokeWidth="1.4" fill="none" strokeLinecap="round" opacity="0.6" />

    {/* The core everyone wears: shoulder straps, chest band, hip belt, and a dock at each shoulder and belt side. */}
    {SIDES.map(side => <path key={side} d={`M${x(side, 130)},112 C${x(side, 124)},150 ${x(side, 122)},180 ${x(side, 123)},196 L${x(side, 126)},322`} stroke={STRAP} strokeWidth="8" fill="none" strokeLinecap="round" />)}
    <rect x="90" y="186" width="140" height="13" rx="4" fill={STRAP} />
    <rect x="99" y="318" width="122" height="17" rx="5" fill={STRAP} />
    <rect x="167" y="178" width="28" height="22" rx="4" fill="#fff" stroke={STRAP} strokeWidth="1.6" /><circle cx="176" cy="189" r="4.5" fill="#2e9e44" />
    {SIDES.map(side => <g key={side}>
      <circle cx={x(side, 102)} cy="132" r="6.5" fill={arm(side) ? DOCK : '#fff'} stroke={DOCK} strokeWidth="2.4" />
      <circle cx={x(side, 110)} cy="327" r="6.5" fill={leg(side) ? DOCK : '#fff'} stroke={DOCK} strokeWidth="2.4" />
    </g>)}

    {SIDES.map(side => {
      const shoulder = at(side, JOINT.shoulder), elbow = at(side, JOINT.elbow), wrist = at(side, JOINT.wrist), hand = at(side, JOINT.hand), on = arm(side);
      const off = side === 'right' ? -17 : 17;
      return group('arm', side, on, <>
        <Bar a={shoulder} b={elbow} width={40} stroke={DOCK} className="suit-limb-lit" />
        <Bar a={elbow} b={wrist} width={34} stroke={DOCK} className="suit-limb-lit" />
        <ellipse cx={hand[0]} cy={hand[1]} rx="18" ry="28" fill={DOCK} className="suit-limb-lit" />
        <Limb a={shoulder} b={elbow} width={30} /><Limb a={elbow} b={wrist} width={25} />
        <ellipse cx={hand[0]} cy={hand[1]} rx="12.5" ry="23" fill={SKIN} stroke={SKIN_EDGE} strokeWidth="1.2" transform={`rotate(${side === 'right' ? 6 : -6} ${hand[0]} ${hand[1]})`} />
        {on && <>
          <Shell a={shoulder} b={elbow} from={0.3} to={0.74} width={32} /><Shell a={elbow} b={wrist} from={0.22} to={0.74} width={27} />
          {/* The hand end: a shell on the back of the hand and finger cables on springs. The palm stays clear. */}
          <rect x={hand[0] - 10} y={hand[1] - 16} width="20" height="18" rx="5" fill={SHELL} stroke={SHELL_EDGE} strokeWidth="1.6" />
          {[-1, 0, 1].map(finger => <Bar key={finger} a={[hand[0] + finger * 4.5, hand[1] + 2]} b={[hand[0] + finger * 4.5, hand[1] + 18]} width={1.2} stroke={CABLE} />)}
          <path d={`M${x(side, 118)},110 C${shoulder[0] + off},${shoulder[1] + 10} ${elbow[0] + off},${elbow[1] - 30} ${elbow[0] + off * 0.8},${elbow[1]} L${wrist[0] + off * 0.7},${wrist[1] - 30}`} stroke={CABLE} strokeWidth="1.8" fill="none" strokeDasharray="5 3" />
        </>}
      </>);
    })}

    {SIDES.filter(leg).map(side => {
      const hip = at(side, JOINT.hip), knee = at(side, JOINT.knee), ankle = at(side, JOINT.ankle), out = side === 'right' ? -1 : 1;
      const cord = `M${x(side, 112)},334 C${x(side, 120)},380 ${x(side, 118)},420 ${x(side, 124)},${knee[1] - 10} L${x(side, 128)},${knee[1] + 40}`;
      return group('leg', side, true, <>
        <Shell a={hip} b={knee} from={0.38} to={0.62} width={50} /><Shell a={knee} b={ankle} from={0.18} to={0.4} width={37} />
        <rect x={x(side, 100) - 8} y="338" width="16" height="34" rx="5" fill="#c6d0da" stroke={SHELL_EDGE} strokeWidth="1.5" />
        <rect x={knee[0] + out * 25 - 6} y={knee[1] - 16} width="12" height="32" rx="4" fill="#c6d0da" stroke={SHELL_EDGE} strokeWidth="1.5" />
        <path d={cord} stroke={CORD_DARK} strokeWidth="4.6" fill="none" /><path d={cord} stroke={CORD} strokeWidth="3" fill="none" strokeDasharray="6 3" />
        <rect x={x(side, 112) - 5} y="337" width="10" height="14" rx="2" fill={CORD} stroke={CORD_DARK} strokeWidth="1.4" />
      </>);
    })}

    {/* The wearer's stop for what is worn: the chin pad with both arms in modules, the belt button toward the free hand with one. */}
    {noFreeHand(config) && <rect x="147" y="116" width="26" height="9" rx="4" fill={DOCK} stroke="#163f6b" strokeWidth="1.4" />}
    {config.arms.length > 0 && <circle cx={free ? x(free, 140) : 160} cy="326.5" r="6.5" fill="#d62828" stroke="#fff" strokeWidth="2" />}
  </svg>;
}
