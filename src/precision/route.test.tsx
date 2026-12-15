import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PrecisionRoute, { WorkspaceBoundary } from './PrecisionRoute';
import { cockpitHref, isPrecisionRoute } from './route';

vi.mock('./PrecisionWorkspace', () => ({ default: () => <p>workspace</p> }));

describe('workspace route flag', () => {
  it('keeps the cockpit as the default', () => {
    expect(isPrecisionRoute('')).toBe(false);
    expect(isPrecisionRoute('?workspace=cockpit')).toBe(false);
    expect(isPrecisionRoute('?workspace=precision')).toBe(true);
  });

  it('links back without the flag, keeping other parameters', () => {
    expect(cockpitHref({ pathname: '/', search: '?workspace=precision' })).toBe('/');
    expect(cockpitHref({ pathname: '/app', search: '?workspace=precision&debug=1' })).toBe('/app?debug=1');
  });

  it('shows a loading state until the lazy workspace arrives', async () => {
    render(<PrecisionRoute />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the 3D workspace');
    expect(await screen.findByText('workspace')).toBeVisible();
  });

  it('offers reload and a way back when the workspace fails to load', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = (): never => { throw Error('chunk failed'); };
    render(<WorkspaceBoundary><Broken /></WorkspaceBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('could not start');
    expect(screen.getByRole('link', { name: 'Back to the cockpit' })).toBeVisible();
    vi.restoreAllMocks();
  });
});
