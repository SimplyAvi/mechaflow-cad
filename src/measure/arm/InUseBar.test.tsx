/* The arm assist's in-use bar shows a fault's figures in the project's units. Intent (the ask: in a US customary project
 * the bar's fault readings, meanings and repairs, such as the hot motor's 74 °C past 70 °C and the cable spare's cut
 * length, read in the project's units as the activity bar's lengths do): a fault made to happen says its reading and
 * limit, where the limit comes from, its repair's check and its spare's cut length in °F, inches and feet, the
 * overview's log says the same, and a metric project reads as written. A spare stays named as the parts library names
 * it (docs/arm-assist-standard.md, "Repairs"), in the spares and where the fault's own texts name it. And (the ask: in
 * a US customary project the wearer's sentence on moving against the motors gives the push at the hand in pounds-force,
 * with no newtons or kilograms left): the wearer reads each joint's push in lbf alone there, a motor's back-drive torque
 * in lbf·in, and newtons with the mass that weighs as much in a metric project. The faults are those of the design for
 * simulated arm 12 and the session is the bar's own, used as a person would; the person is left out, since standing
 * them in the view takes the whole body, so the wearer's reach to the stop is not shown. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../../body/person';
import { itemById } from '../../library/catalog';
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

/** Arm 12's design with a library actuator at the shoulder whose maker gives a back-drive torque, 1.4 N·m, as a
 * design has once that motor is mounted on the joint. None of the simulated arms' own designs has one. */
const backDriven: typeof design = { ...design, loads: design.loads.map(load => load.pointId === design.ids.shoulder ? { ...load, item: itemById('motor-cubemars-ak60-39')! } : load) };

function InUse({ units, of = design }: { units: Units; of?: typeof design }) {
  const inUse = useInUse(everyday, of, 0);
  return <InUseBar inUse={inUse} everyday={everyday} design={of} units={units} reducedMotion onClose={() => {}} />;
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
const told = (heading: string) => within(repair()).getByText(heading, { selector: 'dt' }).nextElementSibling!;
/** The wearer's paragraph on moving against the motors. */
const push = () => within(bar().getByRole('region', { name: 'What the wearer notices' })).getByText(/^You can always move against the motors\./);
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

  // Arm 12's shoulder gives way at 146.1 N at the hand, which 14.9 kg weighs, and its elbow at 128.6 N, 13.1 kg.
  it('tells the wearer how hard they push against each joint in newtons, with the mass that weighs as much, in a metric project', () => {
    render(<InUse units={METRIC} />);
    expect(push()).toHaveTextContent('Against the help, the shoulder gives way to 146 N at the hand, about 15 kg and the elbow gives way to 129 N at the hand, about 13 kg; held against it for 2 s, the arm stops and lowers. With the power off, the shoulder release frees the arm from the drum.');
  });

  // 146.1 N is 146.1 / 4.448 = 32.8 lbf and 128.6 N is 28.9 lbf: the newtons themselves converted, not the whole
  // newtons the metric sentence rounds them to, which would give the elbow 29 lbf.
  it('tells them in pounds-force alone in a US customary project, with no newtons or kilograms left', () => {
    render(<InUse units={US_CUSTOMARY} />);
    expect(push()).toHaveTextContent('Against the help, the shoulder gives way to 32.8 lbf at the hand and the elbow gives way to 28.9 lbf at the hand; held against it for 2 s, the arm stops and lowers. With the power off, the shoulder release frees the arm from the drum.');
    expect(push().textContent).not.toMatch(METRIC_FIGURE);
    expect(push().textContent).not.toMatch(/\d (lb|oz)\b/);
  });

  // 1.4 N·m is 1.4 / (4.448 × 0.0254) = 12.4 lbf·in.
  it('gives a motor’s back-drive torque, its maker’s figure in N·m, in lbf·in in a US customary project', () => {
    render(<InUse units={METRIC} of={backDriven} />);
    expect(push()).toHaveTextContent('With the power off, the motor turns backwards against 1.4 N·m at the output, the maker\'s figure.');
    cleanup();
    render(<InUse units={US_CUSTOMARY} of={backDriven} />);
    expect(push()).toHaveTextContent('With the power off, the motor turns backwards against 12.4 lbf·in at the output, the maker\'s figure.');
    expect(push().textContent).not.toMatch(METRIC_FIGURE);
  });
});
