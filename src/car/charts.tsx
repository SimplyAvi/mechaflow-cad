import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { fromStored, toStored, type Quantity, type Units } from '../units/units';

/* What the car lab's simulated views share: how a figure reads, how a model's quantity is shown in each unit system, and
 * what every chart is drawn with. */

export const whole = (value: number): string => Math.round(value).toLocaleString('en-US');
export const fixed = (value: number, digits: number): string => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const figures = (value: number, digits = 3): string => value.toLocaleString('en-US', { maximumSignificantDigits: digits });
export const rpmText = (rpm: number): string => `${whole(rpm)} rpm`;
export const percent = (share: number, digits = 1): string => `${fixed(share * 100, digits)} %`;
/** A name as it reads inside a sentence: "Grinding" becomes "grinding", "CNC machining" stays. */
export const midSentence = (name: string): string => /^[A-Z][a-z]/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name;

/** One of the model's quantities as these views show it: in one unit whatever its size, so a chart's scale and the
 * figures beside it agree. Each takes the figure in the model's own unit. */
export interface Shown {
  unit: string;
  /** "151 N·m". */
  text: (value: number, digits?: number) => string;
  /** "151.5", for a table column headed with the unit. */
  figure: (value: number, digits?: number) => string;
  /** The number a chart plots. */
  number: (value: number) => number;
  /** A number on a chart's scale, back in the model's unit. */
  model: (shown: number) => number;
}

export interface Display { torque: Shown; pressure: Shown; volume: Shown; fuel: Shown; power: Shown; speed: Shown; force: Shown; temperature: (kelvin: number) => string }

/** How this unit system shows what the car's models work out. Road speed is taken in km/h. */
export function display(units: Units): Display {
  const us = units.system === 'us';
  // `perModel` is how many of the unit the project stores the quantity in make one of the model's.
  const of = (quantity: Quantity, unit: string, perModel: number, each = ''): Shown => ({
    unit: `${unit}${each}`,
    text: (value, digits) => `${units.text(quantity, value * perModel, { unit, digits })}${each}`,
    figure: (value, digits) => units.figure(quantity, value * perModel, { unit, digits }),
    number: value => fromStored(quantity, value * perModel, unit),
    model: shown => toStored(quantity, shown, unit) / perModel,
  });
  // Road speed is a distance each hour; in US customary that reads mph.
  const speed = of('distance', us ? 'mi' : 'km', 1, '/h');
  return {
    speed: us ? { ...speed, unit: 'mph', text: (value, digits) => `${speed.figure(value, digits)} mph` } : speed,
    force: of('force', us ? 'lbf' : 'N', 1),
    torque: of('torque', us ? 'lbf·ft' : 'N·m', 1),
    // The model works in bar, a tenth of the megapascal stress is stored in.
    pressure: of('stress', us ? 'psi' : 'bar', 0.1),
    // The model's cubic centimeter is 1,000 of the cubic millimeters volume is stored in.
    volume: of('volume', us ? 'in³' : 'cm³', 1000),
    // Fuel flow is a volume each hour, and a liter is a million cubic millimeters.
    fuel: of('volume', us ? 'gal' : 'L', 1e6, '/h'),
    // The model works in kilowatts and power is stored in watts.
    power: of('power', 'kW', 1000),
    temperature: kelvin => units.text('temperature', kelvin - 273.15),
  };
}

/* What every chart is drawn with. */

export const linear = (from: number, to: number, start: number, end: number) => (value: number): number => start + (value - from) / (to - from) * (end - start);
export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** A round step that splits `span` into about `about` parts: 1, 2, 2.5 or 5 times a power of ten. */
export function roundStep(span: number, about: number): number {
  const raw = span / about, power = 10 ** Math.floor(Math.log10(raw)), lead = raw / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 2.5 ? 2.5 : lead <= 5 ? 5 : 10) * power;
}
export const ticks = (low: number, high: number, step: number): number[] => {
  const list: number[] = [];
  for (let value = Math.ceil(low / step - 1e-9) * step; value <= high + step * 1e-9; value += step) list.push(Number(value.toPrecision(12)));
  return list;
};

/** The width an element is given, so a chart is drawn one unit to the pixel and its lettering keeps its size in a narrow window. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(520);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = (): void => {
      const measured = Math.round(element.getBoundingClientRect().width);
      if (measured > 0) setWidth(measured);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export const Simulated = () => <span className="car-lab-badge">simulated</span>;

export function Card({ name, hint, children }: { name: string; hint: string; children: ReactNode }) {
  const id = useId();
  return <section className="car-lab-card" aria-labelledby={id}>
    <header><h4 id={id}>{name}</h4><Simulated /></header>
    <p className="car-lab-quiet">{hint}</p>
    {children}
  </section>;
}

/** Figures read out together. `live` tells a screen reader each change; leave it off for figures that change every frame. */
export function Reading({ label, items, live = true }: { label: string; items: readonly (readonly [string, string, string?])[]; live?: boolean }) {
  return <dl className="car-lab-reading" aria-label={label} aria-live={live ? 'polite' : undefined}>
    {items.map(([name, value, note]) => <div key={name}>
      <dt>{name}</dt>
      <dd>{value}{note && <span>{note}</span>}</dd>
    </div>)}
  </dl>;
}
