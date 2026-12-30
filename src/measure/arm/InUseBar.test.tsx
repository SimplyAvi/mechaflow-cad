/* The arm assist's in-use bar shows a fault's figures in the project's units. Intent (the ask: in a US customary project
 * the bar's fault readings, meanings and repairs, such as the hot motor's 74 °C past 70 °C and the cable spare's cut
 * length, read in the project's units as the activity bar's lengths do): a fault made to happen says its reading and
 * limit, where the limit comes from, its repair's check and its spare's size and cut length in °F, inches and feet, the
 * overview's repair and log lines say the same, and a metric project reads as written. The faults are those of the
 * design for simulated arm 12 and the session is the bar's own, used as a person would; the person is left out, since
 * standing them in the view takes the whole body, so the wearer's reach to the stop is not shown. */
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
const told = (heading: string) => within(repair()).getByText(heading, { selector: 'dt' }).nextElementSibling!;
/** A figure left in a metric unit: degrees Celsius, millimetres, newtons, newton metres or kilograms. */
const METRIC_FIGURE = /\d (°C|mm|N|N·m|kg)(?![\w·])/;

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
    expect(bar().getByRole('region', { name: 'Faults' })).not.toHaveTextContent(METRIC_FIGURE);
    expect(repair()).not.toHaveTextContent(METRIC_FIGURE);
  });

  it('gives a worn cable’s spare, its size and the length to cut in millimetres in a metric project', () => {
    render(<InUse units={METRIC} />);
    make('Elbow cable due for changing');
    lookAs('Technician');
    openRepair('Elbow cable due for changing');
    expect(told('Spares')).toHaveTextContent(/^3\.2 mm \(1\/8 in\) HMPE braided cord, \d+ mm: the \d+ mm route and 150 mm at each end for its eye splice, from the parts library$/);
  });

  // The cord's 3.2 mm is 0.126 in and each eye splice's 150 mm is 5.91 in; the route is the design's own, in inches, or in
  // feet from 3 ft.
  it('gives them in inches and feet in a US customary project, and so do the overview’s repair and its log', () => {
    render(<InUse units={US_CUSTOMARY} />);
    make('Shoulder motor too hot');
    make('Elbow cable due for changing');
    lookAs('Technician');
    openRepair('Elbow cable due for changing');
    expect(told('Spares')).toHaveTextContent(/^0\.126 in \(1\/8 in\) HMPE braided cord, [\d.]+ (in|ft): the [\d.]+ (in|ft) route and 5\.91 in at each end for its eye splice, from the parts library$/);
    expect(repair()).not.toHaveTextContent(METRIC_FIGURE);
    fireEvent.click(within(repair()).getByRole('button', { name: 'Record the repair' }));
    const overview = within(bar().getByRole('region', { name: 'Overview' }));
    expect(overview.getByRole('list', { name: 'Repairs' })).toHaveTextContent(/^Repaired: elbow cable due for changing at \d+ s, with 0\.126 in \(1\/8 in\) HMPE braided cord$/);
    expect(overview.getByText(/^Log, /).closest('details')).toHaveTextContent('wearer: Shoulder motor too hot made to happen: winding temperature 165 °F, past 158 °F.');
    expect(bar().getByRole('region', { name: 'Overview' })).not.toHaveTextContent(METRIC_FIGURE);
  });
});
