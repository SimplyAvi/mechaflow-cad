/* The hip assist standard's panel, without a workspace or a body: each step's checks as a person reads them, in the
 * project's units. The whole path in the app is the gate's hips-standard journey. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { METRIC, US_CUSTOMARY, type Units } from '../../units/units';
import { WEARERS } from './design';
import { HipsStandardPanel } from './HipsStandardPanel';
import { hipsStandard } from './standard';

afterEach(cleanup);

const middling = WEARERS.find(wearer => wearer.id === 'middling')!;
const panel = () => screen.getByRole('complementary', { name: 'Hip assist standard' });
const step = (number: number) => screen.getByRole('button', { name: new RegExp(`^Step ${number}:`) });
const checkOf = (list: string, label: string) => within(within(panel()).getByRole('list', { name: list })).getAllByRole('listitem')
  .find(item => item.querySelector('strong')!.textContent === label)!;

const wearerOptions = (units: Units) => {
  render(<HipsStandardPanel units={units} locked={false} title="Left hip, thigh and knee" wearer={null} standard={null}
    working={false} problem="" cleared={null} playing={null} onWearer={() => {}} onClinician={() => {}} onShow={() => {}} onClose={() => {}} />);
  return within(screen.getByRole('combobox', { name: 'Simulated wearer' })).getAllByRole('option').map(option => option.textContent);
};

describe('the hip assist standard panel', () => {
  // Asked: in a US customary project the hip wearer list shows its figures in US units. Typed from the wearers' sizes:
  // 1550 mm and 55 kg are 5.09 ft and 121 lb, 1700 mm and 72 kg are 5.58 ft and 159 lb, 1880 mm and 100 kg are 6.17 ft
  // and 220 lb.
  it('lists each simulated wearer’s height and mass in the project’s US customary units', () => {
    expect(wearerOptions(US_CUSTOMARY)).toEqual(['Choose a simulated wearer', 'Small: 5.09 ft, 121 lb', 'Middling: 5.58 ft, 159 lb', 'Large: 6.17 ft, 220 lb']);
  });

  it('lists them in centimetres and kilograms in a metric project', () => {
    expect(wearerOptions(METRIC)).toEqual(['Choose a simulated wearer', 'Small: 155 cm, 55 kg', 'Middling: 170 cm, 72 kg', 'Large: 188 cm, 100 kg']);
  });

  // Asked: in a US customary project every check sentence shows its figures in inches and pounds-force. The figures are
  // typed from their sources: the middling wearer's 1700 mm is 5.58 ft; the sizes' 1450 to 1950 mm are 4.76 to 6.4 ft;
  // the 4.2 kPa a band is worn at all day is 0.609 psi, and the 16 kPa discomfort starts from is 2.32 psi.
  it('shows each check and where its limit comes from in the project’s US customary units', () => {
    render(<HipsStandardPanel units={US_CUSTOMARY} locked={false} title="Left hip, thigh and knee" wearer="middling" standard={hipsStandard(middling)}
      working={false} problem="" cleared={null} playing={null} onWearer={() => {}} onClinician={() => {}} onShow={() => {}} onClose={() => {}} />);
    const size = checkOf('Checks of body and strength', 'A suit size fits');
    expect(size).toHaveTextContent('Size M fits 5.58 ft.');
    expect(size.querySelector('details')).toHaveTextContent('The sizes are by height: S 4.76 to 5.41 ft, M 5.25 to 5.91 ft, L 5.74 to 6.4 ft.');
    fireEvent.click(step(2));
    const seated = checkOf('Checks of the fitting, out of the way', 'Hip belt: sitting hooked on');
    expect(seated).toHaveTextContent(/^PassHip belt: sitting hooked on[\d.]+ psi at [\d.]+ lbf, sitting upright with the cords hooked on; within the 0\.609 psi worn all day\./);
    // Leaning to a table the middling wearer's thigh cuffs press 7.96 kPa, 1.15 psi.
    expect(screen.getAllByRole('definition').map(item => item.textContent).join('\n')).toMatch(/leaning to a table they press up to 1\.\d\d psi/);
    const pressure = checkOf('Checks of the fitting, out of the way', 'Hip belt: pressure');
    expect(pressure.querySelector('details')).toHaveTextContent('Discomfort starts from about 2.32 psi on the limbs');
  });
});
