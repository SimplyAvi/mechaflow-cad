import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AppRoutes, { RouteBoundary } from './AppRoutes';
import { cockpitHref, isCockpitRoute, workspaceHref } from './precision/route';

vi.mock('./precision/PrecisionWorkspace', () => ({ default: () => <p>workspace</p> }));
vi.mock('./App', () => ({ default: () => <p>cockpit</p> }));

describe('app routes', () => {
  it('opens the 3D workspace unless the classic cockpit is asked for', () => {
    expect(isCockpitRoute('')).toBe(false);
    expect(isCockpitRoute('?workspace=precision')).toBe(false);
    expect(isCockpitRoute('?workspace=cockpit')).toBe(true);
  });

  it('links between the two, keeping other parameters', () => {
    expect(cockpitHref({ pathname: '/', search: '' })).toBe('/?workspace=cockpit');
    expect(cockpitHref({ pathname: '/app', search: '?debug=1' })).toBe('/app?debug=1&workspace=cockpit');
    expect(workspaceHref({ pathname: '/', search: '?workspace=cockpit' })).toBe('/');
    expect(workspaceHref({ pathname: '/app', search: '?workspace=cockpit&debug=1' })).toBe('/app?debug=1');
  });

  it('shows a loading state until the lazy workspace arrives', async () => {
    render(<AppRoutes search="" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the 3D workspace');
    expect(await screen.findByText('workspace')).toBeVisible();
  });

  it('keeps the classic cockpit reachable', async () => {
    render(<AppRoutes search="?workspace=cockpit" />);
    expect(await screen.findByText('cockpit')).toBeVisible();
  });

  it('offers reload and the other app when a route fails to load', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = (): never => { throw Error('chunk failed'); };
    const { rerender } = render(<RouteBoundary><Broken /></RouteBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('3D workspace could not start');
    expect(screen.getByRole('link', { name: 'Open the classic cockpit' })).toBeVisible();
    rerender(<RouteBoundary key="cockpit" cockpit><Broken /></RouteBoundary>);
    expect(screen.getByRole('link', { name: 'Back to the 3D workspace' })).toBeVisible();
    vi.restoreAllMocks();
  });
});
