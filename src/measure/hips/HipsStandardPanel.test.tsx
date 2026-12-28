/* The hip assist standard's panel, without a workspace or a body: each step's checks as a person reads them, in the
 * project's units. The whole path in the app is the gate's hips-standard journey. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { US_CUSTOMARY } from '../../units/units';
import { WEARERS } from './design';
import { HipsStandardPanel } from './HipsStandardPanel';
import { hipsStandard } from './standard';

afterEach(cleanup);

const middling = WEARERS.find(wearer => wearer.id === 'middling')!;
const panel = () => screen.getByRole('complementary', { name: 'Hip assist standard' });
const step = (number: number) => screen.getByRole('button', { name: new RegExp(`^Step ${number}:`) });
const checkOf = (list: string, label: string) => within(within(panel()).getByRole('list', { name: list })).getAllByRole('listitem')
  .find(item => item.querySelector('strong')!.textContent === label)!;

describe('the hip assist standard panel', () => {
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
    const pressure = checkOf('Checks of the fitting, out of the way', 'Hip belt: pressure');
    expect(pressure.querySelector('details')).toHaveTextContent('Discomfort starts from about 2.32 psi on the limbs');
  });
});
