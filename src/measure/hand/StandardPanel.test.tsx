/* The hand assist standard's panel, without a workspace or a kernel: it opens on the step to do next, shows each
 * step's decisions and reasons, asks the cuff's health questions, says plainly what fails and how to change it, and
 * keeps the export behind the clinician's tick. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssemblyDocument, MeasuredReference } from '../../precision/documents';
import { METRIC } from '../../units/units';
import type { MeasureSession } from '../useMeasure';
import { withReference } from '../reference';
import { ASSIST_DEFAULTS } from './assist';
import { withHandAssistSettings } from './parts';
import { StandardPanel } from './StandardPanel';
import { fitCuff, makeStep, updateToStandard } from './standard';
import { arm, assemblyFor, measured } from './standardTestSupport';

afterEach(cleanup);

const built = (document: AssemblyDocument) => makeStep(makeStep(makeStep(fitCuff(document), 'rings'), 'cables'), 'springs');

function open(document: AssemblyDocument, { checked = false, sampleHand = null as { lengthMm: number; breadthMm: number } | null } = {}) {
  const calls = {
    change: vi.fn(), onMeasure: vi.fn(), onSettings: vi.fn(), onFitCuff: vi.fn(), onMake: vi.fn(), onUpdate: vi.fn(),
    onPlay: vi.fn(), onExport: vi.fn(), onWorn: vi.fn(), onOpenWrist: vi.fn(),
  };
  const session = { change: calls.change, endField: () => {} } as unknown as MeasureSession;
  render(<StandardPanel document={document} documents={[]} session={session} units={METRIC} locked={false} title="Left hand and fingers"
    sampleHand={sampleHand} exporting={null} worn={{ checked, onChange: calls.onWorn }} playing={false}
    onMeasure={calls.onMeasure} onSettings={calls.onSettings} onEndField={() => {}} onFitCuff={calls.onFitCuff} onMake={calls.onMake}
    onUpdate={calls.onUpdate} onPlay={calls.onPlay} onOpenWrist={calls.onOpenWrist} onExport={calls.onExport} onClose={() => {}} />);
  return calls;
}
const panel = () => screen.getByRole('complementary', { name: 'Hand assist standard' });
const step = (number: number) => screen.getByRole('button', { name: new RegExp(`^Step ${number}:`) });

function Harness({ start }: { start: AssemblyDocument }) {
  const [document, setDocument] = useState(start);
  const session = {
    change: (update: (draft: MeasuredReference) => void) => setDocument(current => {
      const next = structuredClone(current.measuredReference!);
      update(next);
      return withReference(current, next) as AssemblyDocument;
    }),
    endField: () => {},
  } as unknown as MeasureSession;
  return <StandardPanel document={document} documents={[]} session={session} units={METRIC} locked={false} title="Left hand and fingers"
    sampleHand={{ lengthMm: 218, breadthMm: 99 }} exporting={null} worn={null} playing={false} onMeasure={() => {}}
    onSettings={settings => setDocument(current => withHandAssistSettings(current, settings))} onEndField={() => {}}
    onFitCuff={() => setDocument(fitCuff)} onMake={step => setDocument(current => makeStep(current, step))}
    onUpdate={() => setDocument(current => updateToStandard(current, []))} onPlay={() => {}} onOpenWrist={() => {}} onExport={() => {}} onClose={() => {}} />;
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
    expect(screen.getByText(/^HS2-[0-9A-F]{4}-[0-9A-F]{4}$/)).toBeInTheDocument();
    expect(step(1)).toHaveAccessibleName(/done$/);
    expect(step(2)).toHaveAttribute('aria-current', 'step');
    expect(within(panel()).getByRole('heading', { level: 3 })).toHaveTextContent('Fit the forearm cuff');
    expect(panel()).toHaveTextContent('Shell wall');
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
    expect(screen.getByRole('table', { name: 'Each ring, made round its lining' }).querySelectorAll('tbody tr')).toHaveLength(9);
    fireEvent.click(screen.getByRole('button', { name: 'Make the rings and linings' }));
    expect(calls.onMake).toHaveBeenCalledWith('rings');
    fireEvent.click(step(4));
    expect(panel()).toHaveTextContent('Make the rings first: the cables run from them.');
    expect(screen.queryByRole('button', { name: 'Make the hand piece and route the cables' })).toBeNull();
  });

  it('says what fails and what to change, and leaves the export until it passes', () => {
    // A wearer who raises the wrist only 25° cannot open the large hand: the wrist reach check fails.
    const calls = open(built(withHandAssistSettings(assemblyFor(arm('arm-24')), { ...ASSIST_DEFAULTS, wristRaiseDeg: 25 })));
    expect(within(panel()).getByRole('heading', { level: 3 })).toHaveTextContent('Check wrist effort and finger force');
    expect(step(6)).toHaveAccessibleName(/fails$/);
    expect(panel()).toHaveTextContent('1 of 14 checks fail');
    const checks = screen.getByRole('list', { name: 'Every check, wrist effort and finger force first' });
    expect(within(checks).getAllByRole('listitem')[0]).toHaveTextContent('Wrist effort to open');
    fireEvent.change(screen.getByRole('textbox', { name: 'Comfortable wrist raise (°)' }), { target: { value: '40' } });
    expect(calls.onSettings).toHaveBeenCalledWith(expect.objectContaining({ wristRaiseDeg: 40 }), 'figures.wristRaiseDeg');
    fireEvent.click(step(7));
    expect(screen.getByRole('button', { name: 'Export the parts' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Play the cup grab' })).toBeDisabled();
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
    expect(ticked.onExport).toHaveBeenCalledWith(expect.objectContaining({ code: expect.stringMatching(/^HS2-/) }));
  });

  it('walks a large hand from its sizes to its parts, and a fix to the wearer’s figures keeps the checks in view', () => {
    render(<Harness start={withReference(assemblyFor(arm('arm-24')), { ...measured(arm('arm-24')), hand: undefined }) as AssemblyDocument} />);
    const title = () => within(panel()).getByRole('heading', { level: 3 });
    // A clinician measured a 25° raise: the hand cannot open by that.
    fireEvent.change(screen.getByRole('textbox', { name: 'Comfortable wrist raise (°)' }), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use the simulated hand, 218 mm by 99 mm' }));
    expect(title()).toHaveTextContent('Fit the forearm cuff');
    fireEvent.click(screen.getByRole('button', { name: 'Fit the cuff…' }));
    for (const no of screen.getAllByRole('radio', { name: 'No' })) fireEvent.click(no);
    fireEvent.click(screen.getByRole('button', { name: 'Fit the cuff' }));
    for (const [made, next] of [['Make the rings and linings', 'Route the cables'], ['Make the hand piece and route the cables', 'Choose the springs'],
      ['Make the spring housing and springs', 'Check wrist effort and finger force']]) {
      fireEvent.click(screen.getByRole('button', { name: made }));
      expect(title()).toHaveTextContent(next);
    }
    expect(panel()).toHaveTextContent('1 of 14 checks fail');
    // The wearer's measured raise, typed: the view stays where it is typed, and says to update the pieces it changes.
    fireEvent.change(screen.getByRole('textbox', { name: 'Comfortable wrist raise (°)' }), { target: { value: '40' } });
    expect(title()).toHaveTextContent('Check wrist effort and finger force');
    // The field stays under the typing hand when this keystroke makes the last check pass.
    expect(screen.getByRole('textbox', { name: 'Comfortable wrist raise (°)' })).toBeInTheDocument();
    expect(panel()).toHaveTextContent('Update the pieces to these figures first. As the design stands, every check passes.');
    expect(step(4)).toHaveAccessibleName(/needs an update$/);
    fireEvent.click(screen.getByRole('button', { name: 'Update to these measurements' }));
    expect(title()).toHaveTextContent('Check wrist effort and finger force');
    expect(panel()).toHaveTextContent('All 14 checks pass. This design is to the standard.');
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
    const raise = () => screen.getByRole('textbox', { name: 'Comfortable wrist raise (°)' });
    fireEvent.change(raise(), { target: { value: '36.' } });
    expect(raise()).toHaveValue('36.');
  });
});
