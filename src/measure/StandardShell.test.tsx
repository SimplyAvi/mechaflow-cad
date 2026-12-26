/* What a standard's step shows of what it decided and why. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { METRIC } from '../units/units';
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
});
