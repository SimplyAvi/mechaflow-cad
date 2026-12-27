/* What the screen shows of alarms, work orders, condition readings, planned tasks, spare parts, the shift log and
 * downtime by cause, and what its buttons ask the plant layer to do, on the lemonade plant with upkeep. The shift
 * starts at 06:00. */
import { useState, type ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { upkeepShift } from '../../test/lemonadeUpkeep';
import { advance, pendingSteps, perform, ROLES, runUntil, setSimulated, type ActionId, type Simulation, type Target } from '../sim';
import { Figures } from './Figures';
import { AlarmList, WorkOrderList } from './Panels';
import { StationPanel } from './StationPanel';
import { StepButtons } from './StepButton';
import { MaintenancePanel, ShiftLog } from './Upkeep';
import { inSentence } from './words';

const SHIFT = 8 * 3600;
type Act = (action: ActionId, target: Target) => void;

/** A panel on a running shift: what a button asks for is done by this person, and the panel is drawn again. */
function Live({ sim, person, children }: { sim: Simulation; person: string; children: (onAct: Act) => ReactNode }) {
  const [, redraw] = useState(0);
  return <>{children((action, target) => {
    perform(sim, person, action, target);
    redraw(count => count + 1);
  })}</>;
}

const alarmsFor = (sim: Simulation, person: string) => render(<Live sim={sim} person={person}>{onAct => <AlarmList sim={sim} person={person} onAct={onAct} />}</Live>);
const dip = (sim: Simulation) => perform(sim, 'eli', 'inject-fault', { station: 'filler', disturbance: 'dip' });
const rowOf = (list: string, id: string): HTMLElement => within(screen.getByRole('list', { name: list })).getAllByRole('listitem').find(item => item.textContent!.includes(id))!;
const cells = (row: HTMLElement): string[] => [...row.querySelectorAll('th, td')].map(cell => cell.textContent!);
const tableRows = (section: string): string[][] => within(screen.getByRole('region', { name: section })).getAllByRole('row').slice(1).map(cells);

describe('the alarm list on screen', () => {
  // Intent: requirement 4, alarms by priority with the ISA-18.2 states; requirement 5, the operator acknowledges and
  // shelves with a reason and a time limit. A dip 100 s into the shift trips the filler and the labeller: 06:01.
  it('says each alarm’s state, and lets an operator acknowledge one and shelve one for a reason and a time', async () => {
    const user = userEvent.setup();
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(dip(sim).ok).toBe(true);
    alarmsFor(sim, 'ana');

    const open = () => within(screen.getByRole('list', { name: 'Open by priority' })).getAllByRole('listitem').map(item => item.getAttribute('aria-label'));
    expect(open()).toEqual(['Critical: 0 open', 'High: 0 open', 'Medium: 0 open', 'Low: 2 open']);
    expect(screen.getByText('2 not acknowledged.')).toBeInTheDocument();
    expect(rowOf('Alarm list', 'A-0001')).toHaveTextContent('Unacknowledged.');
    await user.click(within(rowOf('Alarm list', 'A-0001')).getByRole('button', { name: 'Acknowledge' }));
    expect(rowOf('Alarm list', 'A-0001')).toHaveTextContent('Acknowledged by Ana Ruiz at 06:01.');
    expect(within(rowOf('Alarm list', 'A-0001')).queryByRole('button', { name: 'Acknowledge' })).toBeNull();

    await user.click(within(rowOf('Alarm list', 'A-0002')).getByRole('button', { name: 'Shelve' }));
    const form = screen.getByRole('form', { name: 'Shelve A-0002' });
    expect(within(form).getByLabelText('Minutes, 60 at most')).toHaveValue(30);
    await user.type(within(form).getByLabelText('Reason'), 'The electrician is checking the supply');
    await user.click(within(form).getByRole('button', { name: 'Shelve A-0002' }));
    expect(within(screen.getByRole('list', { name: 'Alarm list' })).getAllByRole('listitem')).toHaveLength(1);
    expect(rowOf('Shelved alarms', 'A-0002')).toHaveTextContent('Shelved by Ana Ruiz until 06:31: The electrician is checking the supply');
    expect(open()).toEqual(['Critical: 0 open', 'High: 0 open', 'Medium: 0 open', 'Low: 1 open']);
    expect(screen.queryByText(/not acknowledged\.$/)).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Put back on the list' }));
    expect(screen.queryByRole('list', { name: 'Shelved alarms' })).toBeNull();
    expect(rowOf('Alarm list', 'A-0002')).toHaveTextContent('Unacknowledged.');
  });

  // Intent: requirement 4, the returned-to-normal state: an alarm whose cause has gone stays until it is acknowledged.
  it('keeps an alarm whose cause has cleared on the list as returned to normal', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(dip(sim).ok).toBe(true);
    expect(perform(sim, 'ana', 'restart', { station: 'filler' }).ok).toBe(true);
    alarmsFor(sim, 'ana');
    expect(rowOf('Alarm list', 'A-0001')).toHaveTextContent('Returned to normal, not acknowledged. The condition has cleared.');
  });

  // Intent: design decision, a high alarm is answered and never shelved; requirement 5, each role does only its own
  // part: a technician reads the list and answers nothing on it.
  it('offers no shelf for a high alarm, and no buttons to a technician', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(dip(sim).ok).toBe(true);
    expect(perform(sim, 'ana', 'restart', { station: 'filler' }).ok).toBe(true);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'filler', equipment: 'valve', mode: 'stuck' }).ok).toBe(true);
    const { unmount } = alarmsFor(sim, 'ana');
    const high = rowOf('Alarm list', 'A-0003');
    expect(high).toHaveTextContent('A high alarm is never shelved.');
    expect(within(high).queryByRole('button', { name: 'Shelve' })).toBeNull();
    expect(within(high).getByRole('button', { name: 'Acknowledge' })).toBeInTheDocument();
    // The high alarm leads the list though it is the newest.
    expect(within(screen.getByRole('list', { name: 'Alarm list' })).getAllByRole('listitem')[0]).toBe(high);
    unmount();

    alarmsFor(sim, 'cal');
    expect(within(screen.getByRole('list', { name: 'Alarm list' })).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('button')).toBeNull();
  });

  // Intent: requirement 4, flood suppression. Five dips restarted make ten alarms; the sixth dip's two are the
  // eleventh and twelfth inside ten minutes.
  it('says a flood is on and sets the alarms it holds back apart from the list', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    for (let round = 0; round < 5; round += 1) {
      expect(dip(sim).ok).toBe(true);
      expect(perform(sim, 'ana', 'restart', { station: 'filler' }).ok).toBe(true);
      expect(perform(sim, 'ana', 'restart', { station: 'labeller' }).ok).toBe(true);
    }
    const { unmount } = alarmsFor(sim, 'ana');
    expect(screen.queryByRole('status')).toBeNull();
    unmount();

    expect(dip(sim).ok).toBe(true);
    alarmsFor(sim, 'ana');
    expect(screen.getByRole('status')).toHaveTextContent('Alarm flood: more than 10 alarms in 10 min. Low and medium alarms that are not about safety are held back until the rate falls.');
    expect(within(screen.getByRole('list', { name: 'Alarm list' })).getAllByRole('listitem')).toHaveLength(10);
    expect(screen.getByText('Held back during the flood (2)')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Alarms held back', hidden: true })).getAllByRole('listitem', { hidden: true }).map(item => item.textContent!.match(/A-\d+/)![0])).toEqual(['A-0011', 'A-0012']);
  });
});

describe('the work orders on screen', () => {
  // Intent: requirement 4, a work order from each signal; requirement 5, the technician uses a spare part from stock.
  // The pump's bearing passes its alarm level on its third transfer; the store holds one bearing kit.
  it('says the work is due now once the reading passes its alarm level, and where its spare part is', () => {
    const sim = upkeepShift();
    expect(runUntil(sim, current => current.alarms.filter(alarm => alarm.station === 'transfer' && alarm.kind === 'warning').length === 2, SHIFT)).toBe(true);
    const order = sim.workOrders.find(candidate => candidate.station === 'transfer')!;
    const { unmount } = render(<WorkOrderList sim={sim} />);
    const row = () => screen.getByRole('listitem', { name: `${order.id}, Transfer pump` });
    expect(row()).toHaveTextContent(`${order.id} · Planned from a warning · Transfer pump`);
    expect(row()).toHaveTextContent('Lobe pump: bearing worn out · due now: the reading passed its alarm level');
    expect(row()).toHaveTextContent('Spare part: pump bearing kit, 1 in the store.');
    expect(within(row()).getByRole('list', { name: `${order.id} steps` }).querySelector('[aria-current="step"]')).toHaveTextContent('Technician sent');
    unmount();

    const target = { station: 'transfer', workOrder: order.id };
    expect(perform(sim, 'cal', 'dispatch', target).ok).toBe(true);
    expect(runUntil(sim, current => current.stations.transfer.status === 'planned-stop', SHIFT)).toBe(true);
    for (const step of ['lock', 'try-start', 'find-cause', 'repair'] as const) expect(perform(sim, 'cal', step, target).ok).toBe(true);
    const repairing = render(<WorkOrderList sim={sim} />);
    expect(row()).toHaveTextContent('Spare part: pump bearing kit, taken from the store.');
    expect(within(row()).getByRole('list', { name: `${order.id} steps` }).querySelector('[aria-current="step"]')).toHaveTextContent('Repaired');
    repairing.unmount();

    // Fault seen on the soap plant: an order closed hours before still read "due now".
    setSimulated(sim, ROLES);
    expect(runUntil(sim, current => current.workOrders.find(candidate => candidate.id === order.id)!.state === 'closed', SHIFT)).toBe(true);
    render(<WorkOrderList sim={sim} />);
    expect(row()).toHaveTextContent('Lobe pump: bearing worn out');
    expect(row()).not.toHaveTextContent('due now');
  });

  // Intent: requirement 5, the operator calls maintenance, recorded with who. Fault seen on screen: an order an
  // operator called for read "Planned from a warning".
  it('says who called for an order that a person asked for', () => {
    const sim = upkeepShift([]);
    expect(perform(sim, 'ana', 'call-maintenance', { station: 'transfer', equipment: 'pump', mode: 'bearing', reason: 'It rattles on start' }).ok).toBe(true);
    render(<WorkOrderList sim={sim} />);
    const row = screen.getByRole('listitem', { name: 'WO-0001, Transfer pump' });
    expect(row).toHaveTextContent('WO-0001 · Called by Ana Ruiz · Transfer pump');
    expect(within(row).getByText('History').parentElement).toHaveTextContent('06:00 Called by Ana Ruiz: It rattles on start (Ana Ruiz)');
  });
});

describe('names inside a sentence', () => {
  // Intent: the app explains itself. Fault seen on the soap plant: "repairing the p-361 filler feed pump" and "uv
  // lamp". A plain name takes a small first letter; a tag or an abbreviation is left as written.
  it('lower a plain first letter and leave a tag or an abbreviation as written', () => {
    expect(['Bearing worn out', 'P-361 filler feed pump', 'UV lamp', 'pH electrode ageing (slope and offset)', 'Motor overload in the SLES gel range'].map(inSentence)).toEqual([
      'bearing worn out', 'P-361 filler feed pump', 'UV lamp', 'pH electrode ageing (slope and offset)', 'motor overload in the SLES gel range',
    ]);
  });
});

describe('the maintenance panel', () => {
  // Intent: requirement 4, run-hour and cycle counters bring planned maintenance due. The sensor check was last done
  // 499.9 of its 500 hours ago; the seals are changed every 20 drums and none is filled yet.
  it('lists each planned task with what its machine has run against its interval, and the store with its reorder levels', () => {
    const sim = upkeepShift();
    render(<MaintenancePanel sim={sim} onStation={() => undefined} />);
    expect(screen.getByText(/^3 readings are trended\. None is past a level; the three nearest their limits are shown\./)).toBeInTheDocument();
    expect(tableRows('Planned maintenance')).toEqual([
      ['Check the label sensor · Label head', '499.9 h', '500 h', '99%'],
      ['Change the valve seals · Filling valve', '0 cycles', '20 cycles', '0%'],
    ]);
    expect(tableRows('Spare parts')).toEqual([
      ['Valve seal kit', '1', '1', 'None'],
      ['Pump bearing kit', '1', '0', 'None'],
    ]);
    // One rule for a low part on every screen: the seal kit stands at its reorder level of 1 and is marked, as the
    // overview marks it; the bearing kit is above its level of 0.
    expect(within(screen.getByRole('region', { name: 'Spare parts' })).getAllByRole('row').slice(1).map(row => row.classList.contains('is-due'))).toEqual([true, false]);
  });

  // Intent: THIS STEP, condition readings trend on screen with their warning and alarm limits. The pump's vibration
  // starts at 2.8 mm/s and rises 1 mm/s a transfer, so its second transfer takes it past the warning at 4.5.
  it('shows a reading past its warning with its value, its levels and its trend, and opens its station', async () => {
    const user = userEvent.setup();
    const sim = upkeepShift();
    expect(runUntil(sim, current => current.alarms.some(alarm => alarm.station === 'transfer' && alarm.kind === 'warning'), SHIFT)).toBe(true);
    const opened = vi.fn();
    render(<MaintenancePanel sim={sim} onStation={opened} />);
    const reading = screen.getByRole('listitem', { name: 'Lobe pump, Bearing vibration: past its warning level; warning at 4.5, alarm at 5.6, limit 8.9' });
    expect(within(reading).getByRole('img', { name: 'Bearing vibration 4.8 mm/s: past its warning level; warning at 4.5, alarm at 5.6, limit 8.9' })).toBeInTheDocument();
    expect(reading).toHaveTextContent('Warning 4.5 · Alarm 5.6 · Limit 8.9 mm/s');
    expect(within(reading).getByRole('img', { name: 'Bearing vibration over its last 2 readings, from 3.8 to 4.8 mm/s' })).toBeInTheDocument();
    await user.click(within(reading).getByRole('button', { name: 'Lobe pump, Transfer pump' }));
    expect(opened).toHaveBeenCalledWith('transfer');
  });

  // Intent: requirement 3, readings that fall as a machine wears. The fill rate falls a point a drum from 100, so
  // the twentieth drum brings it to its alarm level of 80, the drum that also brings the seals due.
  it('shows a reading that falls toward trouble past its alarm level, and a task that is due with its work order', () => {
    const sim = upkeepShift();
    expect(runUntil(sim, current => current.stations.filler.cycles === 20, SHIFT)).toBe(true);
    render(<MaintenancePanel sim={sim} onStation={() => undefined} />);
    const reading = screen.getByRole('listitem', { name: 'Filling valve, Fill rate: past its alarm level; warning at 90, alarm at 80, limit 70' });
    expect(reading).toHaveTextContent('Falls toward trouble. Warning 90 · Alarm 80 · Limit 70 % of new');
    expect(reading).toHaveTextContent('80 % of new');
    const seals = sim.workOrders.find(order => order.kind === 'planned' && order.station === 'filler')!;
    expect(tableRows('Planned maintenance').find(row => row[0].startsWith('Change the valve seals'))).toEqual(['Change the valve seals · Filling valve', '20 cycles', '20 cycles', `Due: ${seals.id}`]);
  });

  // Intent: requirement 3, waiting for a spare part: the store reorders at its level and says when the delivery comes.
  // The seal change takes the only kit; two are ordered and take 30 minutes.
  it('says what is on order and when it arrives once a repair takes the last part', () => {
    const sim = upkeepShift();
    expect(runUntil(sim, current => current.workOrders.some(order => order.kind === 'planned' && order.station === 'filler'), SHIFT)).toBe(true);
    const target = { station: 'filler', workOrder: sim.workOrders.find(order => order.kind === 'planned' && order.station === 'filler')!.id };
    expect(perform(sim, 'cal', 'dispatch', target).ok).toBe(true);
    expect(runUntil(sim, current => current.stations.filler.status === 'planned-stop', SHIFT)).toBe(true);
    for (const step of ['lock', 'try-start', 'repair'] as const) expect(perform(sim, 'cal', step, target).ok).toBe(true);
    const minutes = 6 * 60 + Math.floor(sim.now / 60) + 30;
    const due = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    render(<MaintenancePanel sim={sim} onStation={() => undefined} />);
    expect(tableRows('Spare parts')[0]).toEqual(['Valve seal kit', '0', '1', `2, here at ${due}`]);
  });
});

describe('the shift log on screen', () => {
  // Intent: requirement 5, everything recorded with who and when in simulated time. The dip is at 100 s, 06:01; the
  // restart, its refusal and the acknowledgement at 400 s, 06:06.
  it('lists what people did with the time and the name, a refusal marked, and the plant’s own events apart', async () => {
    const user = userEvent.setup();
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(dip(sim).ok).toBe(true);
    advance(sim, 400);
    expect(perform(sim, 'cal', 'restart', { station: 'filler' }).ok).toBe(false);
    expect(perform(sim, 'ana', 'restart', { station: 'filler' }).ok).toBe(true);
    expect(perform(sim, 'ana', 'acknowledge', { station: 'filler', alarm: 'A-0001' }).ok).toBe(true);
    render(<ShiftLog sim={sim} />);
    const entries = () => within(screen.getByRole('list', { name: 'Log entries' })).getAllByRole('listitem').map(item => item.textContent);

    expect(screen.getByRole('radio', { name: 'What people did' })).toBeChecked();
    expect(entries()).toEqual([
      '06:06Ana Ruiz acknowledged A-0001: Drum filler stopped: its drive tripped on undervoltage.',
      '06:06Ana Ruiz restarted Drum filler.',
      '06:06Refused. Cal Reyes: a maintenance technician may not restart a station; ask an operator, team leader or shift supervisor.',
      '06:01Eli Stone started a drill: voltage dip, which stopped 2 stations.',
      '06:01Drill: Voltage dip: 2 stations stopped.',
    ]);
    expect(within(screen.getByRole('list', { name: 'Log entries' })).getAllByRole('listitem')[1].querySelector('strong')).toHaveTextContent('Ana Ruiz');

    await user.click(screen.getByRole('radio', { name: 'Alarms and stops' }));
    expect(entries()).toEqual([
      '06:06Drum filler: starved.',
      '06:01Drum labeller: tripped, waiting for a restart.',
      '06:01Drum filler: tripped, waiting for a restart.',
      '06:01low alarm: Drum labeller stopped: its drive tripped on undervoltage.',
      '06:01low alarm: Drum filler stopped: its drive tripped on undervoltage.',
    ]);

    await user.click(screen.getByRole('radio', { name: 'Repairs and stock' }));
    expect(screen.queryByRole('list', { name: 'Log entries' })).toBeNull();
    expect(screen.getByText('Nothing of this kind yet this shift.')).toBeInTheDocument();
  });
});

describe('downtime by cause on screen', () => {
  // Intent: THIS STEP, downtime counted by cause. The filler and the labeller stand tripped from 100 s to 400 s, 300 s
  // each: ten minutes of minor stops. Until the dip the filler and labeller waited 100 s each for lemonade and the
  // pump waited all 400 s: ten minutes starved.
  it('adds the stops up under their cause with the station that lost most, and says the waiting apart', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(dip(sim).ok).toBe(true);
    advance(sim, 400);
    render(<Figures sim={sim} />);
    const group = screen.getByRole('group', { name: 'Downtime by cause' });
    expect(within(group).getAllByRole('listitem').map(item => [item.querySelector('.plant-lost-name')!.textContent, item.querySelector('.plant-lost-value')!.textContent])).toEqual([
      ['Minor stops · most at Drum filler', '10 min'],
    ]);
    expect(within(group).getByText('Waiting, with nothing wrong at the station itself: starved 10 min of station time.')).toBeInTheDocument();
  });
});

describe('asking for help at a station', () => {
  const panel = (sim: Simulation, station: string, person: string, onAct: Act) => render(<StationPanel sim={sim} station={station} person={person} onAct={onAct} onClose={() => undefined} />);

  // Intent: requirement 5, the operator calls maintenance and holds a batch.
  it('lets an operator call maintenance to what looks wrong with what they saw, and hold the work with a reason', async () => {
    const user = userEvent.setup();
    const asked = vi.fn();
    panel(upkeepShift([]), 'transfer', 'ana', asked);
    const call = screen.getByRole('form', { name: 'Call maintenance' });
    expect(within(call).getByRole('button', { name: 'Call maintenance' })).toBeDisabled();
    await user.selectOptions(within(call).getByLabelText('What looks wrong'), 'Lobe pump: bearing worn out');
    await user.type(within(call).getByLabelText('What you saw'), 'It rattles on start');
    await user.click(within(call).getByRole('button', { name: 'Call maintenance' }));
    expect(asked).toHaveBeenCalledWith('call-maintenance', { station: 'transfer', equipment: 'pump', mode: 'bearing', reason: 'It rattles on start' });

    const hold = screen.getByRole('form', { name: 'Hold work' });
    await user.type(within(hold).getByLabelText('Why the work is held'), 'Looks cloudy');
    await user.click(within(hold).getByRole('button', { name: 'Hold the work for quality' }));
    expect(asked).toHaveBeenLastCalledWith('hold-work', { station: 'transfer', reason: 'Looks cloudy' });
  });

  // Intent: requirement 5, each role sees and does only its own part: a technician is not offered either, and a
  // quality inspector may hold work and not call maintenance.
  it('offers a technician neither, and a quality inspector only the hold', () => {
    const sim = upkeepShift([]);
    const { unmount } = panel(sim, 'transfer', 'cal', () => undefined);
    expect(screen.queryByRole('region', { name: 'Ask for help' })).toBeNull();
    unmount();
    panel(sim, 'transfer', 'ben', () => undefined);
    expect(screen.getByRole('form', { name: 'Hold work' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Call maintenance' })).toBeNull();
  });
});

describe('a work order offered to a technician', () => {
  // Intent: requirement 5, the technician takes the work order. Fault the soap plant showed: with two orders open, a
  // technician on the first was offered the second, and pressing it did nothing. The valve sticks, then the bearing
  // fails; Cal takes the valve's order.
  it('is theirs to take while they are free, and says which job holds them once they are on one', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'filler', equipment: 'valve', mode: 'stuck' }).ok).toBe(true);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'transfer', equipment: 'pump', mode: 'bearing' }).ok).toBe(true);
    const offer = () => {
      const step = pendingSteps(sim).find(candidate => candidate.action === 'dispatch' && candidate.target.workOrder === 'WO-0002')!;
      return render(<StepButtons sim={sim} person="cal" step={step} onAct={() => undefined} />);
    };
    const { unmount } = offer();
    expect(screen.getByRole('button', { name: 'Take WO-0002 at Transfer pump yourself' })).toBeEnabled();
    unmount();

    expect(perform(sim, 'cal', 'dispatch', { station: 'filler', workOrder: 'WO-0001' }).ok).toBe(true);
    offer();
    expect(screen.getByRole('button', { name: 'Take WO-0002 at Transfer pump yourself (you are on WO-0001)' })).toBeDisabled();
  });
});
