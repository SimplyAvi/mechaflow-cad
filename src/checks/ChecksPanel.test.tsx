import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChecksPanel } from './ChecksPanel';
import type { ChecksReport } from './types';

const report: ChecksReport = {
  documentName: 'Arm', toFix: 2, counts: { pass: 1, fail: 1, 'not-checked': 1, 'out-of-date': 1 },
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

  it('says so, rather than showing nothing, when there is nothing to check', () => {
    panel({ report: { ...report, needs: [], checks: [], toFix: 0, counts: { pass: 0, fail: 0, 'not-checked': 0, 'out-of-date': 0 } } });
    expect(screen.getByText(/Nothing is checked yet/)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Nothing to fix');
  });
});
