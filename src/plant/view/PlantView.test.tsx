/* The plant screen for a plant that gives no process flow drawing: the car plant, the layer's first. */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PlantView from './PlantView';

describe('the plant screen of a plant without a process flow', () => {
  // Intent (whole goal): the layer's behaviour is kept. A plant that gives no drawing shows its station map alone,
  // with no switch to a drawing it does not have, and its own words on how to look closer.
  it('shows the station map alone, and says to click a station', () => {
    render(<PlantView search="?workspace=plant&plant=car" />);
    expect(screen.getByRole('group', { name: 'Car plant floor map' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Drawing' })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Batches' })).toBeNull();
    expect(screen.getByRole('complementary', { name: 'How this works' })).toHaveTextContent('Click a station to see its robots, wear signals, safety cell and checks.');
  });
});
