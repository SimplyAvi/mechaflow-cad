/* The form that says what a gripper's servo has to hold, and what it answers. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { statedNeeds } from '../checks/needs';
import { newAssembly, newPart, type AssemblyDocument, type PartDocument } from '../precision/documents';
import { addMate } from '../precision/mates';
import { setMateCoupling } from '../precision/motion';
import { insertComponent } from '../precision/placeSources';
import { UnitsProvider } from '../units/UnitsContext';
import { GripSection } from './GripCheck';
import { GRIP_CHECK, gripCheckOf, type GripCheck } from './gripForce';
import { insertItem, standardInstances } from './part';
import { sharedView } from './view';

const block = (name: string, size: [number, number, number]): PartDocument => {
  const part = newPart(name), id = `${part.id}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size }, metadata: {} }];
  part.body = { id: `${part.id}-body`, featureId: id, color: '#356caa' };
  return part;
};

function design(servo = 'servo-sg92r', radiusMm = 4): AssemblyDocument {
  let assembly = newAssembly('Gripper');
  const add = (name: string, size: [number, number, number]) => {
    const next = insertComponent(assembly, block(name, size));
    assembly = next.assembly;
    return next.instanceId;
  };
  const body = add('Gripper body', [60, 40, 30]), pinion = add('Drive pinion', [16, 16, 6]), left = add('Left jaw', [50, 8, 10]), right = add('Right jaw', [50, 8, 10]);
  const mate = (base: string, a: string, moving: string, b: string, kind: 'revolute' | 'slider' | 'fastened', axis: 'Y' | 'Z', limits: NonNullable<AssemblyDocument['mates'][number]['limits']> | null) => {
    const next = addMate(assembly, { kind, axis, limits, motion: 'driven', base: { instanceId: base, anchorId: a }, moving: { instanceId: moving, anchorId: b } });
    assembly = next.assembly;
    return next.mateId;
  };
  const turn = mate(body, '+Z', pinion, '-Z', 'revolute', 'Z', { translationMm: null, rotationRad: [0, Math.PI / 2] });
  const slideLeft = mate(body, '+Y', left, '-Y', 'slider', 'Y', { translationMm: [0, 20], rotationRad: null });
  const slideRight = mate(body, '-Y', right, '+Y', 'slider', 'Y', { translationMm: [-20, 0], rotationRad: null });
  assembly = setMateCoupling(assembly, slideLeft, { mateId: turn, pinionRadiusMm: radiusMm });
  assembly = setMateCoupling(assembly, slideRight, { mateId: turn, pinionRadiusMm: radiusMm, opposite: true });
  assembly = insertItem(assembly, servo);
  const placedServo = assembly.instances.at(-1)!;
  assembly = addMate(assembly, { kind: 'fastened', axis: 'Z', limits: null, motion: 'static', base: { instanceId: body, anchorId: '+X' }, moving: { instanceId: placedServo.id, anchorId: '-X' } }).assembly;
  return { ...assembly, brief: { statement: 'A gripper', templateId: null, requirements: [
    { id: 'payload', label: 'Payload', value: 1, unit: 'kg', provenance: 'user-stated' as const },
  ] } };
}
const servoOf = (assembly: AssemblyDocument, id: string) => {
  const entry = standardInstances(assembly, sharedView).find(item => item.item?.itemId === id)!;
  return { ...entry, item: entry.item! };
};
function show(assembly: AssemblyDocument, onSave = vi.fn(), system: 'metric' | 'us' = 'metric', servo = 'servo-sg92r') {
  const context = { needs: statedNeeds(assembly, null), rebuilt: () => null, library: sharedView, safetyFactor: 2 };
  return render(<UnitsProvider system={system}>
    <GripSection assembly={assembly} placed={servoOf(assembly, servo)} locked={false} context={context} onSave={onSave} />
  </UnitsProvider>);
}
const form = () => screen.getByRole('form', { name: /^What .* has to hold$/ });
const type = (name: string, value: string) => fireEvent.change(within(form()).getByRole(name.startsWith('Pad') ? 'combobox' : 'textbox', { name }), { target: { value } });

describe('saying what the grip rests on', () => {
  it('asks for a pad friction and refuses one that is not a number, naming the field', () => {
    const onSave = vi.fn();
    show(design(), onSave);
    fireEvent.click(screen.getByRole('button', { name: 'Check the grip' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/pad friction is a number above 0, such as 0\.3 for plain plastic or 0\.6 for a rubber pad/);
    expect(within(form()).getByRole('combobox', { name: 'Pad friction (μ)' })).toHaveFocus();
    expect(within(form()).getByRole('combobox', { name: 'Pad friction (μ)' })).toHaveAttribute('aria-invalid', 'true');
    type('Pad friction (μ)', '0.3');
    type('Pinion efficiency (%)', '150');
    fireEvent.click(screen.getByRole('button', { name: 'Check the grip' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/efficiency is a percentage above 0/);
    type('Pinion efficiency (%)', '70');
    type('Share of a stall torque to count (%)', '0');
    fireEvent.click(screen.getByRole('button', { name: 'Check the grip' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/share of the stall torque is a percentage/);
    type('Share of a stall torque to count (%)', '50');
    type('Width of the part (mm)', 'wide');
    fireEvent.click(screen.getByRole('button', { name: 'Check the grip' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/width of the part is a length above zero/);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('starts from half of a stall torque and 70% efficiency, says the servo\u2019s torque is a stall rating, and leaves the friction to the user', () => {
    show(design());
    expect(within(form()).getByRole('textbox', { name: 'Pinion efficiency (%)' })).toHaveValue('70');
    expect(within(form()).getByRole('textbox', { name: 'Share of a stall torque to count (%)' })).toHaveValue('50');
    expect(within(form()).getByRole('combobox', { name: 'Pad friction (μ)' })).toHaveValue('');
    expect(form()).toHaveTextContent(/torque is a stall rating, which a servo cannot hold, so only this share of it counts/);
    expect(screen.getByText(/Friction of 0\.2 to 0\.4 is typical/)).toBeInTheDocument();
  });

  it('records the friction and what was worked out, and reads Fail for the SG92R at 0.3', () => {
    const onSave = vi.fn();
    show(design(), onSave);
    type('Pad friction (μ)', '0.3');
    type('Width of the part (mm)', '50');
    fireEvent.click(screen.getByRole('button', { name: 'Check the grip' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const [grip, announcement] = onSave.mock.calls[0] as [GripCheck, string];
    expect(grip).toMatchObject({ friction: 0.3, efficiency: 0.7, stallShare: 0.5, partWidthMm: 50 });
    expect(grip.checked).toMatchObject({ requiredN: expect.any(Number), fingerprint: expect.any(String), travel: expect.any(String) });
    expect(announcement).toMatch(/^SG92R micro servo.*: grip fail\./);
  });

  it('says what it worked out once saved: the force needed and given, how it was worked out and the servos that carry it', () => {
    const assembly = design();
    const servo = servoOf(assembly, 'servo-sg92r');
    const record: GripCheck = { friction: 0.3, efficiency: 0.7, stallShare: 0.5, partWidthMm: 50, checked: null };
    const saved: AssemblyDocument = { ...assembly, instances: assembly.instances.map(entry => entry.id === servo.instance.id ? { ...entry, metadata: { ...entry.metadata, [GRIP_CHECK]: record } } : entry) };
    expect(gripCheckOf(saved.instances.find(entry => entry.id === servo.instance.id)!)).not.toBeNull();
    show(saved);
    const force = screen.getByRole('status', { name: /^Grip force for SG92R/ });
    expect(force).toHaveTextContent('Not checked');
    expect(force).toHaveTextContent(/Each jaw has to press with 32\.7 N/);
    expect(force).toHaveTextContent(/that is 10\.7 N on each jaw: short by 67%/);
    expect(within(force).getByText('How it was worked out')).toBeInTheDocument();
    expect(force).toHaveTextContent(/parker\.com/);
    expect(screen.getByRole('status', { name: /^Jaw travel for SG92R/ })).toBeInTheDocument();
    const servos = screen.getByRole('list', { name: 'Library servos that carry the grip' });
    expect(servos).toHaveTextContent('MG996R');
  });

  it('shows the same in US customary, with no metric figure left', () => {
    const assembly = design();
    const servo = servoOf(assembly, 'servo-sg92r');
    const saved: AssemblyDocument = { ...assembly, instances: assembly.instances.map(entry => entry.id === servo.instance.id ? { ...entry, metadata: { ...entry.metadata, [GRIP_CHECK]: { friction: 0.3, efficiency: 0.7, stallShare: 0.5, partWidthMm: 50, checked: null } } } : entry) };
    show(saved, vi.fn(), 'us');
    const force = screen.getByRole('status', { name: /^Grip force for SG92R/ });
    expect(force).toHaveTextContent('lbf');
    const worked = [...force.querySelectorAll('.parts-drive-line')].map(line => line.textContent).join(' ');
    expect(worked).toContain('lb');
    expect(worked).not.toMatch(/\d N\b|N·m|\d mm\b/);
    expect(within(form()).getByRole('textbox', { name: 'Width of the part (in)' })).toHaveValue('1.9685');
  });
});
