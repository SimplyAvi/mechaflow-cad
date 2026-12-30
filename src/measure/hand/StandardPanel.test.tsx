/* The hand assist standard's panel, without a workspace or a kernel: it opens on the step to do next, shows each
 * step's decisions and reasons, asks the cuff's health questions, says plainly what fails and how to change it, and
 * keeps the export behind the clinician's tick. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssemblyDocument, MeasuredReference } from '../../precision/documents';
import { METRIC, US_CUSTOMARY, type Units } from '../../units/units';
import type { MeasureSession } from '../useMeasure';
import { withReference } from '../reference';
import { ASSIST_DEFAULTS, type HandAssistSettings } from './assist';
import { withHandAssistSettings } from './parts';
import { StandardPanel, type CupGrab } from './StandardPanel';
import { fitCuff, makeStep, updateToStandard } from './standard';
import { arm, assemblyFor, measured } from './standardTestSupport';

afterEach(cleanup);

const built = (document: AssemblyDocument) => makeStep(makeStep(makeStep(fitCuff(document), 'rings'), 'cables'), 'springs');

function open(document: AssemblyDocument, { checked = false, sampleHand = null as { lengthMm: number; breadthMm: number } | null, cupGrab = null as CupGrab | null, units = METRIC as Units } = {}) {
  const calls = {
    change: vi.fn(), onMeasure: vi.fn(), onSettings: vi.fn(), onFitCuff: vi.fn(), onMake: vi.fn(), onUpdate: vi.fn(),
    onPlay: vi.fn(), onExport: vi.fn(), onWorn: vi.fn(),
  };
  const session = { change: calls.change, endField: () => {} } as unknown as MeasureSession;
  render(<StandardPanel document={document} documents={[]} session={session} units={units} locked={false} title="Left hand and fingers"
    sampleHand={sampleHand} exporting={null} worn={{ checked, onChange: calls.onWorn }} cupGrab={cupGrab}
    onMeasure={calls.onMeasure} onSettings={calls.onSettings} onEndField={() => {}} onFitCuff={calls.onFitCuff} onMake={calls.onMake}
    onUpdate={calls.onUpdate} onPlay={calls.onPlay} onExport={calls.onExport} onClose={() => {}} />);
  return calls;
}
const panel = () => screen.getByRole('complementary', { name: 'Hand assist standard' });
const step = (number: number) => screen.getByRole('button', { name: new RegExp(`^Step ${number}:`) });

/** The panel on a design that is saved as the workspace saves it, in the handler of what changed it, with the
 * workspace's Undo and Redo beside it: each change is a step back to the design before it. */
function Harness({ start, units = METRIC, onStored }: { start: AssemblyDocument; units?: Units; onStored?: (settings: HandAssistSettings) => void }) {
  const [{ before, document, after }, setSteps] = useState({ before: [] as AssemblyDocument[], document: start, after: [] as AssemblyDocument[] });
  const setDocument = (change: (current: AssemblyDocument) => AssemblyDocument) => setSteps(steps => ({ before: [...steps.before, steps.document], document: change(steps.document), after: [] }));
  const session = {
    change: (update: (draft: MeasuredReference) => void) => setDocument(current => {
      const next = structuredClone(current.measuredReference!);
      update(next);
      return withReference(current, next) as AssemblyDocument;
    }),
    endField: () => {},
  } as unknown as MeasureSession;
  return <>
    <button type="button" disabled={!before.length} onClick={() => setSteps({ before: before.slice(0, -1), document: before.at(-1)!, after: [document, ...after] })}>Undo</button>
    <button type="button" disabled={!after.length} onClick={() => setSteps({ before: [...before, document], document: after[0]!, after: after.slice(1) })}>Redo</button>
    <StandardPanel document={document} documents={[]} session={session} units={units} locked={false} title="Left hand and fingers"
      sampleHand={{ lengthMm: 218, breadthMm: 99 }} exporting={null} worn={null} cupGrab={null} onMeasure={() => {}}
      onSettings={settings => { onStored?.(settings); setDocument(current => withHandAssistSettings(current, settings)); }} onEndField={() => {}}
      onFitCuff={() => setDocument(fitCuff)} onMake={step => setDocument(current => makeStep(current, step))}
      onUpdate={() => setDocument(current => updateToStandard(current, []))} onPlay={() => {}} onExport={() => {}} onClose={() => {}} />
  </>;
}

describe('the hand assist standard panel', () => {
  it('asks for the hand first, and takes the simulated hand in one click', () => {
    const document = withReference(assemblyFor(arm('arm-12')), { ...measured(arm('arm-12')), hand: undefined });
    const calls = open(document, { sampleHand: { lengthMm: 193, breadthMm: 88 } });
    expect(within(panel()).getByRole('heading', { level: 3 })).toHaveTextContent('Measure the hand and forearm');
    expect(panel()).toHaveTextContent('No design code until the hand and forearm are measured.');
    expect(step(2)).toHaveAccessibleName(/not yet$/);
    fireEvent.click(screen.getByRole('button', { name: 'Use the simulated hand, 193 mm by 88 mm' }));
    expect(calls.change).toHaveBeenCalledWith(expect.any(Function), 'Take the simulated hand');
    fireEvent.click(screen.getByRole('button', { name: 'Measure the forearm from photos' }));
    expect(calls.onMeasure).toHaveBeenCalledWith(true);
  });

  it('opens on the cuff once measured, with the code, what it decided and why', () => {
    const calls = open(assemblyFor(arm('arm-12')));
    expect(screen.getByText(/^HS5-[0-9A-F]{4}-[0-9A-F]{4}$/)).toBeInTheDocument();
    expect(step(1)).toHaveAccessibleName(/done$/);
    expect(step(2)).toHaveAttribute('aria-current', 'step');
    expect(within(panel()).getByRole('heading', { level: 3 })).toHaveTextContent('Fit the forearm cuff');
    expect(panel()).toHaveTextContent('Shell wall');
    // The forearm piece carries the springs on its back, so the cuff opens along the palm side.
    expect(panel()).toHaveTextContent('Open along the palm side');
    expect(within(panel()).getByRole('heading', { name: 'Why' })).toBeInTheDocument();
    // The cuff's health questions come first, every one answered, as when a cuff is proposed from Measurements.
    fireEvent.click(screen.getByRole('button', { name: 'Fit the cuff…' }));
    const fit = screen.getByRole('button', { name: 'Fit the cuff' });
    expect(fit).toBeDisabled();
    for (const no of screen.getAllByRole('radio', { name: 'No' })) fireEvent.click(no);
    fireEvent.click(fit);
    expect(calls.onFitCuff).toHaveBeenCalledOnce();
  });

  it('makes each group of pieces in turn', () => {
    const calls = open(fitCuff(assemblyFor(arm('arm-12'))));
    expect(within(panel()).getByRole('heading', { level: 3 })).toHaveTextContent('Size the finger rings and linings');
    expect(screen.getByRole('table', { name: 'Each ring, made round its lining' }).querySelectorAll('tbody tr')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Make the rings and linings' }));
    expect(calls.onMake).toHaveBeenCalledWith('rings');
    fireEvent.click(step(4));
    expect(panel()).toHaveTextContent('Make the rings first: the cables run from them.');
    expect(screen.queryByRole('button', { name: 'Make the hand piece and route the cables' })).toBeNull();
  });

  it('says what fails and what to change, and leaves the export until it passes', () => {
    // A wearer who grips only 0.5 N at a middle ring cannot close the large hand against its springs.
    const calls = open(built(withHandAssistSettings(assemblyFor(arm('arm-24')), { ...ASSIST_DEFAULTS, gripN: 0.5 })));
    expect(within(panel()).getByRole('heading', { level: 3 })).toHaveTextContent('Check the springs, the grip and the skin');
    expect(step(6)).toHaveAccessibleName(/fails$/);
    expect(panel()).toHaveTextContent('1 of 13 checks fail');
    const checks = screen.getByRole('list', { name: 'Every check, the springs, the grip and finger force first' });
    expect(within(checks).getAllByRole('listitem').slice(0, 2).map(item => item.querySelector('strong')!.textContent)).toEqual(['Springs open the hand', 'Effort to close the hand']);
    fireEvent.change(screen.getByRole('textbox', { name: 'Grip at a middle ring (N)' }), { target: { value: '3' } });
    expect(calls.onSettings).toHaveBeenCalledWith(expect.objectContaining({ gripN: 3 }), 'figures.gripN');
    fireEvent.click(step(7));
    expect(screen.getByRole('button', { name: 'Export the parts' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Play the cup grab' })).toBeDisabled();
  });

  // Asked: in a US customary project every check sentence shows its figures in inches and pounds-force. The limits are
  // typed from their sources: 200 g on a finger is 0.441 lbf, or 7.05 oz, and 100 g is 3.53 oz; a grip of 0.5 N is 0.112 lbf.
  it('shows every check and what to change in the project’s US customary units', () => {
    open(built(withHandAssistSettings(assemblyFor(arm('arm-24')), { ...ASSIST_DEFAULTS, gripN: 0.5 })), { units: US_CUSTOMARY });
    const checks = screen.getByRole('list', { name: 'Every check, the springs, the grip and finger force first' });
    const finger = within(checks).getAllByRole('listitem').find(item => item.querySelector('strong')!.textContent === 'Pull on a finger at rest')!;
    expect(finger).toHaveTextContent(/, against 0\.441 lbf \(7\.05 oz\)\./);
    expect(finger.querySelector('details')).toHaveTextContent('It gives 3.53 to 7.05 oz as the steady pull on a finger.');
    const change = within(panel()).getByRole('group', { name: /^What to change\./ });
    expect(within(change).getAllByRole('listitem').map(item => item.textContent)).toEqual([expect.stringMatching(/^Effort to close the hand\. .* against the 0\.112 lbf the wearer can grip\./)]);
  });

  // Asked: in a US customary project the wearer's stiffness and grip are shown and typed in lbf·in and lbf, and the design
  // is unchanged. The figures are worked out from the saved ones: the starting 0.03 N·m is 0.265522 lbf·in, a grip of
  // 0.5 N is 0.112404 lbf, 0.75 lbf is 3.33616621145 N to twelve figures, and the limits of 0.2 to 50 N are 0.045 to
  // 11.2 lbf.
  it('shows and takes the wearer’s stiffness and grip in US customary, keeping the saved figures as they are', () => {
    const calls = open(built(withHandAssistSettings(assemblyFor(arm('arm-24')), { ...ASSIST_DEFAULTS, gripN: 0.5 })), { units: US_CUSTOMARY });
    const stiffness = screen.getByRole('textbox', { name: 'Finger stiffness at each knuckle (lbf·in)' });
    const grip = screen.getByRole('textbox', { name: 'Grip at a middle ring (lbf)' });
    expect(stiffness).toHaveValue('0.265522');
    expect(grip).toHaveValue('0.112404');
    expect(grip).toHaveAccessibleDescription('From 0.045 to 11.2');
    // Another figure typed leaves the stiffness and the grip at the numbers saved, not at what their fields show.
    fireEvent.change(screen.getByRole('textbox', { name: 'Wrist raised in use (°)' }), { target: { value: '25' } });
    expect(calls.onSettings).toHaveBeenLastCalledWith({ ...ASSIST_DEFAULTS, gripN: 0.5, wristRaiseDeg: 25 }, 'figures.wristRaiseDeg');
    fireEvent.change(grip, { target: { value: '0.75' } });
    expect(calls.onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ gripN: 3.33616621145, stiffnessNm: ASSIST_DEFAULTS.stiffnessNm }), 'figures.gripN');
    fireEvent.change(grip, { target: { value: '3 N' } });
    expect(calls.onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ gripN: 3 }), 'figures.gripN');
    fireEvent.change(grip, { target: { value: '20' } });
    expect(within(panel()).getAllByRole('alert').map(item => item.textContent)).toContain('The wearer’s grip at a middle ring is 0.045 to 11.2 lbf.');
    expect(grip).toHaveValue('20');
  });

  // The figures typed keep their numbers as each keystroke is saved and when the project changes system: 0.11240 lbf is
  // 0.499980109555 N and 0.75 lbf is 3.33616621145 N, to twelve figures.
  it('keeps a figure typed in US customary when the project goes back to metric, with the same design code', () => {
    const start = built(withHandAssistSettings(assemblyFor(arm('arm-24')), { ...ASSIST_DEFAULTS, gripN: 0.5 }));
    const stored = vi.fn();
    const { rerender } = render(<Harness start={start} units={US_CUSTOMARY} onStored={stored} />);
    const grip = () => screen.getByRole('textbox', { name: /^Grip at a middle ring/ });
    const code = () => screen.getByText(/^HS5-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent;
    // A figure edited and put back as it was shown is the number saved before, though the edit on the way was saved.
    fireEvent.change(grip(), { target: { value: '0.11240' } });
    expect(stored).toHaveBeenLastCalledWith(expect.objectContaining({ gripN: 0.499980109555 }));
    fireEvent.change(grip(), { target: { value: '0.112404' } });
    expect(stored).toHaveBeenLastCalledWith(expect.objectContaining({ gripN: 0.5 }));

    fireEvent.change(grip(), { target: { value: '0.75' } });
    expect(stored).toHaveBeenLastCalledWith(expect.objectContaining({ gripN: 3.33616621145 }));
    expect(panel()).toHaveTextContent('All 13 checks pass. This design is to the standard.');
    const typed = code();
    stored.mockClear();
    rerender(<Harness start={start} units={METRIC} onStored={stored} />);
    expect(grip()).toHaveValue('3.33617');
    expect(code()).toBe(typed);
    rerender(<Harness start={start} units={US_CUSTOMARY} onStored={stored} />);
    expect(grip()).toHaveValue('0.75');
    expect(code()).toBe(typed);
    expect(stored, 'a change of system saves nothing').not.toHaveBeenCalled();
    // Another figure typed in metric leaves the grip typed in lbf at its number, not at the six figures its field shows.
    rerender(<Harness start={start} units={METRIC} onStored={stored} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Wrist raised in use (°)' }), { target: { value: '25' } });
    expect(stored).toHaveBeenLastCalledWith(expect.objectContaining({ gripN: 3.33616621145, wristRaiseDeg: 25 }));
  });

  // A bug fixed: a grip typed outside its limits is never saved, and it came back with its alert when Redo returned to
  // the figures it was typed over. The standard starts a wearer's grip at 3 N and takes 0.2 to 50 N.
  it('shows the saved figures after Undo then Redo, not a figure typed outside its limits', () => {
    const stored = vi.fn();
    render(<Harness start={assemblyFor(arm('arm-12'))} onStored={stored} />);
    fireEvent.click(step(1));
    const grip = screen.getByRole('textbox', { name: 'Grip at a middle ring (N)' });
    const alerts = () => within(panel()).queryAllByRole('alert').map(item => item.textContent);
    expect(grip).toHaveValue('3');
    fireEvent.change(grip, { target: { value: '4' } });
    fireEvent.change(grip, { target: { value: '400' } });
    expect(grip).toHaveValue('400');
    expect(alerts()).toEqual(['The wearer’s grip at a middle ring is 0.2 to 50 N.']);
    expect(stored.mock.calls.map(([settings]) => (settings as HandAssistSettings).gripN), 'only the grip inside its limits is saved').toEqual([4]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(grip).toHaveValue('3');
    expect(alerts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(grip).toHaveValue('4');
    expect(alerts()).toEqual([]);
  });

  // The approved plan: a hand too stiff for the springs gets its figures shown plainly, with nothing powered offered.
  it('says plainly when no spring fits a hand too stiff for them, offers nothing powered, and takes a stiffness typed in N·m', () => {
    // A severely spastic knuckle: about 0.55 N·m (Shi et al., Front Bioeng Biotechnol 2020).
    const calls = open(built(withHandAssistSettings(assemblyFor(arm('arm-12')), { ...ASSIST_DEFAULTS, stiffnessNm: 0.55 })));
    expect(panel()).toHaveTextContent('None of the springs fits this hand within every limit');
    expect(screen.queryByRole('button', { name: /Wrist control/ })).toBeNull();
    expect(panel()).not.toHaveTextContent(/Wrist control|motion sensors/);
    // The goal's figure is a stiffness at each knuckle, so that is what the clinician types.
    fireEvent.change(screen.getByRole('textbox', { name: 'Finger stiffness at each knuckle (N·m)' }), { target: { value: '0.06' } });
    expect(calls.onSettings).toHaveBeenCalledWith(expect.objectContaining({ stiffnessNm: 0.06 }), 'figures.stiffnessNm');
  });

  it('keeps the export behind the clinician’s tick', () => {
    const document = built(assemblyFor(arm('arm-12')));
    const calls = open(document);
    expect(within(panel()).getByRole('heading', { level: 3 })).toHaveTextContent('Try the cup grab and export the parts');
    expect(screen.getByRole('button', { name: 'Export the parts' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }));
    expect(calls.onWorn).toHaveBeenCalledWith(true);
    cleanup();
    const ticked = open(document, { checked: true });
    fireEvent.click(screen.getByRole('button', { name: 'Play the cup grab' }));
    expect(ticked.onPlay).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Export the parts' }));
    expect(ticked.onExport).toHaveBeenCalledWith(expect.objectContaining({ code: expect.stringMatching(/^HS5-/) }));
  });

  // Open is not playing, as Pause, a step or the slider stops the cup grab. The figures are the cup grab as the app plays
  // it: 25 s long, its Grip step from 7.5 s.
  it('says in its footer that the cup grab is playing only while it moves', () => {
    const document = built(assemblyFor(arm('arm-12')));
    const foot = () => panel().querySelector('.standard-foot > span');
    for (const [cupGrab, said] of [
      [{ playing: true, seconds: 7.5, durationS: 25 }, 'The cup grab is playing'],
      [{ playing: false, seconds: 7.5, durationS: 25 }, 'The cup grab is open, paused'],
      [{ playing: false, seconds: 0, durationS: 25 }, 'The cup grab is open, waiting at its start'],
      [{ playing: false, seconds: 25, durationS: 25 }, 'The cup grab is open, at its end'],
      [null, ''],
    ] as const) {
      open(document, { cupGrab });
      expect(foot()?.textContent).toBe(said);
      cleanup();
    }
  });

  it('walks a large hand from its sizes to its parts, and a fix to the wearer’s figures keeps the checks in view', () => {
    render(<Harness start={withReference(assemblyFor(arm('arm-24')), { ...measured(arm('arm-24')), hand: undefined }) as AssemblyDocument} />);
    const title = () => within(panel()).getByRole('heading', { level: 3 });
    // A clinician measured a grip of 0.5 N: too weak to close the hand against its springs.
    fireEvent.change(screen.getByRole('textbox', { name: 'Grip at a middle ring (N)' }), { target: { value: '0.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use the simulated hand, 218 mm by 99 mm' }));
    expect(title()).toHaveTextContent('Fit the forearm cuff');
    fireEvent.click(screen.getByRole('button', { name: 'Fit the cuff…' }));
    for (const no of screen.getAllByRole('radio', { name: 'No' })) fireEvent.click(no);
    fireEvent.click(screen.getByRole('button', { name: 'Fit the cuff' }));
    for (const [made, next] of [['Make the rings and linings', 'Route the cables'], ['Make the hand piece and route the cables', 'Choose the springs'],
      ['Make the forearm piece and springs', 'Check the springs, the grip and the skin']]) {
      fireEvent.click(screen.getByRole('button', { name: made }));
      expect(title()).toHaveTextContent(next);
    }
    expect(panel()).toHaveTextContent('1 of 13 checks fail');
    // The wearer's grip measured again, typed: the view stays where it is typed. The grip changes no piece.
    fireEvent.change(screen.getByRole('textbox', { name: 'Grip at a middle ring (N)' }), { target: { value: '3' } });
    expect(title()).toHaveTextContent('Check the springs, the grip and the skin');
    // The field stays under the typing hand when this keystroke makes the last check pass.
    expect(screen.getByRole('textbox', { name: 'Grip at a middle ring (N)' })).toBeInTheDocument();
    expect(panel()).toHaveTextContent('All 13 checks pass. This design is to the standard.');
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByRole('button', { name: 'Play the cup grab' })).toBeEnabled();
  });

  it('keeps a trailing decimal point in the first figure typed once the rings are made', () => {
    // Made pieces hand the saved figures back in the recipe's key order, and typing saves them in the defaults' order:
    // the typed text must survive that change of order.
    render(<Harness start={withReference(assemblyFor(arm('arm-24')), { ...measured(arm('arm-24')), hand: undefined }) as AssemblyDocument} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use the simulated hand, 218 mm by 99 mm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fit the cuff…' }));
    for (const no of screen.getAllByRole('radio', { name: 'No' })) fireEvent.click(no);
    fireEvent.click(screen.getByRole('button', { name: 'Fit the cuff' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make the rings and linings' }));
    fireEvent.click(step(1));
    const raise = () => screen.getByRole('textbox', { name: 'Wrist raised in use (°)' });
    fireEvent.change(raise(), { target: { value: '36.' } });
    expect(raise()).toHaveValue('36.');
  });
});
