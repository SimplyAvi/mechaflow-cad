import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ViewCube from './ViewCube';

const faces = (container: HTMLElement) => [...container.querySelectorAll('[data-view]')].map(face => face.getAttribute('data-view'));

describe('view cube', () => {
  it('draws only the faces turned toward the camera', () => {
    const front = render(<ViewCube orientation={{ right: [1, 0, 0], up: [0, 0, 1], forward: [0, 1, 0] }} onView={vi.fn()} />);
    expect(faces(front.container)).toEqual(['front']);
    front.unmount();
    const corner = render(<ViewCube orientation={{ right: [0.707, 0.707, 0], up: [-0.408, 0.408, 0.816], forward: [-0.577, 0.577, -0.577] }} onView={vi.fn()} />);
    expect(faces(corner.container)).toEqual(['front', 'right', 'top']);
  });

  it('selects the clicked face', () => {
    const onView = vi.fn();
    const { container } = render(<ViewCube orientation={{ right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1] }} onView={onView} />);
    fireEvent.click(container.querySelector('[data-view="top"] polygon')!);
    expect(onView).toHaveBeenCalledExactlyOnceWith('top');
  });
});
