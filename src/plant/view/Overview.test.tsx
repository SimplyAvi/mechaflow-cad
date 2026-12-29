/* What the plant overview says and where its buttons lead, on the lemonade plant with upkeep, and who is offered it
 * on the plant screen. The shift starts at 06:00. */
import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { carPlant } from '../plants/car';
import { dishSoapPlant } from '../plants/dish-soap';
import { upkeepShift } from '../../test/lemonadeUpkeep';
import { advance, createSimulation, perform, ROLES, runUntil, type ActionId, type PlantDefinition, type Target } from '../sim';
import { Overview } from './Overview';
import PlantView from './PlantView';

const card = (name: string): HTMLElement => screen.getByRole('region', { name });
const rows = (name: string): string[][] => within(card(name)).getAllByRole('row').slice(1).map(row => [...row.querySelectorAll('th, td')].map(cell => cell.textContent!));

describe('the plant overview on screen', () => {
  // Intent: the overview, and the app explains itself: the page says what it is for and, in one
  // line, what needs attention. At 06:00 nothing has happened but the store opens with its one valve seal kit at the
  // reorder level.
  it('says what the page is for and what needs attention before anything has happened', () => {
    render(<Overview sim={upkeepShift([])} person="dee" onAct={() => undefined} onStation={() => undefined} onPanel={() => undefined} panels={['alarms', 'work-orders', 'maintenance', 'log']} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Plant overview' })).toBeInTheDocument();
    expect(screen.getByText(/^The shift on one page at 06:00, 0 s in: what the plant made against its plan, where the time went, and what is still open\./)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Needs attention: 1 spare part at or under the reorder level.');
    expect(card('Output against plan')).toHaveTextContent('0 drums made of 0 planned by now');
    expect(card('Output against plan')).toHaveTextContent('The shift has not started.');
    expect(card('Downtime by machine')).toHaveTextContent('No station has stopped yet.');
    expect(card('Handover')).toHaveTextContent('Nothing is left open: no lock, bypass, hold, permit, pressed emergency stop or spill.');
    expect(rows('Spare parts')).toEqual([['Valve seal kit', '1', '1', 'None'], ['Pump bearing kit', '1', '0', 'None']]);
  });

  // Intent: open alarms and work orders and downtime by cause and machine. A voltage dip at 06:01
  // trips the filler and the labeller; ten minutes on, with nobody answering, the overview counts the two alarms,
  // names both machines with their ten minutes, and says the plant is behind its plan of a drum a minute.
  it('counts the alarms and the lost time ten minutes after a voltage dip nobody answered', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    perform(sim, 'eli', 'inject-fault', { station: 'filler', disturbance: 'dip' });
    advance(sim, 700);
    render(<Overview sim={sim} person="dee" onAct={() => undefined} onStation={() => undefined} onPanel={() => undefined} panels={['alarms']} />);
    expect(screen.getByRole('status')).toHaveTextContent('Needs attention: 2 alarms on the list, 2 not acknowledged; 1 spare part at or under the reorder level.');
    expect(card('Open alarms')).toHaveTextContent('2 on the list 2 not acknowledged');
    expect(card('Open alarms')).toHaveTextContent('By priority0 critical, 0 high, 0 medium, 2 low');
    expect(rows('Downtime by machine')).toEqual([
      ['Drum filler', '10 min', 'minor stops 5 min, waiting for an operator 5 min'],
      ['Drum labeller', '10 min', 'minor stops 5 min, waiting for an operator 5 min'],
    ]);
    expect(within(card('Downtime by cause')).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Minor stops10 min', 'Waiting for an operator10 min']);
    expect(card('Output against plan')).toHaveTextContent('0 drums made of 11 planned by now');
    expect(card('Output against plan')).toHaveTextContent('11 drums behind the plan.');
  });

  // Intent: the shift log and what is handed over. Whatever is left open is counted at the top for what it is: a
  // hold and a pressed emergency stop are neither locks nor permits.
  it('counts work held for quality among the things left open for the next shift', () => {
    const sim = upkeepShift([]);
    advance(sim, 200);
    expect(perform(sim, 'ana', 'hold-work', { station: 'mixer', reason: 'Looks cloudy' }).ok).toBe(true);
    render(<Overview sim={sim} person="dee" onAct={() => undefined} onStation={() => undefined} onPanel={() => undefined} panels={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('1 thing left open for the next shift (a lock, bypass, hold, permit, pressed emergency stop or spill).');
    expect(within(card('Handover')).getByRole('list', { name: 'Left open' })).toHaveTextContent('holds its work for quality.');
  });

  // Intent: quality checks and overviewing (brief: add the aspects the captain missed, such as quality checks). At
  // the end of the car plant's seed-7 shift some cars have left with a defect no check caught: the top line says how
  // many, and the Quality card splits the cars made by how they left and names the latest to leave with a defect.
  it('names the cars that left with a defect no check caught, and splits the cars made by how they left', () => {
    const sim = createSimulation(carPlant, { seed: 7 });
    advance(sim, 8 * 3600);
    const gone = sim.finished.filter(item => !item.good);
    const putRight = sim.finished.filter(item => item.good && item.unit.reworked > 0).length;
    const first = sim.finished.filter(item => item.good && item.unit.reworked === 0).length;
    expect(gone.length).toBeGreaterThan(1);
    render(<Overview sim={sim} person="dana" onAct={() => undefined} onStation={() => undefined} onPanel={() => undefined} panels={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent(`${gone.length} cars left the plant with a defect no check caught;`);
    expect(card('Quality').querySelector('.plant-card-hero')).toHaveTextContent(`${gone.length} cars left with a defect no check caught`);
    expect([...card('Quality').querySelectorAll('dl > div')].map(row => row.textContent)).toEqual([
      `Right first time${first} cars`, `Put right after a check caught a defect${putRight} cars`, `Left with a defect${gone.length} cars`,
    ]);
    expect(within(card('Quality')).getByRole('img')).toHaveAccessibleName(
      `${sim.finished.length} cars made: ${first} right first time, ${putRight} put right after a check caught a defect, ${gone.length} left with a defect`,
    );
    const latest = within(within(card('Quality')).getByRole('list', { name: 'Left with a defect' })).getAllByRole('listitem').map(item => item.textContent);
    expect(latest).toEqual(gone.slice(-5).reverse().map(item => expect.stringMatching(new RegExp(`^${item.unit.name} at \\d\\d:\\d\\d`))));
    expect(latest).toEqual(gone.slice(-5).reverse().map(item => expect.stringContaining(item.unit.defects.map(defect => defect.name).join(', '))));
  });

  // Intent: the overview's top line names only what needs attention. At 06:00 no car has left yet: the line has no
  // clause on cars that left with a defect, and the Quality card says none did and names no car.
  it('says no car left with a defect before any car has left', () => {
    render(<Overview sim={createSimulation(carPlant, { seed: 7 })} person="dana" onAct={() => undefined} onStation={() => undefined} onPanel={() => undefined} panels={[]} />);
    expect(screen.getByRole('status')).not.toHaveTextContent('left the plant with a defect');
    expect(card('Quality').querySelector('.plant-card-hero')).toHaveTextContent('0 cars left with a defect no check caught');
    expect(within(card('Quality')).queryByRole('list', { name: 'Left with a defect' })).toBeNull();
  });

  // Intent: an overview a newcomer reads right. One drum made is one drum, not one drums.
  it('names one unit made in the singular', () => {
    const sim = upkeepShift();
    expect(runUntil(sim, current => current.finished.length === 1, 3600)).toBe(true);
    render(<Overview sim={sim} person="dee" onAct={() => undefined} onStation={() => undefined} onPanel={() => undefined} panels={[]} />);
    expect(card('Output against plan').querySelector('.plant-card-hero')).toHaveTextContent(/^1 drum made of \d+ planned by now$/);
  });

  // Intent: rework read on the overview. Seed 14's first batch fails its viscosity and is
  // reworked; waiting for its second test it is one batch made and held, once reworked, not one held and one reworked.
  it('counts a reworked batch once among the batches made, and says it was reworked', () => {
    const sound: PlantDefinition = {
      ...dishSoapPlant,
      stations: dishSoapPlant.stations.map(station => ({ ...station, equipment: station.equipment.map(item => ({ ...item, failureModes: [], signals: [], tasks: [] })) })),
      disturbances: [],
    };
    const sim = createSimulation(sound, { seed: 14, simulated: ROLES.filter(role => role !== 'quality') });
    expect(runUntil(sim, current => current.stations.transfer.status === 'held', 12 * 3600)).toBe(true);
    expect(perform(sim, 'hana', 'sample', { station: 'transfer' }).ok).toBe(true);
    advance(sim, sim.now + 45 * 60);
    expect(perform(sim, 'hana', 'enter-results', { station: 'transfer' }).ok).toBe(true);
    expect(perform(sim, 'hana', 'rework-batch', { station: 'transfer', reason: 'Viscosity low.' }).ok).toBe(true);
    render(<Overview sim={sim} person="owen" onAct={() => undefined} onStation={() => undefined} onPanel={() => undefined} panels={[]} />);
    expect(within(card('Output against plan')).getByText('Batches').nextElementSibling).toHaveTextContent('1 made: 0 released, 1 held for quality, 0 rejected; 1 was reworked');
  }, 30_000);

  // Intent: OEE quality: the plant sells bottles, so the overview counts its quality in bottles. By
  // 12:00 on seed 1, 19 pallets of 1,296 bottles have left the plant.
  it('counts quality in the bottles the plant sells, not in pallets', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1 });
    advance(sim, 6 * 3600);
    render(<Overview sim={sim} person="owen" onAct={() => undefined} onStation={() => undefined} onPanel={() => undefined} panels={[]} />);
    expect(within(card('OEE')).getByText('Quality').nextElementSibling!.textContent).toMatch(/^(99|100)%, [\d,]+ of 24,624 bottles right first time$/);
  }, 30_000);

  // Intent: the supervisor keeps the shift log for handover. A lock put on at 06:06 is handed over
  // with the output, the OEE, what is open and the supervisor's note, in the log the next shift reads; the overview
  // says when and by whom. The engineer, who also reads the overview, is told who hands over and is offered no button.
  it('lets the supervisor hand the shift over with a note, written into the shift log with what is left open', async () => {
    const user = userEvent.setup();
    const sim = upkeepShift([]);
    advance(sim, 100);
    perform(sim, 'eli', 'inject-fault', { station: 'filler', equipment: 'valve', mode: 'stuck' });
    expect(perform(sim, 'cal', 'dispatch', { station: 'filler' }).ok).toBe(true);
    advance(sim, 400);
    expect(perform(sim, 'cal', 'lock', { station: 'filler' }).ok).toBe(true);
    function Live({ person }: { person: string }) {
      const [, redraw] = useState(0);
      const onAct = (action: ActionId, target: Target) => { perform(sim, person, action, target); redraw(value => value + 1); };
      return <Overview sim={sim} person={person} onAct={onAct} onStation={() => undefined} onPanel={() => undefined} panels={['log']} />;
    }
    const { unmount } = render(<Live person="eli" />);
    expect(within(card('Handover')).queryByRole('button', { name: 'Hand the shift over' })).toBeNull();
    expect(card('Handover')).toHaveTextContent('A shift supervisor hands the shift over');
    expect(perform(sim, 'eli', 'hand-over', { station: '', reason: 'Not mine to write.' })).toEqual({ ok: false, reason: 'a plant engineer may not hand the shift over; ask a shift supervisor.' });
    unmount();

    render(<Live person="dee" />);
    await user.type(within(card('Handover')).getByLabelText('Note for the next shift'), 'Filler valve parts due at 14:00.');
    await user.click(within(card('Handover')).getByRole('button', { name: 'Hand the shift over' }));
    const entry = sim.log.filter(item => item.kind === 'handover');
    expect(entry).toHaveLength(1);
    expect(entry[0]).toMatchObject({ at: 400, person: 'dee' });
    expect(entry[0].text).toMatch(/^Dee Ward handed the shift over: 0 drums made of \d+ planned, OEE \d+%; 1 work order open and \d+ alarms? on the list; 1 thing left open: Drum filler is locked out by Cal Reyes\. Note: Filler valve parts due at 14:00\.$/);
    expect(card('Handover')).toHaveTextContent('Handed over at 06:06 by Dee Ward.');
    expect(within(card('Handover')).getByRole('list', { name: 'Latest log entries' }).firstElementChild).toHaveTextContent(/^06:06Dee Ward handed the shift over/);
    expect(within(card('Handover')).getByLabelText('Note for the next shift')).toHaveValue('');
  });

  // Intent: the next step is shown clearly: each card leads to the list it sums up, and a machine's name to the
  // machine. A list the role does not have gets no button.
  it('opens the list or the station a card names, and offers no list the role lacks', async () => {
    const user = userEvent.setup();
    const sim = upkeepShift([]);
    advance(sim, 100);
    perform(sim, 'eli', 'inject-fault', { station: 'filler', disturbance: 'dip' });
    advance(sim, 700);
    const onPanel = vi.fn();
    const onStation = vi.fn();
    render(<Overview sim={sim} person="dee" onAct={() => undefined} onStation={onStation} onPanel={onPanel} panels={['alarms', 'log']} />);
    await user.click(screen.getByRole('button', { name: 'Open the alarm list' }));
    await user.click(screen.getByRole('button', { name: 'Open the whole shift log' }));
    expect(onPanel.mock.calls).toEqual([['alarms'], ['log']]);
    await user.click(within(card('Downtime by machine')).getByRole('button', { name: 'Drum labeller' }));
    expect(onStation).toHaveBeenCalledWith('labeller');
    expect(screen.queryByRole('button', { name: 'Open the work orders' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open the store and planned maintenance' })).toBeNull();
  });
});

describe('the overview on the plant screen', () => {
  // Intent: each role sees only its own part, and the supervisor sees the overview.
  // In the dish soap plant the supervisor has the overview beside the two drawings and the operator does not; a
  // person who switches from the supervisor to the operator while reading it is back on the process flow.
  it('offers the overview to the supervisor and not to the operator, who falls back to the process flow', async () => {
    const user = userEvent.setup();
    render(<PlantView search="?workspace=plant&plant=dish-soap" />);
    const drawings = (): Array<string | null> => within(screen.getByRole('radiogroup', { name: 'Drawing' })).getAllByRole('radio').map(radio => radio.textContent);
    expect(drawings()).toEqual(['Process flow', 'Station map']);
    await user.selectOptions(screen.getByLabelText('Acting as'), 'Owen Clarke, shift supervisor');
    expect(drawings()).toEqual(['Process flow', 'Station map', 'Overview']);
    await user.click(screen.getByRole('radio', { name: 'Overview' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Plant overview' })).toBeInTheDocument();
    expect(card('Energy and water')).toHaveTextContent('Mains water');
    expect(screen.queryByRole('region', { name: 'Shift so far' })).toBeNull();
    await user.selectOptions(screen.getByLabelText('Acting as'), 'Inés Duarte, operator');
    expect(screen.queryByRole('heading', { level: 2, name: 'Plant overview' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Process flow' })).toBeChecked();
  });

  // Intent: the shared layer serves every plant: the car plant's supervisor gets the same overview beside the
  // station map, with no energy and water card, since that plant sets up no meters and no drive ratings.
  it('gives the car plant\'s supervisor the overview beside the station map', async () => {
    const user = userEvent.setup();
    render(<PlantView search="?workspace=plant&plant=car" />);
    await user.selectOptions(screen.getByLabelText('Acting as'), 'Dana Brooks, shift supervisor');
    await user.click(screen.getByRole('radio', { name: 'Overview' }));
    expect(card('Output against plan')).toHaveTextContent('0 cars made of 0 planned by now');
    expect(screen.queryByRole('region', { name: 'Energy and water' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Station map' }));
    expect(screen.getByRole('group', { name: 'Car plant floor map' })).toBeInTheDocument();
  });
});
