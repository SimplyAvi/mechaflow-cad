/* The Wiring panel's current field: each wire says what it carries, and what it says reaches the document. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { assemblyOf, plate } from '../test/wiringFixtures';
import { UnitsProvider } from '../units/UnitsContext';
import type { UnitSystem } from '../units/units';
import type { AssemblyDocument, NetPin } from './documents';
import { checkHarness } from './routing';
import type { Documents } from './useDocuments';
import { sharedView } from '../library/view';
import { WiringPanel } from './WiringPanel';
import { cableRuns, connectPins } from './wiring';
import type { CheckEntry } from '../checks/types';

const board = (name: string) => plate(name, [60, 40, 10], [{ id: 'out', pins: ['V+', 'GND'], face: 'end' }]);
const rig = (): AssemblyDocument => connectPins(assemblyOf([board('A'), [0, 0, 0]], [board('B'), [200, 0, 0]]),
  ['V+', 'GND'].map(pin => [{ instanceId: 'A', portId: 'out', pin }, { instanceId: 'B', portId: 'out', pin }] as [NetPin, NetPin]));

const show = (assembly: AssemblyDocument, entries: CheckEntry[] = [], system: UnitSystem = 'metric') => {
  const apply = vi.fn();
  const documents = { apply, announce: vi.fn(), savedDocuments: [] } as unknown as Documents;
  const checks = checkHarness(assembly, cableRuns(assembly), mm => `${mm} mm`);
  render(<UnitsProvider system={system}><WiringPanel documents={documents} assembly={assembly} worn={false} library={sharedView} checks={checks} units="mm" selected={null}
    onSelect={() => {}} against={{ entries, running: false, onCheck: () => {}, onShow: () => {} }}
    openings={{ result: undefined, pinning: false, pin: null, onPinning: () => {}, onClear: () => {}, onPinPart: () => {}, evaluate: async () => { throw Error('not used'); }, onPropose: async () => {} }} onUpdate={() => {}} onOpenPart={() => {}} onClose={() => {}} /></UnitsProvider>);
  return { panel: within(screen.getByRole('complementary', { name: 'Wiring' })), apply };
};

describe('the current of a wire in the Wiring panel', () => {
  it('starts empty, and says so', () => {
    const { panel } = show(rig());
    const field = panel.getByRole('textbox', { name: 'Current of V+' }) as HTMLInputElement;
    expect(field.value).toBe('');
    expect(field.placeholder).toBe('Not set');
    expect(panel.getAllByText('Current (A)', { selector: 'label' })).toHaveLength(2);
  });

  it('sends what is typed when the field is left or Enter is pressed, in amperes whatever was typed', () => {
    const assembly = rig();
    const { panel, apply } = show(assembly);
    const field = panel.getByRole('textbox', { name: 'Current of V+' });
    fireEvent.change(field, { target: { value: '250 mA' } });
    expect(apply).not.toHaveBeenCalled();
    fireEvent.blur(field);
    expect(apply).toHaveBeenCalledTimes(1);
    const [next, label, message] = apply.mock.calls[0];
    expect(label).toBe('Enter wire current');
    expect(message).toBe('V+ carries 0.25 A.');
    expect(next.nets[0].currentA).toBeCloseTo(0.25, 12);
    fireEvent.change(panel.getByRole('textbox', { name: 'Current of GND' }), { target: { value: '3' } });
    fireEvent.keyDown(panel.getByRole('textbox', { name: 'Current of GND' }), { key: 'Enter' });
    expect(apply.mock.calls[1][0].nets[1].currentA).toBe(3);
  });

  it('shows what the document holds, and clears it when emptied', () => {
    const assembly = rig();
    assembly.nets[0].currentA = 2.5;
    const { panel, apply } = show(assembly);
    const field = panel.getByRole('textbox', { name: 'Current of V+' }) as HTMLInputElement;
    expect(field.value).toBe('2.5');
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    expect(apply.mock.calls[0][0].nets[0]).not.toHaveProperty('currentA');
    expect(apply.mock.calls[0][2]).toBe('V+ has no current entered.');
  });

  it('does not take what is not a current', () => {
    const { panel, apply } = show(rig());
    const field = panel.getByRole('textbox', { name: 'Current of V+' });
    fireEvent.change(field, { target: { value: 'lots' } });
    fireEvent.blur(field);
    // Nothing is saved, and the panel says why.
    expect(apply).not.toHaveBeenCalled();
    expect(panel.getByRole('alert').textContent).toMatch(/lots/i);
  });

  it('offers the insulation ratings the table lists, in the temperature the project uses', () => {
    const { panel, apply } = show(rig(), [], 'us');
    const select = panel.getByRole('combobox', { name: 'Insulation rating of V+' }) as HTMLSelectElement;
    expect(within(select).getAllByRole('option').map(option => option.textContent)).toEqual(['221 °F', '392 °F', '482 °F']);
    expect(select.value).toBe('105');
    fireEvent.change(select, { target: { value: '200' } });
    expect(apply.mock.calls[0][0].nets[0].insulationC).toBe(200);
    expect(apply.mock.calls[0][2]).toBe("V+'s insulation is rated 392 °F.");
  });

  it('shows the heat row of a run with its working folded under it', () => {
    const entry: CheckEntry = {
      id: 'wire-heat:k', title: 'A to B cable heat', state: 'fail', why: 'V+ is estimated at 78.5 °C.', fix: 'Give the cable a sleeve.', needs: [], components: [], source: 'x',
      show: { kind: 'wire', runKey: cableRuns(rig())[0].key, crossingId: null }, working: { source: 'Estimate from a table.', steps: ['V+ carries 10 A.'] },
    };
    const { panel } = show(rig(), [entry]);
    fireEvent.click(panel.getByRole('button', { name: /^A/ }));
    expect(panel.getByText('V+ is estimated at 78.5 °C.')).toBeTruthy();
    expect(panel.getByText('How it was worked out')).toBeTruthy();
    expect(panel.getByText('V+ carries 10 A.')).toBeTruthy();
  });
});
