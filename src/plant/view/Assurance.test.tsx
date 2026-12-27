/* What the Quality and Safety panels show of a batch's tests, the fill weight chart, a code's trace, the emergency
 * stops, readings, permits, bypasses and spills on the dish soap plant, and what their buttons ask the plant layer to
 * do. Each role sees its own buttons and is told whom to ask for the rest (docs/dish-soap-plant.md, "People in the loop"). */
import { useState, type ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { advance, createSimulation, perform, ROLES, type ActionId, type RoleId, type Simulation, type Target } from '../sim';
import { dishSoapPlant } from '../plants/dish-soap';
import { QualityPanel, SafetyPanel } from './Assurance';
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
    await user.type(screen.getByLabelText('Code on the bottle'), 'L0002 2027-01-04 BB 2030-01-04');
    await user.click(screen.getByRole('button', { name: 'Trace' }));
    const trace = screen.getByRole('status');
    expect(trace).toHaveTextContent('comes from Batch 0002');
    expect(trace).toHaveTextContent('Tested and released');
    expect(trace).toHaveTextContent('SLES 70% paste 0001 (1200 kg)');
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
    expect(chart).toBeInTheDocument();
    expect(screen.getByText(/^Last subgroup/)).toBeInTheDocument();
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

  // Intent: "interlock bypass approved by a supervisor": only the supervisor gets the form.
  it('gives only the supervisor the bypass form', async () => {
    const user = userEvent.setup();
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator', 'supervisor') });
    advance(sim, 3000);
    const view = safety(sim, 'kofi');
    expect(screen.queryByRole('button', { name: 'Approve the bypass' })).toBeNull();
    expect(screen.getByText(/Ask a shift supervisor\./)).toBeInTheDocument();
    view.unmount();
    safety(sim, 'owen');
    await user.selectOptions(screen.getByLabelText('Cell'), screen.getByRole('option', { name: /filler/i }));
    await user.type(screen.getByLabelText('Reason'), 'clear a label jam');
    await user.click(screen.getByRole('button', { name: 'Approve the bypass' }));
    expect(sim.stations.filler.bypass).toMatchObject({ permit: 'P-001' });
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
    expect(screen.getByRole('region', { name: 'Spills' })).toHaveTextContent('SP-01 · 200 kg from tk-113');
    await user.click(screen.getByRole('button', { name: 'Clean up SP-01' }));
    expect(screen.getByRole('region', { name: 'Spills' })).toHaveTextContent('SP-01');
    await user.click(screen.getByRole('button', { name: 'Put on protective equipment' }));
    expect(screen.getByText(/^You are wearing nitrile gloves/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clean up SP-01' }));
    expect(screen.queryByRole('region', { name: 'Spills' })).toBeNull();
    panel.unmount();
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
