/* What the Quality and Safety panels show of a batch's tests, the fill weight chart, a code's trace, the emergency
 * stops, readings, permits, bypasses and spills on the dish soap plant, and what their buttons ask the plant layer to
 * do. Each role sees its own buttons and is told whom to ask for the rest (docs/dish-soap-plant.md, "People in the loop"). */
import { useState, type ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { advance, createSimulation, perform, ROLES, runUntil, type ActionId, type RoleId, type Simulation, type Target } from '../sim';
import { dishSoapPlant } from '../plants/dish-soap';
import { QualityPanel, SafetyPanel } from './Assurance';
import { Drills } from './Panels';
import { StationPanel } from './StationPanel';
import PlantView from './PlantView';

type Act = (action: ActionId, target: Target) => void;
const everyoneBut = (...roles: RoleId[]): RoleId[] => ROLES.filter(role => !roles.includes(role));

function Live({ sim, person, children }: { sim: Simulation; person: string; children: (onAct: Act) => ReactNode }) {
  const [, redraw] = useState(0);
  return <>{children((action, target) => {
    perform(sim, person, action, target);
    redraw(count => count + 1);
  })}</>;
}

/** The mixer's first batch is held at the transfer station from 11,200 s into the shift (seconds; seed 1 passes every test). */
const held = (): Simulation => {
  const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('quality') });
  advance(sim, 11200);
  return sim;
};
const quality = (sim: Simulation, person: string) => render(<Live sim={sim} person={person}>{onAct => <QualityPanel sim={sim} person={person} onAct={onAct} />}</Live>);
const safety = (sim: Simulation, person: string) => render(<Live sim={sim} person={person}>{onAct => <SafetyPanel sim={sim} person={person} onAct={onAct} />}</Live>);

describe('the quality panel', () => {
  // Intent: "batch hold, release ... so only a released batch reaches the filler": quality samples, enters the results
  // and releases from the screen, one step at a time, and the results show each test against its limits.
  it('lets quality sample a held batch, enter its results after the laboratory and release it', async () => {
    const user = userEvent.setup();
    const sim = held();
    quality(sim, 'hana');
    const batch = () => screen.getByRole('listitem', { name: 'Batch 0001' });
    expect(batch()).toHaveTextContent('Held: not sampled');
    expect(within(batch()).queryByRole('button', { name: 'Release the batch' })).toBeNull();
    await user.click(within(batch()).getByRole('button', { name: 'Draw a sample' }));
    expect(batch()).toHaveTextContent('In the laboratory');
    advance(sim, sim.now + 45 * 60);
    await user.click(within(batch()).getByRole('button', { name: 'Enter the results' }));
    expect(batch()).toHaveTextContent('Results in: waiting for a decision');
    const rows = within(batch()).getAllByRole('row').slice(1).map(row => [...row.querySelectorAll('th, td')].map(cell => cell.textContent));
    expect(rows.map(row => row[0])).toEqual(['Viscosity', 'pH, neat', 'Anionic active matter', 'Sodium chloride', 'Colour and fragrance against the standard', 'Microbial count']);
    expect(rows.every(row => row[3] === 'Pass')).toBe(true);
    await user.click(within(batch()).getByRole('button', { name: 'Release the batch' }));
    expect(batch()).toHaveTextContent(/Released by Hana Sato/);
  });

  // Intent: THIS STEP, results as a laboratory writes them: each to its test's places, so a pH of exactly 7 reads 7.0
  // and a salt content of 1.2 % reads 1.20 %.
  it('writes each result to its test\'s places, a trailing nought included', async () => {
    const user = userEvent.setup();
    const exact: Record<string, number> = { viscosity: 1000, ph: 7, active: 21, salt: 1.2, colour: 9, microbes: 20 };
    const batchPlan = dishSoapPlant.assurance!.batch!;
    const plant = { ...dishSoapPlant, assurance: { ...dishSoapPlant.assurance!, batch: { ...batchPlan, checks: batchPlan.checks.map(check => ({ ...check, mean: exact[check.id], sd: 0 })) } } };
    const sim = createSimulation(plant, { seed: 1, simulated: everyoneBut('quality') });
    advance(sim, 11200);
    quality(sim, 'hana');
    const batch = () => screen.getByRole('listitem', { name: 'Batch 0001' });
    await user.click(within(batch()).getByRole('button', { name: 'Draw a sample' }));
    advance(sim, sim.now + 45 * 60);
    await user.click(within(batch()).getByRole('button', { name: 'Enter the results' }));
    const results = within(batch()).getAllByRole('row').slice(1).map(row => row.querySelectorAll('td')[0].textContent!.trim());
    expect(results).toEqual(['1000 mPa·s', '7.0', '21.0 %', '1.20 %', '9.0 of 10', '20 CFU/g']);
  });

  // Intent: requirement "each role sees and does only its own part": an operator sees the held batch and is told whom
  // to ask, and has no button to decide it.
  it('shows an operator the batch and whom to ask, with no button to test or decide it', () => {
    const sim = held();
    quality(sim, 'ines');
    const batch = screen.getByRole('listitem', { name: 'Batch 0001' });
    expect(within(batch).queryByRole('button')).toBeNull();
    expect(batch).toHaveTextContent('Only quality tests and decides a batch. Ask a quality inspector.');
  });

  // Intent: "lot and date coding, with traceability from a bottle to its batch and raw material lots".
  it('traces a printed code to its batch, its deliveries and its pallets, and says when no bottle has it', async () => {
    const user = userEvent.setup();
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: [...ROLES] });
    advance(sim, 12 * 3600);
    quality(sim, 'hana');
    await user.type(screen.getByLabelText('Code on the bottle'), 'L0003 2027-01-04 BB 2030-01-04');
    await user.click(screen.getByRole('button', { name: 'Trace' }));
    const trace = screen.getByRole('status');
    expect(trace).toHaveTextContent('comes from Batch 0003');
    expect(trace).toHaveTextContent('Tested and released');
    expect(trace).toHaveTextContent(/SLES 70% paste \d+ \(1200 kg\)/);
    await user.clear(screen.getByLabelText('Code on the bottle'));
    await user.type(screen.getByLabelText('Code on the bottle'), 'L9999');
    await user.click(screen.getByRole('button', { name: 'Trace' }));
    expect(screen.getByRole('status')).toHaveTextContent('No bottle carries L9999.');
  });

  // Intent: "a fill weight control chart with run rules": the chart names its target and says the rule that broke.
  it('draws the fill weight chart with its centre line and says no rule is broken on a centred process', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: [...ROLES] });
    advance(sim, 3600);
    quality(sim, 'hana');
    const chart = screen.getByRole('img', { name: /^Fill weight/ });
    expect(within(chart as unknown as HTMLElement).getByText('520 g')).toBeInTheDocument();
    expect(screen.getByText(/^Last subgroup/)).toHaveTextContent('No rule broken.');
  });

  // Intent: THIS STEP, a chart a newcomer can read. A fill that drifts 6 g an hour soon breaks a run rule, and the
  // panel names the rule in words, not by the program's name for it.
  it('names a broken run rule in words', () => {
    const drifting = { ...dishSoapPlant, assurance: { ...dishSoapPlant.assurance!, chart: { ...dishSoapPlant.assurance!.chart!, driftPerHour: 6 } } };
    const sim = createSimulation(drifting, { seed: 1, simulated: [...ROLES] });
    expect(runUntil(sim, current => (current.quality.chart.at(-1)?.broke.length ?? 0) > 0, 6 * 3600)).toBe(true);
    quality(sim, 'hana');
    const said = screen.getByText(/^Last subgroup/).textContent!;
    expect(said).toMatch(/Broke the rule of (one mean|two of three|four of five|eight means)/);
    expect(said).not.toMatch(/beyond-3|two-of-three|four-of-five|eight-one-side/);
  });
});

describe('the safety panel', () => {
  // Intent: "emergency stops ... that need a person to reset and then restart": an operator presses it, resets it, and
  // the stations wait for a restart; an administrator is told whom to ask.
  it('lets a floor role press and reset an emergency stop, and tells an administrator whom to ask', async () => {
    const user = userEvent.setup();
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator', 'admin') });
    advance(sim, 3000);
    const view = safety(sim, 'kofi');
    const zone = () => screen.getByRole('listitem', { name: 'Packaging line L-401' });
    await user.click(within(zone()).getByRole('button', { name: 'Press the emergency stop' }));
    expect(zone()).toHaveTextContent('pressed by Kofi Mensah');
    await user.click(within(zone()).getByRole('button', { name: 'Reset Packaging line L-401' }));
    expect(sim.stations.filler.status).toBe('safety-stop');
    expect(zone()).toHaveTextContent('ready');
    view.unmount();
    perform(sim, 'kofi', 'emergency-stop', { station: 'palletiser' });
    safety(sim, 'noor');
    expect(within(screen.getByRole('listitem', { name: 'Palletising cell PZ-413' })).queryByRole('button')).toBeNull();
    expect(screen.getByRole('listitem', { name: 'Palletising cell PZ-413' })).toHaveTextContent('Ask an operator, team leader or maintenance technician.');
  });

  // Intent: "interlock bypass approved by a supervisor": an operator asks with a reason, the permit names the reason, and
  // only the supervisor sees Sign; Close ends the bypass.
  it('lets an operator ask for a bypass, a supervisor sign it and close it, with the reason shown', async () => {
    const user = userEvent.setup();
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator', 'supervisor') });
    advance(sim, 3000);
    const view = safety(sim, 'kofi');
    await user.selectOptions(screen.getByLabelText('Cell'), screen.getByRole('option', { name: /filler/i }));
    await user.type(screen.getByLabelText('Reason'), 'clear a label jam');
    await user.click(screen.getByRole('button', { name: 'Ask for the bypass' }));
    const permit = () => screen.getByRole('listitem', { name: 'P-001' });
    expect(permit()).toHaveTextContent('Interlock bypass');
    expect(permit()).toHaveTextContent('Why: clear a label jam, for 10 minutes once signed.');
    expect(within(permit()).queryByRole('button', { name: 'Sign P-001' })).toBeNull();
    expect(sim.stations.filler.bypass).toBeNull();
    view.unmount();
    safety(sim, 'owen');
    expect(screen.queryByRole('button', { name: 'Ask for the bypass' })).toBeNull();
    await user.click(within(permit()).getByRole('button', { name: 'Sign P-001' }));
    expect(sim.stations.filler.bypass).toMatchObject({ permit: 'P-001', by: 'owen' });
    expect(permit()).toHaveTextContent('signed by Owen Clarke');
    await user.click(within(permit()).getByRole('button', { name: 'Close P-001' }));
    expect(sim.stations.filler.bypass).toBeNull();
    expect(screen.queryByRole('listitem', { name: 'P-001' })).toBeNull();
  });

  // Intent: "chemical hazards ... high-high trips": a tripped reactor shows its reading at the limit and says it
  // waits for a restart.
  it('shows a reading that tripped, and that its station waits for a restart', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator', 'engineer') });
    advance(sim, 900);
    perform(sim, 'lucia', 'inject-fault', { station: 'reactor', reading: 'tt-311b' });
    while (sim.stations.reactor.status !== 'tripped' && sim.now < 4 * 3600) advance(sim, sim.now + 30);
    safety(sim, 'ines');
    const readings = screen.getByRole('region', { name: 'Readings with a trip' });
    expect(readings).toHaveTextContent(/R-311 temperature at R-311 premix reactor: 40\.\d °C · at its trip limit · high 35, trips at 40 · tripped: waits for a restart/);
  });

  // Intent: "permits (confined space, hot work)": the supervisor signs a permit maintenance asked for, and it closes.
  it('lists a confined space permit, lets the supervisor sign it, and keeps it open while the repair is not finished', async () => {
    const user = userEvent.setup();
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator', 'engineer', 'supervisor', 'maintenance') });
    advance(sim, 1000);
    perform(sim, 'lucia', 'inject-fault', { station: 'reactor', equipment: 'a-311', mode: 'agitator-motor-overload' });
    perform(sim, 'owen', 'dispatch', { station: 'reactor', workOrder: 'WO-0001', technician: 'marta' });
    advance(sim, sim.now + 1800);
    perform(sim, 'marta', 'wear-ppe', { station: 'reactor' });
    perform(sim, 'marta', 'request-permit', { station: 'reactor', workOrder: 'WO-0001' });
    const view = safety(sim, 'ines');
    expect(screen.getByRole('listitem', { name: 'P-001' })).toHaveTextContent('waiting for a signature');
    expect(within(screen.getByRole('listitem', { name: 'P-001' })).queryByRole('button')).toBeNull();
    view.unmount();
    safety(sim, 'owen');
    await user.click(screen.getByRole('button', { name: 'Sign P-001' }));
    expect(screen.getByRole('listitem', { name: 'P-001' })).toHaveTextContent('signed by Owen Clarke');
    expect(sim.safety.permits[0].issuedBy).toBe('owen');
    await user.click(screen.getByRole('button', { name: 'Close P-001' }));
    expect(screen.getByRole('listitem', { name: 'P-001' })).toBeInTheDocument();
    expect(sim.safety.permits[0].closedAt).toBeNull();
  });

  // Intent: "spill response" with protective equipment: the spill shows, and cleaning it needs the equipment first.
  it('lists a spill and cleans it up once the person has put on protective equipment at the station', async () => {
    const user = userEvent.setup();
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator', 'engineer') });
    advance(sim, 1000);
    perform(sim, 'lucia', 'inject-fault', { station: 'unload-caustic', tank: 'tk-113' });
    const panel = render(<Live sim={sim} person="ines">{onAct => <>
      <StationPanel sim={sim} station="unload-caustic" person="ines" onAct={onAct} onClose={() => undefined} />
      <SafetyPanel sim={sim} person="ines" onAct={onAct} />
    </>}</Live>);
    expect(screen.getByRole('region', { name: 'Spills' })).toHaveTextContent('SP-01 · 200 kg from TK-113');
    await user.click(screen.getByRole('button', { name: 'Clean up SP-01' }));
    expect(screen.getByRole('region', { name: 'Spills' })).toHaveTextContent('SP-01');
    await user.click(screen.getByRole('button', { name: 'Put on protective equipment' }));
    expect(screen.getByText(/^You are wearing nitrile gloves/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clean up SP-01' }));
    expect(screen.queryByRole('region', { name: 'Spills' })).toBeNull();
    panel.unmount();
  });
});

describe('stops and drills on the plant screen', () => {
  // Intent: "emergency stops": any station of a zone has the button, through its zone; a station of no zone has none.
  it('puts the emergency stop on a station panel of its zone, and none on the reactor', async () => {
    const user = userEvent.setup();
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator') });
    advance(sim, 3000);
    const open = (station: string) => render(<Live sim={sim} person="kofi">{onAct => <StationPanel sim={sim} station={station} person="kofi" onAct={onAct} onClose={() => undefined} />}</Live>);
    const first = open('labeller');
    await user.click(screen.getByRole('button', { name: 'Emergency stop: Packaging line L-401' }));
    expect(sim.safety.pressed['line-l401']).toMatchObject({ by: 'kofi' });
    expect(screen.queryByRole('button', { name: /^Emergency stop/ })).toBeNull();
    first.unmount();
    open('reactor');
    expect(screen.queryByRole('button', { name: /^Emergency stop/ })).toBeNull();
  });

  // Intent: "high-high trips" and "spill response" are practised from Drills: a reading upset and a spill are on offer.
  it('offers a reading upset and a spill as drills, and starts them', async () => {
    const user = userEvent.setup();
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('engineer') });
    advance(sim, 1000);
    render(<Live sim={sim} person="lucia">{onAct => <Drills sim={sim} onAct={onAct} />}</Live>);
    expect(screen.getByRole('option', { name: /loss of cooling while the acid is dosed/i })).toHaveTextContent('R-311 premix reactor: loss of cooling while the acid is dosed, pushing R-311 temperature up');
    await user.selectOptions(screen.getByLabelText('Safety drill'), screen.getByRole('option', { name: /loss of cooling while the acid is dosed/i }));
    await user.click(screen.getByRole('button', { name: 'Start the safety drill' }));
    expect(sim.safety.upsets['reactor/tt-311b']).toBeDefined();
    await user.selectOptions(screen.getByLabelText('Safety drill'), screen.getByRole('option', { name: /a spill from TK-113/ }));
    await user.click(screen.getByRole('button', { name: 'Start the safety drill' }));
    expect(sim.safety.spills).toMatchObject([{ tank: 'tk-113', cleanedAt: null }]);
  });

  // Intent: work held at a station that keeps no batch record stays listed on the Quality tab beside the batches, with
  // the latest rejects.
  it('lists held work at other stations on the Quality tab beside the batches', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: [...ROLES] });
    advance(sim, 10600);
    expect(perform(sim, 'hana', 'hold-work', { station: 'transfer', reason: 'check the filter' }).ok).toBe(true);
    quality(sim, 'hana');
    expect(screen.getByRole('button', { name: 'Test and release' }).closest('li')).toHaveTextContent(/^P-322 transfer to holding holds its last soap in holding until the laboratory checks its viscosity, pH, active matter, colour and fragrance\./);
    expect(screen.getByRole('heading', { name: 'Latest rejects' })).toBeInTheDocument();
  });
});

describe('the plant screen of the soap plant', () => {
  // Intent: "each role sees and does only its own part": the Safety tab shows to floor roles and the supervisor, not to
  // an administrator, and only to a plant that gives quality and safety data.
  it('shows the Safety tab to the floor and the supervisor but not to the administrator', async () => {
    const user = userEvent.setup();
    render(<PlantView search="?workspace=plant&plant=dish-soap" />);
    const tabsFor = async (person: string): Promise<Array<string | null>> => {
      await user.selectOptions(screen.getByLabelText('Acting as'), person);
      return within(screen.getByRole('tablist')).getAllByRole('tab').map(tab => tab.textContent);
    };
    expect(await tabsFor('Inés Duarte, operator')).toContain('Safety');
    expect(await tabsFor('Owen Clarke, shift supervisor')).toContain('Safety');
    expect(await tabsFor('Noor Haddad, administrator')).toEqual(['People']);
  });
});
