// The voltage and pin rules in the Wiring panel: Check the rules, what it found, and when it asks to be checked again.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { wireTheArm } from '../library/armWiring';
import { recordPinRulesCheck } from '../library/pinRules';
import { sharedView } from '../library/view';
import { placedArm } from '../test/armFixtures';
import { UnitsProvider } from '../units/UnitsContext';
import { editDocument } from './documentFile';
import { resolvePart, type AssemblyDocument } from './documents';
import { PinRules } from './PinRules';

const show = (assembly: AssemblyDocument) => {
  const apply = vi.fn(() => true);
  const { container } = render(<UnitsProvider system="metric"><PinRules assembly={assembly} library={sharedView} apply={apply} /></UnitsProvider>);
  return { apply, container, panel: within(screen.queryByRole('region', { name: /Voltage and pin rules/ }) ?? document.body) };
};
const wired = () => wireTheArm(placedArm(), sharedView);
const servoOn24 = (assembly: AssemblyDocument): AssemblyDocument => editDocument(assembly, draft => {
  const servo = draft.instances.find(item => item.name === 'Gripper actuator')!;
  const port = resolvePart(assembly, servo.reference).ports.find(item => item.pins.includes('V+'))!;
  draft.nets = draft.nets.filter(item => item.name !== 'Servo 6 V');
  draft.nets.find(item => item.name === '24 V switched')!.pins.push({ instanceId: servo.id, portId: port.id, pin: 'V+' });
});

describe('the voltage and pin rules section', () => {
  it('is not there when the design has no library electronics', () => {
    const { container } = show({ ...placedArm(), instances: [] });
    expect(container).toBeEmptyDOMElement();
  });

  it('is not there until some wiring is made', () => {
    const { container } = show(placedArm());
    expect(container).toBeEmptyDOMElement();
  });

  it('offers Check the rules, which records the check as one change', () => {
    const { apply, panel } = show(wired());
    expect(panel.getByText('Not checked')).toBeInTheDocument();
    fireEvent.click(panel.getByRole('button', { name: 'Check the rules' }));
    expect(apply).toHaveBeenCalledTimes(1);
    const [make, label] = apply.mock.calls[0] as unknown as [() => AssemblyDocument, string];
    expect(label).toBe('Check the voltage and pin rules');
    expect(make().metadata.pinRulesCheck).toBeTruthy();
  });

  it('says Pass for the arm once checked, and has nothing left to check until the wiring changes', () => {
    const { panel } = show(recordPinRulesCheck(wired(), sharedView));
    expect(panel.getByText('Pass')).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'The rules are checked' })).toBeDisabled();
    expect(panel.getByRole('status')).toHaveTextContent(/inside the range the part takes/);
    expect(panel.queryByRole('list', { name: 'Voltage and pin findings' })).toBeNull();
    fireEvent.click(panel.getByText('How it was worked out'));
    expect(panel.getByText(/does not simulate voltage drop/)).toBeInTheDocument();
  });

  it('lists the MG996R on a 24 V net as a Fail with the net, the pin, the range and what to do', () => {
    const { panel } = show(recordPinRulesCheck(servoOn24(wired()), sharedView));
    expect(panel.getByText('Fail')).toBeInTheDocument();
    const found = within(panel.getByRole('list', { name: 'Voltage and pin findings' }));
    expect(found.getAllByRole('listitem')[0]).toHaveTextContent(/Gripper actuator V\+.*24 V switched.*4\.8 V to 7\.2 V/);
    expect(found.getAllByRole('listitem')[0]).toHaveTextContent(/DC-DC converter/);
  });

  it('is Out of date once a net changes after the check, hides the old findings and asks to check again', () => {
    const { panel } = show(servoOn24(recordPinRulesCheck(wired(), sharedView)));
    expect(panel.getByText('Out of date')).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'Check the rules again' })).toBeEnabled();
    expect(panel.queryByRole('list', { name: 'Voltage and pin findings' })).toBeNull();
  });
});
