/* The domain templates behind "What are you building?". A template is data: the words
 * that suggest it, the question that separates its kinds, and what each kind assumes
 * when the user leaves a requirement blank. Add a domain by adding an entry. */

export type FieldId = 'payload' | 'reach' | 'cycle-time' | 'digits' | 'grip-force';

export interface FieldSpec {
  label: string;
  /** Accepted units, the usual one first. A count has none. */
  units: readonly string[];
  /** A count is a whole number. */
  count?: boolean;
}

export const fields: Record<FieldId, FieldSpec> = {
  payload: { label: 'Payload', units: ['kg', 'lb'] },
  reach: { label: 'Reach', units: ['m', 'mm', 'cm', 'in', 'ft'] },
  'cycle-time': { label: 'Cycle time', units: ['s'] },
  digits: { label: 'Fingers, counting the thumb', units: [], count: true },
  'grip-force': { label: 'Grip force', units: ['N'] },
};

export interface Quantity { value: number; unit: string | null }

export interface KindSpec {
  id: string;
  /** Recorded on the design brief. Later steps pick a part tree by it. */
  templateId: string;
  label: string;
  hint: string;
  designName: string;
  cues: RegExp;
  /** What is assumed, and asked about, for this kind. In display order. */
  assumes: Partial<Record<FieldId, Quantity>>;
}

export interface DomainSpec {
  id: string;
  label: string;
  question: string;
  cues: RegExp;
  kinds: readonly KindSpec[];
}

const humanLike = /\b(human(oid)?|prosthe\w*|anatom\w*|biomimetic|bionic|exoskeleton)\b/i;

/* Order matters: an arm with a hand on it is designed as an arm. */
export const domains: readonly DomainSpec[] = [
  {
    id: 'arm',
    label: 'Robot arm',
    question: 'What kind of arm?',
    cues: /\b((fore)?arms?|manipulator|scara|pick[- ](and|&|n)[- ]place)\b/i,
    kinds: [
      {
        id: 'industrial',
        templateId: 'arm-industrial',
        label: 'Industrial pick-and-place',
        hint: 'Moves parts between stations. Rigid links with a motor at each joint.',
        designName: 'Pick-and-place arm',
        cues: /\b(industrial|pick[- ](and|&|n)[- ]place|factory|palleti[sz]\w*|assembly line|welding|scara|machine tending)\b/i,
        assumes: { payload: { value: 2, unit: 'kg' }, reach: { value: 0.8, unit: 'm' }, 'cycle-time': { value: 5, unit: 's' } },
      },
      {
        id: 'human',
        templateId: 'arm-human',
        label: 'Human or prosthetic arm',
        hint: 'Shaped and jointed like a person’s arm, down to the fingers.',
        designName: 'Human-like arm',
        cues: humanLike,
        assumes: { payload: { value: 2, unit: 'kg' }, reach: { value: 0.65, unit: 'm' } },
      },
    ],
  },
  {
    id: 'hand',
    label: 'Hand',
    question: 'What kind of hand?',
    // Not "hand-built" or "by hand", which say how something is made.
    cues: /(?<!\bby |\bon )\b(hand(?![-\w])|hands\b|fingers?|thumb|gripper)\b/i,
    kinds: [
      {
        id: 'anatomical',
        templateId: 'hand-anatomical',
        label: 'Prosthetic or anatomical hand',
        hint: 'Jointed fingers and a thumb, moved by tendons or small actuators.',
        designName: 'Anatomical hand',
        cues: humanLike,
        assumes: { digits: { value: 5, unit: null }, 'grip-force': { value: 20, unit: 'N' } },
      },
      {
        id: 'robot',
        templateId: 'hand-robot',
        label: 'Robot hand or gripper',
        hint: 'An end effector that grasps parts for a machine.',
        designName: 'Robot gripper',
        cues: /\b(robot\w*|gripper|industrial|factory|end[- ]effector)\b/i,
        assumes: { digits: { value: 3, unit: null }, 'grip-force': { value: 40, unit: 'N' } },
      },
    ],
  },
];
