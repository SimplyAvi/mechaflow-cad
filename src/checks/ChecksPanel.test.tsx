import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChecksPanel } from './ChecksPanel';
import type { ChecksReport } from './types';

const report: ChecksReport = {
  documentId: 'arm', documentName: 'Arm', toFix: 2, counts: { pass: 1, fail: 1, 'not-checked': 1, 'out-of-date': 1 },
  needs: [
    { id: 'payload', label: 'Payload', stated: '1 kg', basis: 'You said', state: 'not-checked', why: 'Nothing has been checked against the payload yet.', show: { kind: 'design' }, checks: [] },
    { id: 'safety-factor', label: 'Required safety factor', stated: 'at least 2', basis: 'Assumed', state: 'fail', why: 'Fails in Motor against its ratings.', fix: 'Choose a stronger motor.', show: { kind: 'component', instanceId: 'm' }, checks: ['rating:m'] },
  ],
  checks: [
    { id: 'rating:m', title: 'Motor against its ratings', state: 'fail', why: 'short by 94%.', fix: 'Choose a stronger motor.', show: { kind: 'component', instanceId: 'm' }, needs: ['safety-factor'], components: ['m'], source: 'Ratings' },
    { id: 'study:s', title: 'Bar: stress under its study', state: 'out-of-date', why: 'Changed after the solve.', fix: 'Solve the study again.', show: { kind: 'study', instanceId: null }, needs: [], components: [], source: 'Solve' },
    { id: 'weight', title: 'Weight', state: 'not-checked', why: 'No mass.', show: { kind: 'design' }, needs: [], components: [], source: 'Mass' },
    { id: 'fit', title: 'Plate fits the printer', state: 'pass', why: 'Fits.', show: { kind: 'design' }, needs: [], components: [], source: 'Printer' },
  ],
};

const panel = (props: Partial<Parameters<typeof ChecksPanel>[0]> = {}) => render(<ChecksPanel report={report} parts={[]} partChecks={new Map()} assembly
  safetyFactor={{ value: 2, basis: 'default' }} canSetSafetyFactor onSafetyFactor={() => {}} onShow={() => {}} onShowFace={() => {}} onOpenPart={() => {}} onRemedy={() => {}} onClose={() => {}} {...props} />);

describe('the Checks panel', () => {
  it('says each state in words, with why, a fix and a way to show it', () => {
    const onShow = vi.fn();
    panel({ onShow });
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('2 to fix · 1 not checked · 1 pass');
    const checks = within(screen.getByRole('list', { name: 'Checks' })).getAllByRole('listitem');
    expect(checks.map(item => within(item).getByRole('heading').textContent)).toEqual(['Motor against its ratings', 'Bar: stress under its study', 'Weight', 'Plate fits the printer']);
    expect(checks.map(item => /Fail|Out of date|Not checked|Pass/.exec(item.textContent!)![0])).toEqual(['Fail', 'Out of date', 'Not checked', 'Pass']);
    expect(checks[0]).toHaveTextContent('Suggested fix Choose a stronger motor.');
    fireEvent.click(screen.getByRole('button', { name: 'Show me: Motor against its ratings' }));
    expect(onShow).toHaveBeenCalledWith({ kind: 'component', instanceId: 'm' });
    const needs = within(screen.getByRole('list', { name: 'Needs' })).getAllByRole('listitem');
    expect(needs[0]).toHaveTextContent('Not checked');
    expect(needs[0]).not.toHaveTextContent('Pass');
  });

  it('tags a Pass that carries a caution "Pass - read first", not a bare Pass, and keeps it a pass in the count', () => {
    const caution = 'Releasing the stop can bring motor power back on its own: this check does not look for a reset.';
    const stop = { id: 'stop-present', title: 'Stop in the motor power path (advisory)', state: 'pass' as const, why: `${caution} A stop is present.`, caution, show: { kind: 'design' as const }, needs: [], components: [], source: 'Advisory' };
    panel({ report: { ...report, checks: [...report.checks, stop] } });
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('2 to fix · 1 not checked · 1 pass');
    const rows = within(screen.getByRole('list', { name: 'Checks' })).getAllByRole('listitem');
    const row = rows.find(item => within(item).queryByRole('heading', { name: stop.title }))!;
    const tag = within(row).getByText('Pass - read first');
    expect(tag).toHaveAttribute('title', caution);
    expect(row.querySelector('.check-why')!.textContent!.startsWith(caution)).toBe(true);
    const plain = rows.find(item => within(item).queryByRole('heading', { name: 'Plate fits the printer' }))!;
    expect(plain).toHaveTextContent('Pass');
    expect(plain).not.toHaveTextContent('read first');
  });

  it('shows the working of a check as a table, with what is over its limit in words', () => {
    const figures = {
      caption: 'With the safety factor of 2, what each takes against what it can take',
      rows: [
        { name: 'Screw tension', takes: '61.4 N', limit: '5,100 N', share: 0.012, note: 'proof load of the screw' },
        { name: 'Plate under the washer: crushing', takes: '32.3 MPa', limit: '30 MPa', share: 1.08, group: 'Material under the screws: a rough estimate', note: 'PETG, 3 mm thick' },
        { name: 'Plate under the washer: nothing to press on', takes: '', limit: '', share: Infinity, group: 'Material under the screws: a rough estimate' },
      ],
    };
    panel({ report: { ...report, checks: [{ ...report.checks[0], title: 'Joint (bolted joint)', figures }] } });
    const table = screen.getByRole('table', { name: 'Figures: Joint (bolted joint)' });
    expect(within(table).getByText(figures.caption)).toBeInTheDocument();
    expect(within(table).getAllByRole('columnheader').map(item => item.textContent)).toEqual(['Limit', 'Takes / can take', 'Uses']);
    // The heading appears once, where the rows change what they rest on.
    expect(within(table).getAllByText('Material under the screws: a rough estimate')).toHaveLength(1);
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 3 + 1);
    expect(within(table).getByRole('rowheader', { name: /^Screw tension/ })).toHaveTextContent('proof load of the screw');
    expect(table).toHaveTextContent('1%');
    expect(table).toHaveTextContent('108% over');
    // A line with nothing to bear it reads over as well, in words.
    expect(within(within(table).getByRole('rowheader', { name: /nothing to press on/ }).closest('tr')!).getByText('over')).toBeInTheDocument();
  });

  it('sets the required safety factor, and refuses one that is not usable', () => {
    const onSafetyFactor = vi.fn();
    panel({ onSafetyFactor });
    const field = screen.getByRole('textbox', { name: 'Required safety factor' });
    fireEvent.change(field, { target: { value: '0.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a safety factor from 1 to 100');
    expect(onSafetyFactor).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    expect(onSafetyFactor).toHaveBeenCalledWith(3);
  });

  it('asks for the budget rate only for a budget in another currency, keeps what is typed, and refuses what is not a rate', () => {
    expect(screen.queryByRole('form', { name: 'Budget rate' })).toBeNull();
    const onBudgetRate = vi.fn();
    panel({ budget: { currency: 'EUR', amount: 300, rate: null }, onBudgetRate });
    const form = screen.getByRole('form', { name: 'Budget rate' });
    expect(form).toHaveTextContent('There is no built-in rate: until you enter one, the budget is not checked.');
    const field = within(form).getByRole('textbox', { name: '1 EUR is how many US dollars' });
    expect(field).toHaveValue('');
    fireEvent.change(field, { target: { value: '-1' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Set' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Enter what 1 EUR is in US dollars, as a number above 0.');
    expect(onBudgetRate).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: '1.08' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Set' }));
    expect(onBudgetRate).toHaveBeenCalledWith(1.08);
  });

  it('shows the rate that was entered, and clears it', () => {
    const onBudgetRate = vi.fn();
    panel({ budget: { currency: 'EUR', amount: 300, rate: 1.08 }, onBudgetRate });
    const form = screen.getByRole('form', { name: 'Budget rate' });
    expect(within(form).getByRole('textbox')).toHaveValue('1.08');
    fireEvent.click(within(form).getByRole('button', { name: 'Clear' }));
    expect(onBudgetRate).toHaveBeenCalledWith(null);
  });

  it('says so, rather than showing nothing, when there is nothing to check', () => {
    panel({ report: { ...report, needs: [], checks: [], toFix: 0, counts: { pass: 0, fail: 0, 'not-checked': 0, 'out-of-date': 0 } } });
    expect(screen.getByText(/Nothing is checked yet/)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Nothing to fix');
  });
});
