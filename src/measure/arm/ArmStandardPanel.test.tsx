/* The arm assist standard's panel, without a workspace or a kernel: it asks for a simulated arm first, says above its steps
 * and under each later one that a measured arm it works nothing out for is refused, draws the arm in one click and moves on
 * to its checks, says plainly what fails and what would make it pass, shows beside each step what a day of wearing it asks,
 * and keeps the export behind the clinician's tick. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { personBrief, withPerson } from '../../body/person';
import { newAssembly, type AssemblyDocument } from '../../precision/documents';
import { editDocument } from '../../precision/documentFile';
import { METRIC, US_CUSTOMARY, type Units } from '../../units/units';
import { SAMPLE_ARMS } from '../sample/arms';
import { childsArm } from '../../test/childsArm';
import { ArmStandardPanel } from './ArmStandardPanel';
import { handAssistSettingsOf, withHandAssistSettings } from '../hand/parts';
import { drawArm, withClinicianCheck, withHandEnd, withSimulatedArm } from './progress';

afterEach(cleanup);

const arm = (id: string) => SAMPLE_ARMS.find(item => item.id === id)!;
const blank = () => withPerson(newAssembly('Left arm'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left'));

function Harness({ start, calls, units = METRIC }: { start: AssemblyDocument; calls: { onExport: () => void; onOpenLayout: () => void }; units?: Units }) {
  const [past, setPast] = useState<AssemblyDocument[]>([]);
  const [document, set] = useState(start);
  const setDocument = (change: (current: AssemblyDocument) => AssemblyDocument) => { setPast(earlier => [...earlier, document]); set(change(document)); };
  return <><button type="button" onClick={() => { set(past[past.length - 1]!); setPast(past.slice(0, -1)); }}>Undo</button><ArmStandardPanel document={document} units={units} locked={false} title="Left shoulder, upper arm, elbow, forearm and hand"
    arms={SAMPLE_ARMS.filter(item => item.side === 'left')} safetyFactor={2} exporting={null}
    cleared={(document.metadata.armStandard as { cleared?: string } | undefined)?.cleared ?? null}
    onClinician={(code, ticked) => setDocument(current => withClinicianCheck(current, code, ticked))}
    onSimulated={id => setDocument(current => withSimulatedArm(current, arm(id)))} onMeasure={() => {}} onSettings={() => {}} onEndField={() => {}}
    onHandEnd={handEnd => setDocument(current => withHandEnd(current, handEnd))} onDraw={() => setDocument(current => drawArm(current, 2))}
    onOpenLayout={calls.onOpenLayout} onExport={calls.onExport} onClose={() => {}} everyday={null} activitiesOpen={false} onActivities={() => {}} inUseOpen={false} onInUse={() => {}} /></>;
}
const panel = () => screen.getByRole('complementary', { name: 'Arm assist standard' });
const step = (number: number) => screen.getByRole('button', { name: new RegExp(`^Step ${number}:`) });
const heading = () => within(panel()).getByRole('heading', { level: 3 });
/** The note under the heading of the step on show, apart from the line above the steps. */
const note = () => within(within(panel()).getByRole('region')).getByRole('status');
const NOT_MEASURED = /^Pick a simulated arm or measure the forearm first\.$/;

describe('the arm assist standard panel', () => {
  it('asks for a simulated arm first, then opens on drawing the arm with the design code', () => {
    render(<Harness start={blank()} calls={{ onExport: vi.fn(), onOpenLayout: vi.fn() }} />);
    expect(heading()).toHaveTextContent('Body and size');
    expect(panel()).toHaveTextContent('No design code until the arm is measured.');
    expect(step(4)).toHaveAccessibleName(/not yet$/);
    fireEvent.click(step(5));
    expect(note()).toHaveTextContent(NOT_MEASURED);
    fireEvent.click(step(1));
    fireEvent.change(screen.getByRole('combobox', { name: 'Simulated arm' }), { target: { value: 'arm-12' } });
    expect(screen.getByText(/^AS1-[0-9A-F]{4}-[0-9A-F]{4}$/)).toBeInTheDocument();
    expect(step(1)).toHaveAccessibleName(/done$/);
    expect(step(4)).toHaveAccessibleName(/to do next$/);
  });

  it('says above the steps that a measured arm it works nothing out for is refused, where step 1 says why', () => {
    // A child 1,050 mm tall: the forearm is drawn 153 mm, too short for the forearm ring bearing's two races.
    render(<Harness start={childsArm(1050, [15, 60, 105])} calls={{ onExport: vi.fn(), onOpenLayout: vi.fn() }} />);
    expect(heading()).toHaveTextContent('Body and size');
    expect(within(panel()).getByRole('status')).toHaveTextContent(/^No design code: this arm is refused\. Step 1 says why\.$/);
    expect(within(panel()).getByRole('alert')).toHaveTextContent(/^The forearm is too short for the forearm bar’s ring bearing\./);
    fireEvent.change(screen.getByRole('combobox', { name: 'Simulated arm' }), { target: { value: 'arm-12' } });
    expect(within(panel()).getByRole('status')).toHaveTextContent(/^Design code AS1-[0-9A-F]{4}-[0-9A-F]{4}$/);
  });

  // A forearm too short is refused for its length before the hand is asked for, so with no hand sizes it reads the same.
  it.each([
    ['with its hand sizes', () => childsArm(1050, [15, 60, 105])],
    ['with no hand sizes typed', () => editDocument(childsArm(1050, [15, 60, 105]), draft => { delete draft.measuredReference!.hand; })],
  ])('says under each later step of a measured arm it refuses, %s, that nothing is worked out, where step 1 says why', (_, start) => {
    render(<Harness start={start()} calls={{ onExport: vi.fn(), onOpenLayout: vi.fn() }} />);
    for (let number = 2; number <= 9; number += 1) {
      fireEvent.click(step(number));
      expect(panel()).toHaveTextContent(`Step ${number} of 9`);
      expect(note()).toHaveTextContent(/^Nothing is worked out: this arm is refused\. Step 1 says why\.$/);
      expect(panel()).not.toHaveTextContent('Pick a simulated arm or measure the forearm first.');
    }
    // Another arm, one the standard works out: the cuffs step has no note.
    fireEvent.click(step(1));
    fireEvent.change(screen.getByRole('combobox', { name: 'Simulated arm' }), { target: { value: 'arm-12' } });
    fireEvent.click(step(2));
    expect(within(within(panel()).getByRole('region')).queryByRole('status')).toBeNull();
    expect(panel()).not.toHaveTextContent('Nothing is worked out');
  });

  // The hand assist is the hand end until another is chosen, so the hand's two sizes are part of measuring the arm.
  it.each([
    ['one reading of the forearm', () => childsArm(1050, [15]), /^Two complete readings of the forearm are needed/],
    ['no sizes of the hand', () => editDocument(withSimulatedArm(blank(), arm('arm-12')), draft => { delete draft.measuredReference!.hand; }), /^Type the hand’s length and breadth/],
  ])('says an arm with %s is not measured yet, not refused', (_, start, asked) => {
    render(<Harness start={start()} calls={{ onExport: vi.fn(), onOpenLayout: vi.fn() }} />);
    expect(within(panel()).getByRole('status')).toHaveTextContent(/^No design code until the arm is measured\.$/);
    expect(within(panel()).getByRole('alert')).toHaveTextContent(asked);
    fireEvent.click(step(5));
    expect(note()).toHaveTextContent(NOT_MEASURED);
  });

  it('shows the arm the design holds, so Undo of taking another arm shows the earlier one again', () => {
    render(<Harness start={withSimulatedArm(blank(), arm('arm-12'))} calls={{ onExport: vi.fn(), onOpenLayout: vi.fn() }} />);
    fireEvent.click(step(1));
    const select = screen.getByRole('combobox', { name: 'Simulated arm' }) as HTMLSelectElement;
    expect(select.value).toBe('arm-12');
    fireEvent.change(select, { target: { value: 'arm-24' } });
    expect(select.value).toBe('arm-24');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(select.value).toBe('arm-12');
  });

  it('draws the arm in one click, moves on to the lift, and works every check again for another arm', () => {
    const calls = { onExport: vi.fn(), onOpenLayout: vi.fn() };
    render(<Harness start={withSimulatedArm(blank(), arm('arm-12'))} calls={calls} />);
    fireEvent.click(step(4));
    fireEvent.click(screen.getByRole('button', { name: 'Draw the arm' }));
    expect(heading()).toHaveTextContent('What the arm can lift');
    expect(step(4)).toHaveAccessibleName(/done$/);
    expect(step(5)).toHaveAccessibleName(/passes$/);
    expect(within(panel()).getByRole('list', { name: /^Checks of what the arm can lift/ })).toHaveTextContent('Lift, elbow bent');
    fireEvent.click(step(4));
    fireEvent.click(screen.getByRole('button', { name: 'Open the layout to move the motors' }));
    expect(calls.onOpenLayout).toHaveBeenCalledOnce();
    // Another arm leaves the drawing for the first one's sizes: its step asks for an update.
    fireEvent.click(step(1));
    fireEvent.change(screen.getByRole('combobox', { name: 'Simulated arm' }), { target: { value: 'arm-24' } });
    expect(step(4)).toHaveAccessibleName(/needs an update$/);
    fireEvent.click(step(4));
    expect(panel()).toHaveTextContent('The person’s sizes changed since the arm was drawn. Draw it again to match.');
    expect(panel()).not.toHaveTextContent('missing a point');
    expect(screen.getByRole('button', { name: 'Draw the arm again to these sizes' })).toBeEnabled();
  });

  it('says an arm drawn by an earlier drawing of the standard needs drawing again because the standard draws it differently now', () => {
    // Drawn for these same sizes by the drawing before this one.
    const drawn = editDocument(drawArm(withSimulatedArm(blank(), arm('arm-12')), 2), draft => { (draft.metadata.armStandard as { made: { drawing?: number } }).made.drawing = 2; });
    render(<Harness start={drawn} calls={{ onExport: vi.fn(), onOpenLayout: vi.fn() }} />);
    expect(step(4)).toHaveAccessibleName(/needs an update$/);
    fireEvent.click(step(4));
    expect(panel()).toHaveTextContent('The standard now draws this arm differently from when it was drawn. Draw it again to match.');
    expect(panel()).not.toHaveTextContent('sizes changed');
    fireEvent.click(screen.getByRole('button', { name: 'Draw the arm again to these sizes' }));
    expect(step(4)).toHaveAccessibleName(/done$/);
  });

  it('says what fails and what would make it pass, and offers nothing to export until every check passes', () => {
    const calls = { onExport: vi.fn(), onOpenLayout: vi.fn() };
    // The small arm's wearer with fingers twice a relaxed stroke hand's stiffness, whose springs press the skin past the limits.
    const small = withSimulatedArm(blank(), arm('arm-01'));
    render(<Harness start={drawArm(withHandAssistSettings(small, { ...handAssistSettingsOf(small), stiffnessNm: 0.06 }), 2)} calls={calls} />);
    fireEvent.click(step(9));
    expect(panel()).toHaveTextContent(/\d+ of \d+ checks fail\. The design is not to the standard until they pass\./);
    const fix = within(panel()).getByRole('group', { name: 'What would make each failure pass' });
    expect(within(fix).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Export the parts' })).toBeDisabled();
    // The powered grip is the other hand end: with no hand checks the small arm passes.
    fireEvent.click(step(3));
    fireEvent.click(screen.getByRole('radio', { name: /^The powered grip/ }));
    fireEvent.click(step(9));
    expect(panel()).toHaveTextContent(/All \d+ checks pass\. This design is to the standard\./);
    // The hand end is nothing the drawing reads, so the drawn arm stays as it was and only the clinician's tick is left.
    expect(step(4)).toHaveAccessibleName(/done$/);
    expect(panel()).not.toHaveTextContent('Draw the arm in step 4 to export the parts');
    expect(screen.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' })).toBeEnabled();
  });

  // Asked: in a US customary project every check sentence shows its figures in inches and pounds-force. The 5 kg a wearable
  // arm is held to is 11 lb; 200 g on a finger is 0.441 lbf, or 7.05 oz.
  it('shows every check, its fix and where its limit comes from in the project’s US customary units', () => {
    const small = withSimulatedArm(blank(), arm('arm-01'));
    render(<Harness start={drawArm(withHandAssistSettings(small, { ...handAssistSettingsOf(small), stiffnessNm: 0.06 }), 2)} calls={{ onExport: vi.fn(), onOpenLayout: vi.fn() }} units={US_CUSTOMARY} />);
    fireEvent.click(step(7));
    const mass = within(within(panel()).getByRole('list', { name: 'Checks of mass and the lightest walls' })).getAllByRole('listitem')[0]!;
    expect(mass).toHaveTextContent(/^PassMass of the machine[\d.]+ lb against 11 lb\./);
    expect(mass.querySelector('details')).toHaveTextContent('with the 11 lb a wearable arm is held to');
    fireEvent.click(step(9));
    // The hand's skin checks fail at these fingers: their fix is the check's sentence, its pressure in mmHg and psi.
    const fix = within(panel()).getByRole('group', { name: 'What would make each failure pass' });
    expect(fix).toHaveTextContent(/mmHg \([\d.]+ psi\) on the skin under the middle ring/);
    expect(fix).not.toHaveTextContent(/kPa/);
    const every = within(within(panel()).getByRole('list', { name: 'Every check' })).getAllByRole('listitem');
    expect(every.find(item => item.querySelector('strong')!.textContent === 'Hand: Pull on a finger at rest')).toHaveTextContent(/, against 0\.441 lbf \(7\.05 oz\)\./);
    const skin = every.find(item => item.querySelector('strong')!.textContent === 'Hand: Skin under the middle rings')!;
    expect(within(skin).getByText('To pass:').closest('p')).toHaveTextContent(/^To pass: [\d.]+ mmHg \([\d.]+ psi\)/);
  });

  it('exports only after a clinician is told to check this design’s code', () => {
    const calls = { onExport: vi.fn(), onOpenLayout: vi.fn() };
    render(<Harness start={drawArm(withSimulatedArm(blank(), arm('arm-12')), 2)} calls={calls} />);
    fireEvent.click(step(9));
    const exportButton = screen.getByRole('button', { name: 'Export the parts' });
    expect(exportButton).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }));
    expect(exportButton).toBeEnabled();
    fireEvent.click(exportButton);
    expect(calls.onExport).toHaveBeenCalledWith(expect.objectContaining({ code: expect.stringMatching(/^AS1-/), passes: true }));
  });

  // Asked: each day-to-day aspect where it belongs in the standard, with its figure, its source and a short note on why it
  // matters, read beside the result.
  it('shows each step’s day-to-day checks and stated limits beside its own checks, each saying why it matters', () => {
    render(<Harness start={drawArm(withSimulatedArm(blank(), arm('arm-12')), 2)} calls={{ onExport: vi.fn(), onOpenLayout: vi.fn() }} />);
    fireEvent.click(step(6));
    const day = within(within(panel()).getByRole('list', { name: 'Day to day checks' })).getAllByRole('listitem');
    expect(day.map(item => item.querySelector('strong')!.textContent)).toEqual(['Lasts a day of use', 'Charges overnight', 'Flies without asking the airline']);
    // Arm 12's pack: 8 cells of 3.6 V and 4.5 Ah, 129.6 Wh.
    expect(day[2]).toHaveTextContent(/^FailFlies without asking the airlineThe pack holds 129\.6 Wh, over the 100 Wh/);
    expect(day[2]).toHaveTextContent('Why it matters: A wearer who needs the arm away from home');
    expect(day[2]!.querySelector('details')).toHaveTextContent('faa.gov');
    expect(within(panel()).getByRole('list', { name: 'Limits stated' })).toHaveTextContent(/^LimitKeeps splashed water out.*IPX4/);
    expect(panel()).toHaveTextContent('What a day of wearing it asks: read beside the result, not yet part of it. 2 of 3 fail. One limit is stated');
    fireEvent.click(step(2));
    expect(within(panel()).getByRole('list', { name: 'Day to day checks' })).toHaveTextContent(/^PassLiners come out and wash/);
    // Beside the result: the design is to the standard whatever they read.
    fireEvent.click(step(9));
    expect(within(within(panel()).getByRole('list', { name: 'Day to day checks' })).getAllByRole('listitem')).toHaveLength(6);
    expect(panel()).toHaveTextContent(/All \d+ checks pass\. This design is to the standard\./);
  });
});
