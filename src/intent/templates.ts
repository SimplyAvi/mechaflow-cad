/* The domain templates behind "What are you building?". A template is data: the words
 * that suggest it, the question that separates its kinds, and what each kind assumes
 * when the user leaves a requirement blank. Add a domain by adding an entry. */

export type FieldId = 'payload' | 'reach' | 'cycle-time' | 'digits' | 'grip-force'
  | 'top-speed' | 'acceleration' | 'mass-budget' | 'power';

export interface FieldSpec {
  label: string;
  /** Follows the figure in a one-line summary. Empty where the unit already says what it is. */
  noun: string;
  /** Accepted units, the usual one first. A count has none. */
  units: readonly string[];
  /** A count is a whole number. */
  count?: boolean;
  /** A vehicle's field means nothing to an arm or a hand, and the other way round. */
  only?: 'vehicle' | 'manipulator';
}

export const fields: Record<FieldId, FieldSpec> = {
  payload: { label: 'Payload', noun: 'payload', units: ['kg', 'lb'] },
  reach: { label: 'Reach', noun: 'reach', units: ['m', 'mm', 'cm', 'in', 'ft'], only: 'manipulator' },
  'cycle-time': { label: 'Cycle time', noun: 'cycle', units: ['s'], only: 'manipulator' },
  digits: { label: 'Fingers, counting the thumb', noun: 'fingers', units: [], count: true, only: 'manipulator' },
  'grip-force': { label: 'Grip force', noun: 'grip force', units: ['N'], only: 'manipulator' },
  'top-speed': { label: 'Top speed', noun: 'top speed', units: ['km/h', 'mph'], only: 'vehicle' },
  // A time, and the speed it is timed to.
  acceleration: { label: 'Acceleration from rest', noun: '', units: ['s to 100 km/h', 's to 60 mph'], only: 'vehicle' },
  'mass-budget': { label: 'Mass budget', noun: 'mass budget', units: ['kg', 'lb'], only: 'vehicle' },
  power: { label: 'Peak power', noun: 'peak power', units: ['kW', 'hp'], only: 'vehicle' },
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
  /** Said when the design is asked for before the question is answered. */
  unanswered: string;
  /** Which of the fields that belong to one sort of design this one reads. */
  reads: NonNullable<FieldSpec['only']>;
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
    unanswered: 'Choose what kind of arm first.',
    reads: 'manipulator',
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
    unanswered: 'Choose what kind of hand first.',
    reads: 'manipulator',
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
  {
    id: 'vehicle',
    label: 'Car',
    question: 'What kind of car?',
    unanswered: 'Choose what kind of car first.',
    reads: 'vehicle',
    cues: /\b(cars?|vehicles?|automobiles?|roadster|sedan|saloon|hatchback|coupe|go[- ]?kart)\b/i,
    kinds: [
      {
        id: 'combustion',
        templateId: 'car-combustion',
        label: 'Combustion engine',
        hint: 'An engine, a gearbox and a fuel tank.',
        designName: 'Road car',
        cues: /\b(combustion|petrol|gasoline|diesel|engine|gas[- ]powered)\b/i,
        assumes: {
          'top-speed': { value: 180, unit: 'km/h' }, acceleration: { value: 10, unit: 's to 100 km/h' },
          'mass-budget': { value: 1400, unit: 'kg' }, power: { value: 100, unit: 'kW' },
        },
      },
      {
        id: 'electric',
        templateId: 'car-electric',
        label: 'Electric motor',
        hint: 'A motor, an inverter and a battery pack.',
        designName: 'Electric car',
        cues: /\b(electric|battery[- ]powered|BEV|EV)\b/i,
        assumes: {
          'top-speed': { value: 160, unit: 'km/h' }, acceleration: { value: 9, unit: 's to 100 km/h' },
          'mass-budget': { value: 1700, unit: 'kg' }, power: { value: 120, unit: 'kW' },
        },
      },
    ],
  },
];
