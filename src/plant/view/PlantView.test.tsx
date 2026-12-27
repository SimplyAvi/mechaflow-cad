/* The plant screen for a plant that gives no process flow drawing: the car plant, the layer's first. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
    expect(screen.getByRole('region', { name: 'What this view is for' })).toHaveTextContent('click a station to look closer.');
  });
});

describe('the lists beside the floor', () => {
  // Intent: requirement 5, each role sees only its own part: the maintenance lists show to those who keep or run the
  // plant, the shift log to the supervisor and the engineer, and an administrator sees people and no machine's lists.
  // The alarms stand beside the map for every role that answers or watches them, and not for the administrator.
  it('shows each role its own lists and no others', async () => {
    const user = userEvent.setup();
    render(<PlantView search="?workspace=plant&plant=car" />);
    const tabsFor = async (person: string): Promise<Array<string | null>> => {
      await user.selectOptions(screen.getByLabelText('Acting as'), person);
      return [...(screen.queryByRole('region', { name: 'Alarms' }) ? ['Alarms'] : []), ...within(screen.getByRole('tablist')).getAllByRole('tab').map(tab => tab.textContent)];
    };
    expect(await tabsFor('Luis Romero, operator')).toEqual(['Alarms', 'Quality']);
    expect(await tabsFor('Sam Ortiz, maintenance technician')).toEqual(['Alarms', 'Work orders', 'Maintenance']);
    expect(await tabsFor('Tomás Silva, quality inspector')).toEqual(['Alarms', 'Quality']);
    expect(await tabsFor('Dana Brooks, shift supervisor')).toEqual(['Alarms', 'Work orders', 'Maintenance', 'Quality', 'People', 'Shift log']);
    expect(await tabsFor('Ken Ito, plant engineer')).toEqual(['Alarms', 'Work orders', 'Maintenance', 'Quality', 'Drills', 'Shift log']);
    expect(await tabsFor('Alex Morgan, administrator')).toEqual(['People']);
  });
});
