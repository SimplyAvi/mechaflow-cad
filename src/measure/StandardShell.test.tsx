/* What a standard's step shows of what it decided and why. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { METRIC, US_CUSTOMARY } from '../units/units';
import { StepDecisions } from './StandardShell';

afterEach(cleanup);

describe('a step’s decisions', () => {
  it('shows no Decided or Why heading for a step that decided nothing', () => {
    // The hip assist's result step decides nothing and gives no reasons; a heading with nothing under it reads as missing content.
    render(<StepDecisions step={{ decided: [], tables: [], why: [] }} units={METRIC} />);
    expect(screen.queryByRole('heading', { name: 'Decided' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Why' })).toBeNull();
  });

  it('shows what a step decided and why under their headings', () => {
    render(<StepDecisions step={{ decided: [{ label: 'Training adds', value: { text: '15% at the knee' } }], tables: [], why: ['Older adults gain from resistance training.'] }} units={METRIC} />);
    expect(screen.getByRole('heading', { name: 'Decided' })).toBeTruthy();
    expect(screen.getByText('15% at the knee')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Why' })).toBeTruthy();
    expect(screen.getByText('Older adults gain from resistance training.')).toBeTruthy();
  });

  /** As the hand assist standard's springs step and the hip assist standard's cords step decide them for sample arm 12
   * and the middling wearer, written in metric. */
  const springs = {
    decided: [
      { label: 'Pull on a finger at rest', value: { text: 'up to 0.81 N' } },
      { label: 'Band in Rise', value: { text: '2 latex tubes side by side, 157 mm at rest, 617 N/m' } },
      { label: 'Coil travel', value: { mm: 87.7 } },
    ],
    tables: [{ caption: 'The three springs against the hand and the limits', columns: ['Grip to close', 'Skin under a middle ring at rest'], rows: [{ label: '1.78 N constant-force spring (used)', cells: [{ text: '0.81 N' }, { text: '21 mmHg' }] }] }],
    why: ['The limits: a spring opens every finger from the wrist bent down 30° to raised 20°; the wearer closes the hand against it with no more than their grip, 3 N at a middle ring; and at rest it pulls a finger at most 1.96 N (200 g) and presses the skin under a middle ring at most 33 mmHg, the limit for all-day wear.'],
  };
  const decided = (label: string) => within(screen.getByText(label, { selector: 'dt' }).parentElement!).getByRole('definition');

  // Asked: in a US customary project each step's decided values and why lines show their figures in US units, as its
  // checks do. Typed from the sources: 0.81 N is 0.182 lbf, 1.78 N is 0.4 lbf, 3 N is 0.674 lbf, 1.96 N is 0.441 lbf,
  // 200 g is 7.05 oz, 157 mm is 6.18 in, 617 N/m is 3.52 lbf/in and 87.7 mm is 3.45 in.
  it('shows the figures a step decided, its tables and its reasons in the project’s US customary units', () => {
    render(<StepDecisions step={springs} units={US_CUSTOMARY} />);
    expect(decided('Pull on a finger at rest')).toHaveTextContent(/^up to 0\.182 lbf$/);
    expect(decided('Band in Rise')).toHaveTextContent(/^2 latex tubes side by side, 6\.18 in at rest, 3\.52 lbf\/in$/);
    expect(decided('Coil travel')).toHaveTextContent(/^3\.45 in$/);
    const row = screen.getByRole('row', { name: /constant-force spring/ });
    expect(within(row).getByRole('rowheader')).toHaveTextContent(/^0\.4 lbf constant-force spring \(used\)$/);
    expect(within(row).getAllByRole('cell').map(cell => cell.textContent)).toEqual(['0.182 lbf', '21 mmHg']);
    expect(screen.getByRole('listitem')).toHaveTextContent('with no more than their grip, 0.674 lbf at a middle ring; and at rest it pulls a finger at most 0.441 lbf (7.05 oz)');
  });

  it('shows them as written in a metric project', () => {
    render(<StepDecisions step={springs} units={METRIC} />);
    expect(decided('Band in Rise')).toHaveTextContent(/^2 latex tubes side by side, 157 mm at rest, 617 N\/m$/);
    expect(screen.getByRole('rowheader')).toHaveTextContent(/^1\.78 N constant-force spring \(used\)$/);
    expect(screen.getByRole('listitem')).toHaveTextContent(springs.why[0]!);
  });
});
