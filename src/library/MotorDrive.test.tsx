/* The form that says which joint a motor drives, and what it answers. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import materials from '../../schema/materials.json';
import { statedNeeds } from '../checks/needs';
import { newAssembly, newPart, type AssemblyDocument, type PartDocument } from '../precision/documents';
import { addMate } from '../precision/mates';
import { insertComponent } from '../precision/placeSources';
import { UnitsProvider } from '../units/UnitsContext';
import { itemById } from './catalog';
import { MotorDriveSection } from './MotorDrive';
import { MOTOR_DRIVE, motorDriveOf, type MotorDrive } from './driveRecord';
import { insertItem, standardInstances } from './part';
import { sharedView } from './view';

const PLA = materials.find(item => /pla/i.test(item.name)) ?? materials[0];
const bar = (name: string): PartDocument => {
  const part = newPart(name), id = `${part.id}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [100, 20, 10] }, metadata: {} }];
  part.body = { id: `${part.id}-body`, featureId: id, color: '#356caa' };
  part.material = { materialId: PLA.materialId, name: PLA.name };
  return part;
};
function design(joined = true): AssemblyDocument {
  let assembly = newAssembly('Arm');
  const base = insertComponent(assembly, bar('Base'));
  const link = insertComponent(base.assembly, bar('Link'));
  assembly = link.assembly;
  if (joined) {
    assembly = addMate(assembly, {
      kind: 'revolute', axis: 'Y', limits: null, motion: 'driven',
      base: { instanceId: base.instanceId, anchorId: '+X' }, moving: { instanceId: link.instanceId, anchorId: '-X' },
    }).assembly;
  }
  assembly = insertItem(assembly, 'motor-nema17-17hs19-2004s1');
  return { ...assembly, brief: { statement: 'A gripper', templateId: 'hand-robot', requirements: [
    { id: 'payload', label: 'Payload', value: 1, unit: 'kg', provenance: 'user-stated' },
    { id: 'reach', label: 'Reach', value: 0.5, unit: 'm', provenance: 'user-stated' },
  ] } };
}
const placedMotor = (assembly: AssemblyDocument) => {
  const motor = standardInstances(assembly, sharedView).find(entry => entry.item?.itemId === 'motor-nema17-17hs19-2004s1')!;
  return { ...motor, item: motor.item! };
};
function show(assembly: AssemblyDocument, onSave = vi.fn(), system: 'metric' | 'us' = 'metric') {
  const context = { needs: statedNeeds(assembly, null), rebuilt: () => null, library: sharedView, safetyFactor: 2 };
  return render(<UnitsProvider system={system}>
    <MotorDriveSection assembly={assembly} placed={placedMotor(assembly)} locked={false} context={context} onSave={onSave} />
  </UnitsProvider>);
}
const form = () => screen.getByRole('form', { name: /^What .* drives$/ });

describe('saying which joint a motor drives', () => {
  it('offers the turning joints, and asks for one before it checks', () => {
    const onSave = vi.fn();
    show(design(), onSave);
    const joint = within(form()).getByRole('combobox', { name: 'Joint it drives' });
    expect(within(joint).getAllByRole('option').map(option => option.textContent)).toEqual(['Not chosen', expect.stringMatching(/^Revolute 1: Base to Link$/)]);
    fireEvent.click(screen.getByRole('button', { name: 'Check motor torque' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose the joint the motor drives.');
    expect(joint).toHaveFocus();
    expect(joint).toHaveAttribute('aria-invalid', 'true');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('refuses a ratio or an efficiency that is not one, naming the field', () => {
    const onSave = vi.fn();
    const assembly = design();
    show(assembly, onSave);
    fireEvent.change(screen.getByRole('combobox', { name: 'Joint it drives' }), { target: { value: assembly.mates[0].id } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Gear ratio (:1)' }), { target: { value: '0.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check motor torque' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/gear ratio is a number from 1/);
    expect(screen.getByRole('combobox', { name: 'Gear ratio (:1)' })).toHaveFocus();
    fireEvent.change(screen.getByRole('combobox', { name: 'Gear ratio (:1)' }), { target: { value: '30:1' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Gearbox efficiency (%)' }), { target: { value: '150' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check motor torque' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/efficiency is a percentage/);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('records the joint, the ratio read as 30:1, the efficiency read as 90%, and what was worked out', () => {
    const onSave = vi.fn();
    const assembly = design();
    show(assembly, onSave);
    fireEvent.change(screen.getByRole('combobox', { name: 'Joint it drives' }), { target: { value: assembly.mates[0].id } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Gear ratio (:1)' }), { target: { value: '30:1' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Gearbox efficiency (%)' }), { target: { value: '90%' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check motor torque' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const [drive, announcement] = onSave.mock.calls[0] as [MotorDrive, string];
    expect(drive).toMatchObject({ mateId: assembly.mates[0].id, gearRatio: 30, efficiency: 0.9 });
    expect(drive.checked).toMatchObject({ requiredNm: expect.any(Number) });
    expect(announcement).toMatch(/^NEMA 17 stepper motor.*: (pass|fail|not checked)\./);
  });

  it('says what it worked out once the joint is saved, in the project\'s units, with the motors that would do', () => {
    const assembly = design();
    const motor = assembly.instances.find(entry => entry.name.startsWith('NEMA 17'))!;
    const saved: AssemblyDocument = { ...assembly, instances: assembly.instances.map(entry => entry === motor
      ? { ...entry, metadata: { ...entry.metadata, [MOTOR_DRIVE]: { mateId: assembly.mates[0].id, gearRatio: 1, efficiency: 0.9, checked: null } } } : entry) };
    expect(motorDriveOf(saved.instances.find(entry => entry.id === motor.id)!)).not.toBeNull();
    show(saved);
    const result = screen.getByRole('status', { name: /^Motor torque check for NEMA 17/ });
    expect(result).toHaveTextContent('Not checked');
    expect(result).toHaveTextContent(/Revolute 1 needs [\d.]+ N·m at its worst pose/);
    const motors = within(result).getByRole('list', { name: /^Library motors with the smallest gear ratio/ });
    expect(within(motors).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(motors).toHaveTextContent(/\d+:1 · [\d.]+ N·m · /);
  });

  it('weighs each candidate, with its gearbox inside a joint module and without the reduction a bare motor needs', () => {
    const assembly = design();
    const motor = assembly.instances.find(entry => entry.name.startsWith('NEMA 17'))!;
    const saved: AssemblyDocument = { ...assembly, instances: assembly.instances.map(entry => entry === motor
      ? { ...entry, metadata: { ...entry.metadata, [MOTOR_DRIVE]: { mateId: assembly.mates[0].id, gearRatio: 1, efficiency: 0.9, checked: null } } } : entry) };
    show(saved);
    const motors = screen.getByRole('list', { name: /^Library motors with the smallest gear ratio/ });
    const rows = within(motors).getAllByRole('listitem').map(row => row.textContent ?? '');
    expect(rows.find(row => row.startsWith('CubeMars AK80-64'))).toMatch(/ · 850 g with its 64:1 gearbox and driver$/);
    expect(rows.find(row => row.startsWith('NEMA 23 stepper'))).toMatch(/ · 700 g, without the \d+:1 reduction$/);
    // The AK80-64 is rated at two supplies: with no pack in the design, the lower is judged and the higher only named.
    expect(rows.find(row => row.startsWith('CubeMars AK80-64'))).toMatch(/ rpm at 24 V \([\d.]+ rpm at 48 V\) · /);
  });

  it('judges a candidate\'s speed at the battery pack placed in the design', () => {
    const assembly = insertItem(design(), 'pack~cell-molicel-inr21700-p45b~8s1p');
    const motor = assembly.instances.find(entry => entry.name.startsWith('NEMA 17'))!;
    const saved: AssemblyDocument = { ...assembly, instances: assembly.instances.map(entry => entry === motor
      ? { ...entry, metadata: { ...entry.metadata, [MOTOR_DRIVE]: { mateId: assembly.mates[0].id, gearRatio: 1, efficiency: 0.9, checked: null } } } : entry) };
    show(saved);
    const motors = screen.getByRole('list', { name: /^Library motors with the smallest gear ratio/ });
    const rows = within(motors).getAllByRole('listitem').map(row => row.textContent ?? '');
    expect(rows.find(row => row.startsWith('CubeMars AK80-64'))).toMatch(/ rpm at 28\.8 V \([\d.]+ rpm at 48 V\) · /);
  });

  it('shows the same in US customary', () => {
    const assembly = design();
    const motor = assembly.instances.find(entry => entry.name.startsWith('NEMA 17'))!;
    const saved: AssemblyDocument = { ...assembly, instances: assembly.instances.map(entry => entry === motor
      ? { ...entry, metadata: { ...entry.metadata, [MOTOR_DRIVE]: { mateId: assembly.mates[0].id, gearRatio: 1, efficiency: 0.9, checked: null } } } : entry) };
    show(saved, vi.fn(), 'us');
    const result = screen.getByRole('status', { name: /^Motor torque check/ });
    expect(result).toHaveTextContent('lbf·in');
    // What was worked out is in the project's units; a library motor's own name is its published designation.
    const worked = [...result.querySelectorAll('.parts-drive-line')].map(line => line.textContent).join(' ');
    expect(worked).toContain('lb payload');
    expect(worked).not.toContain('N·m');
    expect(within(result).getAllByRole('listitem').every(item => !/ N·m · /.test(item.textContent ?? ''))).toBe(true);
  });

  it('says so when there is no turning joint to choose', () => {
    show(design(false));
    expect(screen.queryByRole('form', { name: /^What .* drives$/ })).not.toBeInTheDocument();
    expect(screen.getByText(/no turning joint yet/)).toBeInTheDocument();
    expect(itemById('motor-nema17-17hs19-2004s1')).toBeDefined();
  });
});
