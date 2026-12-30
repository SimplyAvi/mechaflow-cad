/* The wearer's figures as the hand assist's fields show and take them, in the Measure arm panel and on the standards'
 * steps: the finger stiffness and the grip in the project's units, the wrist's raise in degrees and the grasps a day as
 * plain numbers. What a field holds is kept as the number it stores, in newton-metres and newtons whatever the system,
 * so a field left as it was, or shown again in the other system, moves no stored number and no design code. */
import type { Quantity, UnitSystem, Units } from '../../units/units';
import { ASSIST_LIMITS, type HandAssistSettings } from './assist';

export type FigureKey = 'stiffnessNm' | 'gripN' | 'wristRaiseDeg' | 'graspsPerDay';
export interface WearerFigure { key: FigureKey; name: string; quantity?: Quantity; unit?: string }

export const WEARER_FIGURES: readonly WearerFigure[] = [
  { key: 'stiffnessNm', name: 'Finger stiffness at each knuckle', quantity: 'torque' },
  { key: 'gripN', name: 'Grip at a middle ring', quantity: 'force' },
  { key: 'wristRaiseDeg', name: 'Wrist raised in use', unit: '°' },
  { key: 'graspsPerDay', name: 'Grasps a day' },
];

/** A figure as typed: the text, the system it was typed in, the stored number it reads as (NaN when it reads as none), and
 * the stored number the field held when typing in that system began. */
export interface Typed { text: string; system: UnitSystem; value: number; from: number }
/** The figures typed so far; a figure not in it is the one saved. */
export type Typing = Partial<Record<FigureKey, Typed>>;

/** "Grip at a middle ring (lbf)". */
export const figureLabel = (figure: WearerFigure, units: Units): string =>
  figure.quantity ? units.label(figure.name, figure.quantity) : figure.unit ? `${figure.name} (${figure.unit})` : figure.name;

/** The range a field takes, in the unit on its label. */
export function figureLimits(figure: WearerFigure, units: Units): string {
  const [low, high] = ASSIST_LIMITS[figure.key];
  return figure.quantity ? `From ${units.figure(figure.quantity, low)} to ${units.figure(figure.quantity, high)}` : `From ${low} to ${high}`;
}

/** The number a field holds: what was typed into it, otherwise the saved one. */
export const figureValue = (figure: WearerFigure, saved: HandAssistSettings, typing: Typing): number => typing[figure.key]?.value ?? saved[figure.key];

/** What a field shows: the text typed, while the project is in the system it was typed in; otherwise its number in the
 * project's units. Text that reads as no number is shown as it was typed in either system. */
export function figureText(figure: WearerFigure, saved: HandAssistSettings, typing: Typing, units: Units): string {
  const typed = typing[figure.key];
  if (typed && (typed.system === units.system || !Number.isFinite(typed.value))) return typed.text;
  const value = figureValue(figure, saved, typing);
  return figure.quantity ? units.value(figure.quantity, value) : String(value);
}

const EXPONENT = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)e[-+]?\d+\s*$/i;

/** The typing with this text in a field: a bare number is in the unit on its label, and the text the field showed when
 * typing in this system began reads as the number it held then, to the last figure, however it was edited on the way. */
export function typeFigure(figure: WearerFigure, text: string, saved: HandAssistSettings, typing: Typing, units: Units): Typing {
  const typed = typing[figure.key];
  const from = typed && typed.system === units.system ? typed.from : figureValue(figure, saved, typing);
  let value = Number.NaN;
  if (text.trim() && !figure.quantity) value = Number(text);
  else if (text.trim()) {
    const quantity = figure.quantity!, original = Number.isFinite(from) ? from : undefined;
    let read = units.read(quantity, text, original);
    // The units' reader takes no exponent, which a bare number here always could.
    if (!read.ok && EXPONENT.test(text)) read = units.read(quantity, String(Number(text)), original);
    if (read.ok) value = atLimit(figure, read.value, units);
  }
  return { ...typing, [figure.key]: { text, system: units.system, value, from } };
}

/** The limits are exact in the stored units, metric's, and in US customary they are shown converted to three figures, so
 * a figure typed as the shown limit can fall just outside the stored one: 0.00885 lbf·in is 0.000999916 N·m. There, one
 * outside that reads as a limit at those figures is that limit. A metric figure is never moved. */
function atLimit(figure: WearerFigure, value: number, units: Units): number {
  const [low, high] = ASSIST_LIMITS[figure.key];
  if (units.system === 'metric' || (value >= low && value <= high)) return value;
  const end = value < low ? low : high;
  return units.figure(figure.quantity!, value) === units.figure(figure.quantity!, end) ? end : value;
}

/** The saved settings with every typed figure in place of its saved one. */
export function typedSettings(saved: HandAssistSettings, typing: Typing): HandAssistSettings {
  const settings = { ...saved };
  for (const figure of WEARER_FIGURES) settings[figure.key] = figureValue(figure, saved, typing);
  return settings;
}
