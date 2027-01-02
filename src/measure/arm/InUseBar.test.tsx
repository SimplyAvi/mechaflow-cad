/* The arm assist's in-use bar shows a fault's figures in the project's units. Intent (the ask: in a US customary project
 * the bar's fault readings, meanings and repairs, such as the hot motor's 74 °C past 70 °C and the cable spare's cut
 * length, read in the project's units as the activity bar's lengths do): a fault made to happen says its reading and
 * limit, where the limit comes from, its repair's check and its spare's cut length in °F, inches and feet, the
 * overview's log says the same, and a metric project reads as written. A spare stays named as the parts library names
 * it (docs/arm-assist-standard.md, "Repairs"), in the spares and where the fault's own texts name it. And (the ask: the
 * overview names each spare of a recorded repair as the parts library names it, NEMA 23 and not nEMA 23) a recorded
 * repair's line on the overview gives a library spare's name as written, and any other spare with a small first letter.
 * The faults are those of the design for simulated arm 12 and the session is the bar's own, used as a person would; the
 * person is left out, since standing them in the view takes the whole body, so the wearer's reach to the stop is not shown. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../../body/person';
import { newAssembly } from '../../precision/documents';
import { METRIC, US_CUSTOMARY, type Units } from '../../units/units';
import { SAMPLE_ARMS } from '../sample/arms';
import type { Everyday } from './everyday';
import { InUseBar, useInUse } from './InUseBar';
import { drawArm, inputsOf, withSimulatedArm } from './progress';
import { armDesign } from './standard';

afterEach(cleanup);

const design = armDesign(inputsOf(drawArm(withSimulatedArm(withPerson(newAssembly('Arm 12'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')),
  SAMPLE_ARMS.find(arm => arm.id === 'arm-12')!), 2), 2)!);
const everyday = { prep: { side: 'left', input: { parts: [] } } } as unknown as Everyday;

function InUse({ units }: { units: Units }) {
  const inUse = useInUse(everyday, design, 0);
  return <InUseBar inUse={inUse} everyday={everyday} design={design} units={units} reducedMotion onClose={() => {}} />;
}

const bar = () => within(screen.getByRole('region', { name: 'Arm assist in use' }));
const lookAs = (role: string) => fireEvent.click(within(bar().getByRole('group', { name: 'Looking as' })).getByRole('button', { name: role }));
function make(fault: string) {
  const select = bar().getByLabelText<HTMLSelectElement>('Make a fault happen');
  fireEvent.change(select, { target: { value: [...select.options].find(option => option.text === fault)!.value } });
  fireEvent.click(bar().getByRole('button', { name: 'Make it happen' }));
}
const fault = (name: string) => within(bar().getByRole('region', { name: 'Faults' })).getByText(name, { exact: false }).closest('li')!;
const openRepair = (name: string) => fireEvent.click(within(fault(name)).getByRole('button', { name: 'Open the repair' }));
const repair = () => bar().getByRole('region', { name: 'Repair' });
function record(name: string) {
  openRepair(name);
  fireEvent.click(within(repair()).getByRole('button', { name: 'Record the repair' }));
}
/** The overview's line for each recorded repair, without when it was recorded. */
const repaired = () => within(within(bar().getByRole('region', { name: 'Overview' })).getByRole('list', { name: 'Repairs' })).getAllByRole('listitem')
  .map(line => line.textContent!.replace(/ at \d+ s, with /, ', with '));
const told = (heading: string) => within(repair()).getByText(heading, { selector: 'dt' }).nextElementSibling!;
/** A figure left in a metric unit: degrees Celsius, millimetres, newtons, newton metres or kilograms. */
const METRIC_FIGURE = /\d (°C|mm|N|N·m|kg)(?![\w·])/;
/** Arm 12's shoulder motor and the arm assist's cord, as the parts library names them. */
const MOTOR = 'NEMA 23 stepper motor, 1.24 N·m (23HS22-2804S)', CORD = '3.2 mm (1/8 in) HMPE braided cord';
/** What a part of the bar says besides those two names. */
const besidesNames = (part: Element) => part.textContent!.replaceAll(MOTOR, '').replaceAll(CORD, '');

describe('the arm assist in-use bar', () => {
  it('reads a hot motor’s winding, its limit, where the limit comes from and the repair’s check in °C in a metric project', () => {
    render(<InUse units={METRIC} />);
    make('Shoulder motor too hot');
    expect(bar().getByRole('status')).toHaveTextContent('Shoulder motor too hot made to happen: winding temperature 74 °C, past 70 °C.');
    lookAs('Helper');
    expect(fault('Shoulder motor too hot')).toHaveTextContent('Read 74 °C, past 70 °C.');
    expect(fault('Shoulder motor too hot')).toHaveTextContent('so 70 °C is set to be checked against the maker’s figure.');
    openRepair('Shoulder motor too hot');
    expect(told('Check afterwards')).toHaveTextContent('Ten minutes of lifts at the usual help: the winding stays under 70 °C.');
  });

  // 74 °C is 74 × 9 / 5 + 32 = 165.2 °F, and 70 °C is 158 °F.
  it('reads them in °F in a US customary project, with no metric figure left in the fault or its repair', () => {
    render(<InUse units={US_CUSTOMARY} />);
    make('Shoulder motor too hot');
    expect(bar().getByRole('status')).toHaveTextContent('Shoulder motor too hot made to happen: winding temperature 165 °F, past 158 °F.');
    lookAs('Helper');
    expect(fault('Shoulder motor too hot')).toHaveTextContent('Read 165 °F, past 158 °F.');
    expect(fault('Shoulder motor too hot')).toHaveTextContent('so 158 °F is set to be checked against the maker’s figure.');
    openRepair('Shoulder motor too hot');
    expect(told('Check afterwards')).toHaveTextContent('Ten minutes of lifts at the usual help: the winding stays under 158 °F.');
    expect(besidesNames(bar().getByRole('region', { name: 'Faults' }))).not.toMatch(METRIC_FIGURE);
    expect(besidesNames(repair())).not.toMatch(METRIC_FIGURE);
  });

  it('keeps the motor named as the parts library names it in a US customary project, as a spare and as the part at fault', () => {
    render(<InUse units={US_CUSTOMARY} />);
    make('Shoulder motor too hot');
    lookAs('Helper');
    openRepair('Shoulder motor too hot');
    expect(told('Spares')).toHaveTextContent(`${MOTOR}, 1, from the parts library`);
    expect(told('The part')).toHaveTextContent(`The shoulder motor, ${MOTOR}, or a cable rubbing that makes it work harder`);
    expect(fault('Shoulder motor too hot')).toHaveTextContent(`the library gives no temperature rating for ${MOTOR}, so 158 °F is set`);
  });

  it('gives a worn cable’s spare, its size and the length to cut in millimetres in a metric project', () => {
    render(<InUse units={METRIC} />);
    make('Elbow cable due for changing');
    lookAs('Technician');
    openRepair('Elbow cable due for changing');
    expect(told('Spares')).toHaveTextContent(/^3\.2 mm \(1\/8 in\) HMPE braided cord, \d+ mm: the \d+ mm route and 150 mm at each end for its eye splice, from the parts library$/);
  });

  // Each eye splice's 150 mm is 5.91 in; the route is the design's own, in inches, or in feet from 3 ft. The cord keeps
  // its library name, in the spares and on the overview.
  it('gives the length to cut in inches and feet in a US customary project, and the overview’s log reads in °F', () => {
    render(<InUse units={US_CUSTOMARY} />);
    make('Shoulder motor too hot');
    make('Elbow cable due for changing');
    lookAs('Technician');
    openRepair('Elbow cable due for changing');
    expect(told('Spares')).toHaveTextContent(/^3\.2 mm \(1\/8 in\) HMPE braided cord, [\d.]+ (in|ft): the [\d.]+ (in|ft) route and 5\.91 in at each end for its eye splice, from the parts library$/);
    expect(besidesNames(repair())).not.toMatch(METRIC_FIGURE);
    fireEvent.click(within(repair()).getByRole('button', { name: 'Record the repair' }));
    const overview = bar().getByRole('region', { name: 'Overview' });
    expect(within(overview).getByRole('list', { name: 'Repairs' })).toHaveTextContent(/^Repaired: elbow cable due for changing at \d+ s, with 3\.2 mm \(1\/8 in\) HMPE braided cord$/);
    expect(within(overview).getByText(/^Log, /).closest('details')).toHaveTextContent('wearer: Shoulder motor too hot made to happen: winding temperature 165 °F, past 158 °F.');
    expect(besidesNames(overview)).not.toMatch(METRIC_FIGURE);
  });

  // A small first letter on every name, to read on after "with", would give nEMA 23 and arduino Uno. The liner, the
  // strap and a joint limit's "None" are not library parts and read on that way.
  it('names a library spare of a recorded repair on the overview as the parts library names it, and reads any other on with a small first letter', () => {
    render(<InUse units={US_CUSTOMARY} />);
    const faults = ['Shoulder motor too hot', 'Upper arm cuff loose', 'Controller signal lost', 'Shoulder past its limit'];
    for (const name of faults) make(name);
    lookAs('Technician');
    for (const name of faults) record(name);
    expect(repaired()).toEqual([
      `Repaired: shoulder motor too hot, with ${MOTOR}`,
      'Repaired: upper arm cuff loose, with upper arm cuff liner, 25 mm hook-and-loop strap, two to a cuff, through its slots (not in the parts library), 6-axis motion sensor breakout, accelerometer and gyroscope (Adafruit LSM6DSOX)',
      'Repaired: controller signal lost, with Arduino Uno Rev3 microcontroller board',
      'Repaired: shoulder past its limit, with none: the sensor is set, not changed',
    ]);
  });
});
