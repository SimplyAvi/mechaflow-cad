// The arm's wiring in the Wiring panel: Wire the arm, the pins that matter, and leaving a pin alone with a reason.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { sharedView } from '../library/view';
import { wireTheArm } from '../library/armWiring';
import { chosen, placedArm } from '../test/armFixtures';
import { UnitsProvider } from '../units/UnitsContext';
import type { AssemblyDocument } from './documents';
import { ArmWiring } from './ArmWiring';
import { clearUnused } from './wiring';

const show = (assembly: AssemblyDocument) => {
  const apply = vi.fn(() => true);
  render(<UnitsProvider system="metric"><ArmWiring assembly={assembly} library={sharedView} apply={apply} /></UnitsProvider>);
  return { apply, panel: within(screen.getByRole('region', { name: /The arm.s wiring/ })) };
};

describe('the arm\u2019s wiring section', () => {
  it('is not there when the design has none of the arm\u2019s electronics', () => {
    const { container } = render(<UnitsProvider system="metric"><ArmWiring assembly={{ ...placedArm(), instances: [] }} library={sharedView} apply={() => true} /></UnitsProvider>);
    expect(container).toBeEmptyDOMElement();
  });

  it('stays out of the way of a design with only a motor placed, as the film\u2019s wiring episode has', () => {
    const lone = placedArm(Object.keys(chosen).filter(name => name !== 'Shoulder motor'));
    const { container } = render(<UnitsProvider system="metric"><ArmWiring assembly={lone} library={sharedView} apply={() => true} /></UnitsProvider>);
    expect(container).toBeEmptyDOMElement();
  });

  it('says in the note that releasing the stop closes the contact again and nothing here asks for a reset', () => {
    const { panel } = show(placedArm());
    const note = panel.getByText(/pressing it opens the motor supply/);
    expect(note).toHaveTextContent(/Releasing it closes the contact again and nothing here needs a reset, so motor power comes back/);
    expect(note.textContent).not.toMatch(/\bsafe|certif/i);
  });

  it('offers Wire the arm while pins are open, and applies the whole wiring as one change', () => {
    const assembly = placedArm();
    const { apply, panel } = show(assembly);
    expect(panel.getByRole('list', { name: 'Open pins' })).toBeInTheDocument();
    fireEvent.click(panel.getByRole('button', { name: 'Wire the arm' }));
    expect(apply).toHaveBeenCalledTimes(1);
    const [make, label] = apply.mock.calls[0] as unknown as [() => AssemblyDocument, string];
    expect(label).toBe('Wire the arm');
    expect(make().nets.length).toBeGreaterThan(20);
  });

  it('says every pin is accounted for once wired, with the reasons for the pins left alone', () => {
    const wired = wireTheArm(placedArm(), sharedView);
    const { panel } = show(wired);
    expect(panel.getByRole('button', { name: 'The arm is wired' })).toBeDisabled();
    expect(panel.getByRole('status')).toHaveTextContent('Every pin that matters is connected or marked unused.');
    expect(panel.queryByRole('list', { name: 'Open pins' })).toBeNull();
    fireEvent.click(panel.getByText(/left alone on purpose/));
    const reasons = panel.getByRole('list', { name: 'Unused pins' });
    expect(within(reasons).getAllByRole('listitem').length).toBe(wired.unusedPins!.length);
    expect(reasons).toHaveTextContent(/mains/i);
  });

  it('asks again about a pin, and a reason is needed to leave one alone', () => {
    const wired = wireTheArm(placedArm(), sharedView);
    const asked = clearUnused(wired, wired.unusedPins![0]!);
    const { apply, panel } = show(asked);
    const open = within(panel.getByRole('list', { name: 'Open pins' }));
    expect(open.getAllByRole('listitem')).toHaveLength(1);
    const button = open.getByRole('button', { name: 'Mark unused' });
    expect(button).toBeDisabled();
    fireEvent.change(open.getByRole('textbox'), { target: { value: 'Mains side is not in the harness' } });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    const [make, label] = apply.mock.calls[0] as unknown as [() => AssemblyDocument, string];
    expect(label).toBe('Mark pin unused');
    expect(make().unusedPins).toHaveLength(wired.unusedPins!.length);
  });
});
