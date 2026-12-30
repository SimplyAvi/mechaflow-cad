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

/** A figure as typed: the text, the system it was typed in, and the stored number it reads as, NaN when it reads as none. */
export interface Typed { text: string; system: UnitSystem; value: number }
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

/** The typing with this text in a field: a bare number is in the unit on its label, and the text the field showed reads
 * as the number it held, to the last figure. */
export function typeFigure(figure: WearerFigure, text: string, saved: HandAssistSettings, typing: Typing, units: Units): Typing {
  let value = Number.NaN;
  if (text.trim() && !figure.quantity) value = Number(text);
  else if (text.trim()) {
    const held = figureValue(figure, saved, typing);
    const read = units.read(figure.quantity!, text, Number.isFinite(held) ? held : undefined);
    if (read.ok) value = read.value;
  }
  return { ...typing, [figure.key]: { text, system: units.system, value } };
}

/** The saved settings with every typed figure in place of its saved one. */
export function typedSettings(saved: HandAssistSettings, typing: Typing): HandAssistSettings {
  const settings = { ...saved };
  for (const figure of WEARER_FIGURES) settings[figure.key] = figureValue(figure, saved, typing);
  return settings;
}
