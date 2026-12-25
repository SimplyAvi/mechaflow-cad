/* How each station state looks, following high-performance HMI practice: grey while normal, colour only for what is
 * abnormal, and never colour alone, so each state also has its own icon and its words. */
import {
  CircleDot, Circle, CircleArrowRight, TriangleAlert, OctagonX, Lock, Wrench, BadgeCheck, CirclePause, Clock,
  type LucideIcon,
} from 'lucide-react';
import type { StationStatus } from '../sim';

export type Tone = 'normal' | 'waiting' | 'fault' | 'safety' | 'maintenance' | 'approval' | 'quality' | 'planned';

export const STATUS_LOOK: Readonly<Record<StationStatus, { icon: LucideIcon; tone: Tone; label: string }>> = {
  working: { icon: CircleDot, tone: 'normal', label: 'Working' },
  starved: { icon: Circle, tone: 'waiting', label: 'Starved' },
  blocked: { icon: CircleArrowRight, tone: 'waiting', label: 'Blocked' },
  faulted: { icon: TriangleAlert, tone: 'fault', label: 'Fault' },
  'safety-stop': { icon: OctagonX, tone: 'safety', label: 'Safety stop' },
  'locked-out': { icon: Lock, tone: 'maintenance', label: 'Locked out' },
  'in-repair': { icon: Wrench, tone: 'maintenance', label: 'In repair' },
  'awaiting-restart': { icon: BadgeCheck, tone: 'approval', label: 'Restart approval' },
  held: { icon: CirclePause, tone: 'quality', label: 'Quality hold' },
  paused: { icon: CirclePause, tone: 'planned', label: 'Paused' },
  routine: { icon: Clock, tone: 'planned', label: 'Routine' },
  'planned-stop': { icon: Clock, tone: 'planned', label: 'Planned stop' },
};
