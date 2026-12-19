/* The Wiring panel with a library motor in the assembly: it is an endpoint, and says how
 * far its pinout can be trusted. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { insertItem } from '../library/part';
import { assemblyOf, plate } from '../test/wiringFixtures';
import type { AssemblyDocument } from './documents';
import { cableRuns } from './wiring';
import { checkHarness } from './routing';
import { sharedView } from '../library/view';
import { WiringPanel } from './WiringPanel';
import type { Documents } from './useDocuments';

const driver = () => plate('Driver', [60, 40, 10], [{ id: 'out', name: 'Motor output', pins: ['A+', 'A-', 'B+', 'B-'], face: 'end' }]);
const show = (assembly: AssemblyDocument) => {
  const documents = { apply: vi.fn(), announce: vi.fn(), savedDocuments: [] } as unknown as Documents;
  const checks = checkHarness(assembly, cableRuns(assembly), mm => `${mm} mm`);
  render(<WiringPanel documents={documents} assembly={assembly} worn={false} library={sharedView} checks={checks} units="mm" selected={null}
    onSelect={() => {}} against={{ entries: [], running: false, onCheck: () => {}, onShow: () => {} }} onUpdate={() => {}} onOpenPart={() => {}} onClose={() => {}}
    openings={{ result: undefined, pinning: false, pin: null, onPinning: () => {}, onClear: () => {}, onPinPart: () => {}, evaluate: async () => { throw Error('not used'); }, onPropose: async () => {} }} />);
  return within(screen.getByRole('complementary', { name: 'Wiring' }));
};

describe('library motors in the Wiring panel', () => {
  it('lists a stepper with its pins instead of “No connectors”, and offers it as an end of a wire', () => {
    const panel = show(insertItem(assemblyOf([driver(), [0, 0, 0]]), 'motor-nema17-17hs19-2004s1'));
    expect(panel.queryByText('No connectors')).toBeNull();
    expect(panel.getByText('Motor leads: A+, A-, B+, B-')).toBeTruthy();
    expect(panel.getByText('Library part')).toBeTruthy();
    expect(panel.queryByText(/standard parts list no connectors/i)).toBeNull();
    const to = panel.getByRole('combobox', { name: 'To' });
    expect(within(to).getAllByRole('option').map(option => option.textContent)).toContain(
      'NEMA 17 stepper motor, 0.59 N·m (17HS19-2004S1) · Motor leads');
  });

  it('says a stepper’s pinout is generic, and what it rests on when asked', () => {
    const panel = show(insertItem(assemblyOf([driver(), [0, 0, 0]]), 'motor-nema17-17hs19-2004s1'));
    expect(panel.getByText(/Generic pinout, check the maker’s datasheet/)).toBeTruthy();
    const why = panel.getByRole('button', { name: /What the Motor leads pinout of .* rests on/ });
    expect(why.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(why);
    expect(why.getAttribute('aria-expanded')).toBe('true');
    expect(panel.getByRole('note').textContent).toContain('Wire colors and the plug style are not recorded');
  });

  it('says a published pinout is from the maker, with each lead named', () => {
    const panel = show(insertItem(assemblyOf([driver(), [0, 0, 0]]), 'motor-pololu-37d-30-1'));
    expect(panel.getByText(/Pinout from the maker’s listing/)).toBeTruthy();
    fireEvent.click(panel.getByRole('button', { name: /pinout of .* rests on/ }));
    expect(panel.getByRole('note').textContent).toContain('M1: Red lead: motor power');
    expect(panel.getByRole('note').textContent).toContain('ENC VCC: Blue lead: encoder Vcc, 3.5 to 20 V');
  });
});
