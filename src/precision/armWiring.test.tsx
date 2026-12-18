// The arm's wiring in the Wiring panel: Wire the arm, the pins that matter, and leaving a pin alone with a reason.
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { insertItem } from '../library/part';
import { sharedView } from '../library/view';
import { wireTheArm } from '../library/armWiring';
import { chosen, placedArm } from '../test/armFixtures';
import { UnitsProvider } from '../units/UnitsContext';
import { newAssembly, type AssemblyDocument } from './documents';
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

describe('wiring by role, for a design made from no template', () => {
  const bare = () => ['supply-meanwell-lrs-150-24', 'fuse-eaton-atc-10'].reduce((assembly, itemId) => insertItem(assembly, itemId), newAssembly('Turntable'));
  function Panel({ start }: { start: AssemblyDocument }) {
    const [assembly, setAssembly] = useState(start);
    return <UnitsProvider system="metric"><ArmWiring assembly={assembly} library={sharedView} apply={next => { setAssembly(next()); return true; }} /></UnitsProvider>;
  }

  it('asks what each part does, and wires them once they have said', async () => {
    const user = userEvent.setup();
    const start = bare();
    const [supply, fuse] = start.instances.map(item => item.name) as [string, string];
    render(<Panel start={start} />);
    const panel = within(screen.getByRole('region', { name: 'Wiring by role' }));
    // Nothing has a role, so the list is open and there is nothing to wire yet.
    const list = within(panel.getByRole('list', { name: 'Wiring roles' }));
    expect(panel.queryByRole('button', { name: /wire/i })).toBeNull();

    const first = list.getByRole('combobox', { name: `Wiring role of ${supply}` });
    expect(within(first).getAllByRole('option')[1]).toHaveTextContent('Power supply');
    await user.selectOptions(first, 'supply');
    const second = list.getByRole('combobox', { name: `Wiring role of ${fuse}` });
    expect(within(second).getByRole('option', { name: `Power supply (now ${supply})` })).toBeInTheDocument();
    await user.selectOptions(second, 'fuse');
    expect(panel.getByText('2 of 2 with a role')).toBeInTheDocument();

    await user.click(panel.getByRole('button', { name: 'Wire these parts' }));
    expect(panel.getByRole('table', { name: 'Wires these parts call for', hidden: true })).toHaveTextContent('24 V supply');
    expect(panel.getByText(/No placed part has these roles:/)).toHaveTextContent('Motor 1');
  });

  it('keeps the list folded for parts the user made, which they may well wire by hand', async () => {
    const start = bare();
    render(<Panel start={{ ...start, parts: start.parts.map(part => ({ ...part, source: { kind: 'custom' as const } })) }} />);
    const panel = within(screen.getByRole('region', { name: 'Wiring by role' }));
    expect(panel.getByText('0 of 2 with a role')).toBeInTheDocument();
    expect(panel.queryByRole('list', { name: 'Wiring roles' })).not.toBeVisible();

    await userEvent.setup().click(panel.getByText('Which part does what'));
    expect(panel.getByRole('list', { name: 'Wiring roles' })).toBeVisible();
  });

  it('keeps the list folded for an arm, whose parts came with their roles', () => {
    const { panel } = show(placedArm());
    expect(panel.queryByRole('list', { name: 'Wiring roles' })).not.toBeVisible();
    expect(panel.getByText('13 of 13 with a role')).toBeInTheDocument();
  });
});
