/* How each station state looks, following high-performance HMI practice: grey while normal, colour only for what is
 * abnormal, and never colour alone, so each state also has its own icon and its words. */
import {
  CircleDot, Circle, CircleArrowRight, TriangleAlert, OctagonX, Lock, Wrench, BadgeCheck, CirclePause, Clock, ZapOff,
  type LucideIcon,
} from 'lucide-react';
import type { Alarm, StationStatus } from '../sim';

export type Tone = 'normal' | 'waiting' | 'fault' | 'safety' | 'maintenance' | 'approval' | 'quality' | 'planned';

export const STATUS_LOOK: Readonly<Record<StationStatus, { icon: LucideIcon; tone: Tone; label: string }>> = {
  working: { icon: CircleDot, tone: 'normal', label: 'Working' },
  starved: { icon: Circle, tone: 'waiting', label: 'Starved' },
  blocked: { icon: CircleArrowRight, tone: 'waiting', label: 'Blocked' },
  faulted: { icon: TriangleAlert, tone: 'fault', label: 'Fault' },
  tripped: { icon: ZapOff, tone: 'fault', label: 'Tripped' },
  'safety-stop': { icon: OctagonX, tone: 'safety', label: 'Safety stop' },
  'locked-out': { icon: Lock, tone: 'maintenance', label: 'Locked out' },
  'in-repair': { icon: Wrench, tone: 'maintenance', label: 'In repair' },
  'awaiting-restart': { icon: BadgeCheck, tone: 'approval', label: 'Needs approval' },
  held: { icon: CirclePause, tone: 'quality', label: 'Quality hold' },
  paused: { icon: CirclePause, tone: 'planned', label: 'Paused' },
  routine: { icon: Clock, tone: 'planned', label: 'Routine' },
  'planned-stop': { icon: Clock, tone: 'planned', label: 'Planned stop' },
};

/** How each alarm priority looks, after ISA-101 and ISA-18.2: a number, 1 the most urgent, inside a shape of its own, so
 * a priority reads by number and shape as well as by colour. */
export const PRIORITY_LOOK: Readonly<Record<Alarm['priority'], { number: number; shape: 'square' | 'triangle' | 'diamond' | 'circle'; label: string }>> = {
  critical: { number: 1, shape: 'square', label: 'Critical' },
  high: { number: 2, shape: 'triangle', label: 'High' },
  medium: { number: 3, shape: 'diamond', label: 'Medium' },
  low: { number: 4, shape: 'circle', label: 'Low' },
};

export const PRIORITIES: readonly Alarm['priority'][] = ['critical', 'high', 'medium', 'low'];

/** Where a priority's number sits in its shape drawn at (x, y): a triangle's middle lies below the point it is drawn at. */
export function priorityNumberY(shape: (typeof PRIORITY_LOOK)[Alarm['priority']]['shape'], y: number, r: number): number {
  return shape === 'triangle' ? y + r * 0.3 : y;
}

/** A priority's shape as an SVG path centred on (x, y), r across from the centre to a side. */
export function priorityPath(shape: (typeof PRIORITY_LOOK)[Alarm['priority']]['shape'], x: number, y: number, r: number): string {
  switch (shape) {
    case 'square': return `M${x - r},${y - r} h${2 * r} v${2 * r} h${-2 * r} z`;
    case 'triangle': return `M${x},${y - r * 1.25} L${x + r * 1.3},${y + r} L${x - r * 1.3},${y + r} z`;
    case 'diamond': return `M${x},${y - r * 1.35} L${x + r * 1.35},${y} L${x},${y + r * 1.35} L${x - r * 1.35},${y} z`;
    case 'circle': return `M${x - r},${y} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0`;
  }
}
