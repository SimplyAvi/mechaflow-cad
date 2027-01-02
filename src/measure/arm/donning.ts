/* Putting on and taking off a suit for both arms. The one-hand check (everyday.ts) takes the arm the device helps as one
 * that cannot be counted on to work a buckle, and in a design for both arms that is each arm: no hand is free, as the
 * suit standard has it for the wearer's stop (src/suit/standard.ts, noFreeHand). So a helper works every fastening and
 * the wearer does what needs no hand.
 *
 * The steps are made from the fastenings the check reads on the arm being worked, each closed in one step of putting on
 * and opened in one of taking off, and from what that arm's hand wears; the other arm's cuffs and hand go the same way,
 * with the straps its own reading names. Everything is done seated, as the check is read. No step is timed: no figure is
 * known for putting on a suit built this way. See docs/arm-assist-standard.md, "Both arms". */
import type { BodySide } from '../../body/lifelike/joints';
import type { Table } from '../hand/standard';

export const DONNING_HEADING = 'Putting on and taking off';

export type DonningWho = 'Wearer' | 'Helper';
export interface DonningStep {
  who: DonningWho;
  text: string;
  /** The fastenings of the arm being worked that this step closes, or opens, as the one-hand check names them. */
  fastenings: string[];
}
export interface Donning {
  /** The arm whose fastenings the steps name. */
  side: BodySide;
  on: DonningStep[];
  off: DonningStep[];
}
/** A fastening the one-hand check reads: the worn part it is on, and its name. */
export interface Fastened { partId: string; name: string }

/** The worn part that stands for the hand assist, the one thing a hand wears: its pieces are the hand assist's own
 * (docs/hand-assist.md, "The pieces"). The powered grip is an allowance at the end of the forearm's bar with nothing
 * drawn to fit, and the palm hook hangs from that bar, so neither has a step. */
const HAND_ASSIST = 'hand-assist';

/** Fastenings named in a sentence; a step is made only where its list has one. */
const the = (names: string[]): string => {
  const items = names.map(name => `the ${name.toLowerCase()}`);
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0]!;
};

/** The steps a suit for both arms goes on and comes off in, for the arm `side` with the fastenings the one-hand check
 * read on it and the worn parts it has. Putting on, the trunk comes first, so each cuff is set against its arm from a
 * frame the shoulders already carry; taking off, the cuffs come away first and the harness last, as it carries them. A
 * cuff's shell covers only the side of the arm away from the body (the standard's decision 6), so it is set against the
 * arm, not the arm laid in it. */
export function donningBothArms(side: BodySide, fastened: readonly Fastened[], partIds: readonly string[]): Donning {
  const other: BodySide = side === 'left' ? 'right' : 'left';
  const on = (partId: string) => fastened.filter(fastening => fastening.partId === partId).map(fastening => fastening.name);
  const chest = on('chest-strap'), belt = on('waist-belt'), upper = on('upper-straps'), fore = on('forearm-straps');
  const hand = partIds.includes(HAND_ASSIST);
  const helper = (text: string, fastenings: string[] = []): DonningStep => ({ who: 'Helper', text, fastenings });
  const sit: DonningStep = { who: 'Wearer', text: 'Sit upright on a chair with armrests, clear of its back, and let each forearm rest on its armrest.', fastenings: [] };
  return {
    side,
    on: [
      sit,
      helper('From behind, lift the suit on by its back frame with each arm’s part hanging open at its side, slip a shoulder strap over each shoulder and set the back plate against the back.'),
      ...(chest.length ? [helper(`Close ${the(chest)}.`, chest)] : []),
      ...(belt.length ? [helper(`Close ${the(belt)}.`, belt)] : []),
      ...(upper.length ? [helper(`Set the upper arm cuff’s shell against the outer side of the ${side} upper arm and close ${the(upper)}.`, upper)] : []),
      ...(fore.length ? [helper(`With the ${side} forearm level on its armrest, palm down, set the forearm cuff’s shell against its back and outer side and close ${the(fore)}.`, fore)] : []),
      ...(hand ? [helper(`Fit the hand assist on the ${side} hand: the back-of-hand piece, a ring on each finger, and the thumb ring with its strap.`)] : []),
      helper(`Fit the ${other} arm’s cuffs and hand the same way, with the straps its own reading of this step names.`),
    ],
    off: [
      sit,
      helper('See that the suit is stopped before anything is opened.'),
      ...(hand ? [helper(`Take the hand assist off the ${side} hand: the thumb ring and its strap, the ring on each finger, then the back-of-hand piece.`)] : []),
      ...(fore.length ? [helper(`Open ${the(fore)} and lift the forearm cuff’s shell off the ${side} forearm.`, fore)] : []),
      ...(upper.length ? [helper(`Open ${the(upper)} and lift the upper arm cuff’s shell off the ${side} upper arm.`, upper)] : []),
      helper(`Free the ${other} arm’s hand and cuffs the same way.`),
      ...(belt.length ? [helper(`Open ${the(belt)}.`, belt)] : []),
      ...(chest.length ? [helper(`Open ${the(chest)}.`, chest)] : []),
      helper('Slip both shoulder straps off and lift the suit away backwards by its back frame, each arm’s part with it.'),
    ],
  };
}

/** The steps as the standard's panels list a step's tables: each step numbered, with who does it. */
export function donningTables(donning: Donning): Table[] {
  const rows = (steps: readonly DonningStep[]) => steps.map((step, i) => ({ label: `${i + 1}. ${step.text}`, cells: [{ text: step.who }] }));
  return [
    { caption: 'Putting it on, seated', columns: ['Who'], rows: rows(donning.on) },
    { caption: 'Taking it off, seated', columns: ['Who'], rows: rows(donning.off) },
  ];
}
