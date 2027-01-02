/* The suit standard's panel, without a workspace or a body (docs/suit-standard.md). Intent, from the ask and the approved
 * screens: eight steps; the whole-suit step lists seven numbered checks with their states; a suit too heavy to stand up in
 * says what would pass; the result gives the suit code and one parts list; and the limbs can be changed from the panel.
 * The whole path in the app is the gate's suit-standard journey. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { METRIC } from '../units/units';
import { LEGS, WHOLE, suitOf } from './fixtures';
import { SuitStandardPanel } from './SuitStandardPanel';
import type { StepId, SuitDesign } from './standard';

afterEach(cleanup);

const whole = suitOf(WHOLE), legs = suitOf(LEGS);

function show(design: SuitDesign | null, viewing: StepId, config = design?.config ?? WHOLE) {
  const handlers = { onView: vi.fn(), onSelect: vi.fn(), onWearer: vi.fn(), onLimbs: vi.fn(), onExport: vi.fn(), onClose: vi.fn() };
  render(<SuitStandardPanel units={METRIC} locked={false} config={config} wearer="middling" design={design} working={!design} problem=""
    viewing={viewing} selected={null} exported="" {...handlers} />);
  return handlers;
}
const panel = () => screen.getByRole('complementary', { name: 'Suit standard' });
const rows = () => within(within(panel()).getByRole('list', { name: 'Checks of the whole suit' })).getAllByRole('listitem');

describe('the suit standard panel', () => {
  it('has eight steps, and says it is working until the suit is worked out', () => {
    show(null, 'limbs');
    expect(within(panel()).getAllByRole('button', { name: /^Step \d:/ }).map(button => button.textContent)).toEqual(['1Wearer', '2Limbs', '3Core', '4Arms', '5Legs', '6Together', '7Stops', '8Result']);
    expect(within(panel()).getByText(/^Working out the suit/)).toBeTruthy();
  });

  it('lists the seven whole-suit checks by number with each one’s state, and counts them', () => {
    show(whole, 'together');
    expect(rows().map(row => [row.querySelector('.suit-check-name')!.textContent, row.dataset.state])).toEqual([
      ['1. Standing up and sitting down', 'fail'], ['2. Total mass', 'pass'], ['3. Shoulders at or under 376 N', 'pass'], ['4. Straps at or under 16 kPa, 4.2 kPa seated', 'pass'],
      ['5. Modules clear of each other', 'pass'], ['6. Hands reach the slides and pull-tabs', 'pass'], ['7. A stop within reach', 'fail'],
    ]);
    expect(panel().querySelector('.suit-counts')!.textContent).toBe('5 pass2 fail');
  });

  it('says what would pass under the check that fails, and leads to the lightest arms', () => {
    const { onView } = show(whole, 'together');
    const failing = rows()[0]!;
    expect(failing.textContent).toContain('What would pass: about');
    expect(failing.textContent).toContain('kg or less added to the leg suit');
    fireEvent.click(within(failing).getByRole('button', { name: 'Show the lightest arms' }));
    expect(onView).toHaveBeenCalledWith('arms');
  });

  it('picks a check out when its row is pressed', () => {
    const { onSelect } = show(legs, 'together');
    fireEvent.click(within(rows()[2]!).getByRole('button'));
    expect(onSelect).toHaveBeenCalledWith('shoulders');
  });

  it('gives the suit code, the verdict and one parts list on the result, and exports it', () => {
    const { onExport } = show(legs, 'result');
    expect(panel().querySelector('[data-code]')!.textContent).toBe(legs.code);
    expect(within(panel()).getByText('Every module passes its own standard and all 7 whole-suit checks pass. This suit is to the standard.')).toBeTruthy();
    const parts = within(panel()).getByRole('table', { name: 'One parts list for the both legs suit' });
    // A row for each part, one for the whole suit and the heading.
    expect(within(parts).getAllByRole('row')).toHaveLength(legs.parts.length + 2);
    fireEvent.click(within(panel()).getByRole('button', { name: 'Export the suit sheet' }));
    expect(onExport).toHaveBeenCalledWith(legs);
  });

  it('says a failing suit is not to the standard, with what would make each failure pass', () => {
    show(whole, 'result');
    expect(within(panel()).getByText(/^This suit is not to the standard: 2 whole-suit checks fail/)).toBeTruthy();
    expect(within(panel()).getByRole('group', { name: 'What would make each failure pass' }).textContent).toContain('Standing up and sitting down. About');
    expect(within(panel()).getByRole('group', { name: 'What would make each failure pass' }).textContent).toContain('A stop within reach. No place on the chin’s forward path passes both');
  });

  it('changes the limbs from step 2, and keeps the last limb', () => {
    const { onLimbs } = show(legs, 'limbs');
    fireEvent.click(within(panel()).getByRole('checkbox', { name: 'Right arm' }));
    expect(onLimbs).toHaveBeenLastCalledWith({ arms: ['right'], legs: ['left', 'right'] });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Whole body' }));
    expect(onLimbs).toHaveBeenLastCalledWith(WHOLE);
    // The set already worn changes nothing: pressing One leg on a left-leg suit would not move it to the right.
    onLimbs.mockClear();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Two legs' }));
    expect(onLimbs).not.toHaveBeenCalled();
    cleanup();
    show(null, 'limbs', { arms: [], legs: ['left'] });
    expect(within(panel()).getByRole<HTMLInputElement>('checkbox', { name: 'Left leg' }).disabled).toBe(true);
  });

  it('chooses another simulated wearer from step 1', () => {
    const { onWearer } = show(legs, 'wearer');
    fireEvent.change(within(panel()).getByRole('combobox', { name: 'Simulated wearer' }), { target: { value: 'small' } });
    expect(onWearer).toHaveBeenCalledWith('small');
  });
});
