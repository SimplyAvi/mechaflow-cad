/* The hand assist in the Measure arm panel, without a workspace: the wearer's figures as they are shown and typed in each
 * unit system, and what the design is asked for from them. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssemblyDocument } from '../../precision/documents';
import { METRIC, US_CUSTOMARY, type Units } from '../../units/units';
import type { MeasureSession } from '../useMeasure';
import { ASSIST_DEFAULTS } from './assist';
import { HandAssistSection } from './HandAssistSection';
import { fitCuff } from './standard';
import { arm, assemblyFor } from './standardTestSupport';

afterEach(cleanup);

/** The large simulated hand with its cuff fitted along the palm side, as the forearm piece needs. */
const document: AssemblyDocument = fitCuff(assemblyFor(arm('arm-24')));

function section(units: Units, onPropose = vi.fn()) {
  const session = { change: vi.fn(), endField: () => {} } as unknown as MeasureSession;
  const shown = (with_: Units) => <HandAssistSection reference={document.measuredReference!} document={document} documents={[]} session={session}
    units={with_} locked={false} sampleHand={null} onPropose={onPropose} onReview={() => {}} onUpdate={() => {}} onPlay={() => {}}
    onPalmSide={() => {}} onOpenPart={() => {}} />;
  const { rerender } = render(shown(units));
  return { onPropose, switchTo: (next: Units) => rerender(shown(next)) };
}
const figures = () => screen.getByRole('group', { name: 'The wearer’s figures' });
/** A field by its label; the range it takes, which a screen reader is told, is read after it. */
const field = (label: string) => within(figures()).getByRole('textbox', { name: new RegExp(`^${label.replace(/[()]/g, '\\$&')}`) });
const asked = (term: string) => within(screen.getByRole('region', { name: 'Hand assist' })).getByText(term, { selector: 'dt' }).nextElementSibling!.textContent;

describe('the hand assist in the Measure arm panel', () => {
  // Asked: in a US customary project the wearer's stiffness and grip are shown and typed in lbf·in and lbf, and the design
  // is unchanged. The figures are worked out from the starting ones: 0.03 N·m is 0.265522 lbf·in and 3 N is 0.674427 lbf;
  // 1 lbf is 4.4482216152605 N, kept to twelve figures; the limits of 0.001 to 1 N·m are 0.00885 to 8.85 lbf·in.
  it('shows and takes the stiffness and the grip in US customary, and proposes the figures saved when they are left as they are', () => {
    const { onPropose } = section(US_CUSTOMARY);
    const stiffness = field('Finger stiffness at each knuckle (lbf·in)');
    const grip = field('Grip at a middle ring (lbf)');
    expect(stiffness).toHaveValue('0.265522');
    expect(stiffness).toHaveAccessibleDescription('From 0.00885 to 8.85');
    expect(grip).toHaveValue('0.674427');
    expect(asked('Grip to close the hand')).toMatch(/, against 0\.674 lbf$/);
    // A figure edited and put back as it was shown is the number saved, not the six figures shown.
    fireEvent.change(grip, { target: { value: '0.67442' } });
    fireEvent.change(grip, { target: { value: '0.674427' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose hand assist' }));
    expect(onPropose).toHaveBeenLastCalledWith(ASSIST_DEFAULTS);

    fireEvent.change(grip, { target: { value: '1' } });
    expect(asked('Grip to close the hand')).toMatch(/, against 1 lbf$/);
    fireEvent.click(screen.getByRole('button', { name: 'Propose hand assist' }));
    expect(onPropose).toHaveBeenLastCalledWith({ ...ASSIST_DEFAULTS, gripN: 4.44822161526 });

    fireEvent.change(stiffness, { target: { value: '9' } });
    expect(screen.getByRole('alert')).toHaveTextContent('A finger’s stiffness at its knuckle is 0.00885 to 8.85 lbf·in.');
    // The least stiffness as the range shows it is that least, though 0.00885 lbf·in is a little under 0.001 N·m.
    fireEvent.change(stiffness, { target: { value: '0.00885' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Propose hand assist' }));
    expect(onPropose).toHaveBeenLastCalledWith({ ...ASSIST_DEFAULTS, gripN: 4.44822161526, stiffnessNm: 0.001 });
  });

  // A grip typed in lbf keeps its number when the project goes back to metric, and the figure typed comes back after.
  it('keeps a grip typed in US customary through a change of system', () => {
    const { onPropose, switchTo } = section(US_CUSTOMARY);
    fireEvent.change(field('Grip at a middle ring (lbf)'), { target: { value: '1' } });
    switchTo(METRIC);
    expect(field('Grip at a middle ring (N)')).toHaveValue('4.44822');
    expect(asked('Grip to close the hand')).toMatch(/, against 4\.44822 N$/);
    fireEvent.click(screen.getByRole('button', { name: 'Propose hand assist' }));
    expect(onPropose).toHaveBeenLastCalledWith({ ...ASSIST_DEFAULTS, gripN: 4.44822161526 });
    // Edited in metric and put back as metric showed it, it is still the number typed in lbf.
    fireEvent.change(field('Grip at a middle ring (N)'), { target: { value: '4.4482' } });
    fireEvent.change(field('Grip at a middle ring (N)'), { target: { value: '4.44822' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose hand assist' }));
    expect(onPropose).toHaveBeenLastCalledWith({ ...ASSIST_DEFAULTS, gripN: 4.44822161526 });
    switchTo(US_CUSTOMARY);
    expect(field('Grip at a middle ring (lbf)')).toHaveValue('1');
  });

  // A metric field takes any plain number, as it did before it took units: an exponent too.
  it('shows and takes the figures in metric as it always has', () => {
    const { onPropose } = section(METRIC);
    const stiffness = field('Finger stiffness at each knuckle (N·m)');
    expect(stiffness).toHaveValue('0.03');
    const grip = field('Grip at a middle ring (N)');
    expect(grip).toHaveValue('3');
    fireEvent.change(grip, { target: { value: '2.5' } });
    fireEvent.change(stiffness, { target: { value: '2e-2' } });
    expect(asked('Grip to close the hand')).toMatch(/, against 2\.5 N$/);
    fireEvent.click(screen.getByRole('button', { name: 'Propose hand assist' }));
    expect(onPropose).toHaveBeenLastCalledWith({ ...ASSIST_DEFAULTS, gripN: 2.5, stiffnessNm: 0.02 });
  });
});
