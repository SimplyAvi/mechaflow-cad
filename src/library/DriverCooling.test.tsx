/* The cooling of a placed driver, and what the driver check says as it changes. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { connectorsOf, connectPins } from '../precision/wiring';
import { UnitsProvider } from '../units/UnitsContext';
import { DriverCoolingSection } from './DriverCooling';
import { insertItem, standardInstances } from './part';
import { sharedView } from './view';

function wired(): AssemblyDocument {
  let assembly = ['driver-pololu-drv8825', 'motor-nema17-17hs19-2004s1', 'supply-meanwell-lrs-150-24'].reduce((current, id) => insertItem(current, id), newAssembly('Arm'));
  const at = (name: RegExp, connector: RegExp | undefined, pin: string) => {
    const instance = assembly.instances.find(item => name.test(item.name))!;
    const found = connectorsOf(assembly).filter(item => item.instanceId === instance.id).find(item => !connector || connector.test(item.port.name))!;
    return { instanceId: found.instanceId, portId: found.portId, pin };
  };
  for (const [coil, lead] of [['A1', 'A+'], ['A2', 'A-'], ['B1', 'B+'], ['B2', 'B-']]) assembly = connectPins(assembly, [[at(/driver/i, /motor and supply/i, coil), at(/NEMA/, undefined, lead)]]);
  return connectPins(assembly, [[at(/driver/i, /motor and supply/i, 'VMOT'), at(/power supply/i, undefined, '+V')]]);
}
const show = (assembly: AssemblyDocument, onChange = vi.fn(), system: 'metric' | 'us' = 'metric') => {
  const placed = standardInstances(assembly, sharedView).find(entry => entry.item?.category === 'driver')!;
  return render(<UnitsProvider system={system}>
    <DriverCoolingSection assembly={assembly} placed={placed} locked={false} library={sharedView} onChange={onChange} />
  </UnitsProvider>);
};

describe('what cools a driver', () => {
  it('says Fail and that the driver needs cooling while nothing is stated, with the fix', () => {
    show(wired());
    const result = screen.getByRole('status', { name: /^Driver check for/ });
    expect(result).toHaveTextContent('Fail');
    expect(result).toHaveTextContent(/it needs cooling/);
    expect(result).toHaveTextContent(/Suggested fix Fit a heat sink or fan/);
    expect(screen.getByRole('combobox', { name: 'Cooling' })).toHaveValue('');
  });

  it('records a heat sink and announces the verdict it gives, and records nothing for the empty choice', () => {
    const onChange = vi.fn();
    show(wired(), onChange);
    fireEvent.change(screen.getByRole('combobox', { name: 'Cooling' }), { target: { value: 'extra' } });
    expect(onChange).toHaveBeenCalledWith('extra', expect.stringMatching(/: pass\.$/));
    fireEvent.change(screen.getByRole('combobox', { name: 'Cooling' }), { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null, expect.stringMatching(/: fail\.$/));
  });

  it('shows the cooling that was stated, and Pass once it is a heat sink', () => {
    const assembly = wired();
    const driver = assembly.instances.find(item => /driver/i.test(item.name))!;
    show({ ...assembly, instances: assembly.instances.map(item => item === driver ? { ...item, metadata: { ...item.metadata, driverCooling: 'extra' } } : item) });
    expect(screen.getByRole('combobox', { name: 'Cooling' })).toHaveValue('extra');
    expect(within(screen.getByRole('status', { name: /^Driver check for/ })).getByText('Pass')).toBeVisible();
  });

  it('reads Not checked, with what to wire, before the driver is wired', () => {
    show(insertItem(newAssembly('Arm'), 'driver-pololu-drv8825'));
    expect(screen.getByRole('status', { name: /^Driver check for/ })).toHaveTextContent('Not checked');
    expect(screen.getByRole('status', { name: /^Driver check for/ })).toHaveTextContent(/Wire the driver in Wiring/);
  });
});
