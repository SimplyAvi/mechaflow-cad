import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PrecisionWorkspace from './PrecisionWorkspace';
import type { SceneEvents } from './SceneController';

const spies = vi.hoisted(() => ({
  fail: false, events: null as unknown,
  setParts: vi.fn(), setView: vi.fn(), fit: vi.fn(), setSelected: vi.fn(), setDimensions: vi.fn(), setExploded: vi.fn(), dispose: vi.fn(),
}));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) {
    if (spies.fail) throw Error('Error creating WebGL context.');
    spies.events = events;
  }
  setParts = spies.setParts;
  setView = spies.setView;
  fit = spies.fit;
  setSelected = spies.setSelected;
  setDimensions = spies.setDimensions;
  setExploded = spies.setExploded;
  dispose = spies.dispose;
} }));

const events = () => spies.events as SceneEvents;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('3D workspace (renderer covered by SceneController tests)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    spies.fail = false;
  });

  it('starts empty and honest, with model tools disabled', () => {
    render(<PrecisionWorkspace />);
    expect(screen.getByRole('heading', { name: 'No solids yet' })).toBeVisible();
    expect(screen.getByText(/saving and opening documents are not available/)).toBeVisible();
    for (const name of ['Fit', 'Explode']) expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.getByLabelText('Component')).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Back to cockpit' })).toBeVisible();
  });

  it('shows the sample, selects and measures a solid, explodes and releases the scene', () => {
    const { unmount } = render(<PrecisionWorkspace />);
    click('Show sample assembly');
    expect(spies.setParts.mock.lastCall![0]).toHaveLength(12);
    expect(spies.setView).toHaveBeenLastCalledWith('isometric');
    expect(screen.getByLabelText('3D viewport')).toHaveFocus();
    fireEvent.change(screen.getByLabelText('Component'), { target: { value: 'slide-base' } });
    expect(spies.setSelected).toHaveBeenLastCalledWith('slide-base');
    expect(spies.setDimensions).toHaveBeenLastCalledWith({ owner: 'slide-base', text: '164 × 92 × 10 mm' });
    const panel = screen.getByRole('region', { name: 'Selected solid' });
    expect(panel).toHaveTextContent('Local X164 mm');
    expect(panel).toHaveTextContent('150,880 mm³');
    expect(screen.getByRole('status')).toHaveTextContent('Selected Base plate');
    click('Explode');
    expect(spies.setExploded).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', { name: 'Explode' })).toHaveAttribute('aria-pressed', 'true');
    click('Fit');
    expect(spies.fit).toHaveBeenCalledOnce();
    click('Clear selection');
    expect(screen.queryByRole('region', { name: 'Selected solid' })).not.toBeInTheDocument();
    expect(spies.setDimensions).toHaveBeenLastCalledWith(null);
    unmount();
    expect(spies.dispose).toHaveBeenCalledOnce();
  });

  it('offers every standard view from the keyboard-reachable ribbon', () => {
    render(<PrecisionWorkspace />);
    const views = within(screen.getByRole('group', { name: 'Standard views' }));
    for (const name of ['Iso', 'Front', 'Back', 'Left', 'Right', 'Top', 'Bottom']) fireEvent.click(views.getByRole('button', { name }));
    expect(spies.setView.mock.calls.map(call => call[0])).toEqual(['isometric', 'front', 'back', 'left', 'right', 'top', 'bottom']);
  });

  it('explains an unavailable WebGL context instead of showing a dead canvas', () => {
    spies.fail = true;
    render(<PrecisionWorkspace />);
    expect(screen.getByRole('alert')).toHaveTextContent('could not start WebGL');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Show sample assembly' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Iso' })).toBeDisabled();
    expect(screen.getByLabelText('3D viewport')).toHaveAttribute('tabindex', '-1');
    expect(screen.queryByText(/Drag to orbit/)).not.toBeInTheDocument();
  });

  it('surfaces a context lost after startup', () => {
    render(<PrecisionWorkspace />);
    act(() => events().onError('The graphics context was lost. Reload to restore the 3D view.'));
    expect(screen.getByRole('alert')).toHaveTextContent('context was lost');
  });
});
