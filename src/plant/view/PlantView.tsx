/* The plant simulation screen: a shift in one plant, run by the person at the screen in one role while the simulated
 * crew plays the rest. A plant that gives a process flow drawing opens on it, every machine with its stack light, and
 * has the station map of every station and buffer behind a switch; a plant without one shows the station map. Beside
 * the drawing: what is going on and the next step, then the panels for a machine's data sheet, a station and what the
 * role may see. The figures run along the bottom, and a role that runs the shift has the overview of it beside the
 * drawings. */
import { useState } from 'react';
import { Pause, Play, RotateCcw, Users, X } from 'lucide-react';
import { workspaceHref, plantIdOf } from '../../precision/route';
import { plantById, plants } from '../plants';
import { alarmFigures, personOf, roleNames, sees, type PanelId } from '../sim';
import { Figures } from './Figures';
import { Guidance } from './Guidance';
import { MachineSheet } from './MachineSheet';
import { QualityPanel, SafetyPanel } from './Assurance';
import { AlarmList, Drills, HeldWork, PeopleList, WorkOrderList } from './Panels';
import { Overview } from './Overview';
import { drawingsFor, PlantDrawing, type Drawing } from './PlantDrawing';
import { PlantPicker } from './PlantPicker';
import { SeedField } from './SeedField';
import { StationPanel } from './StationPanel';
import { Strip, Waiting } from './Strip';
import { ShiftTimeline } from './ShiftTimeline';
import { SPEEDS, usePlant, type Speed } from './usePlant';
import { MaintenancePanel, ShiftLog } from './Upkeep';
import { clockAt, span } from './words';
import './plant.css';

const SPEED_WORDS: Readonly<Record<Speed, string>> = { 1: 'Real time', 10: '10 times', 60: '1 min a second', 300: '5 min a second' };

type Tab = 'station' | 'machine' | 'alarms' | 'work-orders' | 'maintenance' | 'quality' | 'safety' | 'people' | 'drills' | 'log';
const TAB_WORDS: Readonly<Record<Tab, string>> = {
  station: 'Station', machine: 'Machine', alarms: 'Alarms', 'work-orders': 'Work orders', maintenance: 'Maintenance', quality: 'Quality', safety: 'Safety', people: 'People',
  drills: 'Drills', log: 'Shift log',
};

export default function PlantView({ search = window.location.search }: { search?: string }) {
  const def = plantById(plantIdOf(search) ?? '') ?? plants[0];
  const plant = usePlant(def);
  const { sim } = plant;
  const me = personOf(sim, plant.person);
  const [selected, setSelected] = useState<string | null>(null);
  const [machine, setMachine] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('alarms');
  const [intro, setIntro] = useState(true);
  const [wanted, setDrawing] = useState<Drawing | null>(null);

  const tabs = (['alarms', 'work-orders', 'maintenance', 'quality', 'safety', 'people', 'drills', 'log'] as const).filter(item => sees(me.role, item as PanelId) && (item !== 'safety' || sim.def.assurance));
  const shown: Tab = tab === 'station' && selected ? 'station' : tab === 'machine' && machine ? 'machine'
    : tabs.includes(tab as typeof tabs[number]) ? tab : tabs[0] ?? 'people';
  const select = (station: string) => {
    setSelected(station);
    setTab('station');
  };
  const open = (symbol: string) => {
    setMachine(symbol);
    setTab('machine');
  };
  const actAs = (person: string) => plant.setPerson(person);
  // A role that may not read the overview falls back to the plant's first drawing when the person acting changes.
  const drawings = drawingsFor(sim, sees(me.role, 'overview'));
  const drawing = wanted && drawings.includes(wanted) ? wanted : drawings[0];
  const active = alarmFigures(sim).unacknowledged;

  return <div className="plant-app">
    <header className="plant-header">
      <div className="plant-brand">
        <span className="plant-symbol" aria-hidden="true">M</span>
        <h1>MechaFlow <span>Plant simulation</span></h1>
      </div>
      <div className="plant-title">
        <PlantPicker plants={plants} open={def.id} />
        <span className="plant-muted">{def.summary}</span>
      </div>
      <label className="plant-acting">
        <span>Acting as</span>
        <select value={plant.person} onChange={event => actAs(event.target.value)}>
          {def.people.map(person => <option key={person.id} value={person.id}>{person.name}, {roleNames[person.role].toLowerCase()}</option>)}
        </select>
      </label>
      <a href={workspaceHref(window.location)}>3D workspace</a>
    </header>

    <div className="plant-ribbon" role="toolbar" aria-label="Shift">
      <button type="button" className="plant-tool" aria-pressed={plant.playing} disabled={plant.shiftOver} onClick={() => plant.setPlaying(!plant.playing)}>
        {plant.playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}<span>{plant.playing ? 'Pause' : 'Play'}</span>
      </button>
      <div className="plant-speed" role="radiogroup" aria-label="Speed">
        {SPEEDS.map(speed => <button key={speed} type="button" role="radio" aria-checked={plant.speed === speed} onClick={() => plant.setSpeed(speed)}>{SPEED_WORDS[speed]}</button>)}
      </div>
      <button type="button" className="plant-tool" aria-pressed={plant.crew} onClick={() => plant.setCrew(!plant.crew)}
        title={plant.crew ? 'The simulated crew takes every step your role may not' : 'Every step waits for a person: act as each one in turn'}>
        <Users size={18} aria-hidden="true" /><span>Simulated crew {plant.crew ? 'on' : 'off'}</span>
      </button>
      <button type="button" className="plant-tool" onClick={() => { plant.restart(); unpick(); }}>
        <RotateCcw size={18} aria-hidden="true" /><span>Restart the shift</span>
      </button>
      <SeedField seed={plant.seed} onRestart={seed => { plant.restart(seed); setSelected(null); }} />
      <p className="plant-clock" aria-live="off">
        <strong>{clockAt(sim)}</strong>
        <span className="plant-muted">{span(sim.now)} into the {span(def.shiftSeconds)} shift</span>
      </p>
    </div>

    {intro && <aside className="plant-intro" aria-label="How this works">
      <div className="plant-intro-words">
        <p>This screen runs one simulated shift in the plant, so you can watch it work, fail and be put right. Nothing here moves a real machine.</p>
        <ol>
          <li><strong>Run the shift.</strong> Press Play, or Run until something needs you.</li>
          <li><strong>Take your step.</strong> When something stops, your next step appears on the right; the crew does the rest.</li>
          <li><strong>Look closer.</strong> {def.flowsheet
            ? 'Click a machine on the drawing for its data sheet and its station.'
            : 'Click a station to see its robots, wear signals, safety cell and checks.'}</li>
        </ol>
      </div>
      <button type="button" onClick={() => setIntro(false)} aria-label="Hide how this works"><X size={16} aria-hidden="true" /></button>
    </aside>}

    <main className="plant-main">
      <div className="plant-floor-area">
        <PlantDrawing sim={sim} role={me.role} playing={plant.playing} station={selected} machine={machine} onStation={select} onMachine={open}
          drawing={drawing} drawings={drawings} onDrawing={setDrawing}
          overview={<Overview sim={sim} onStation={select} onPanel={setTab} panels={tabs} />} />
        {sees(me.role, 'figures') && drawing !== 'overview' && <Figures sim={sim} />}
      </div>
      <div className="plant-side">
        <Guidance sim={sim} person={plant.person} crew={plant.crew} last={plant.last} onAct={plant.act} onActAs={actAs}
          onRunUntilNeeded={plant.runUntilNeeded} />
        <div className="plant-tabs" role="tablist" aria-label="Panels">
          {machine && <button type="button" role="tab" aria-selected={shown === 'machine'} onClick={() => setTab('machine')}>{TAB_WORDS.machine}</button>}
          {selected && <button type="button" role="tab" aria-selected={shown === 'station'} onClick={() => setTab('station')}>{TAB_WORDS.station}</button>}
          {tabs.map(item => <button key={item} type="button" role="tab" aria-selected={shown === item} onClick={() => setTab(item)}>
            {TAB_WORDS[item]}{item === 'alarms' && active ? ` (${active})` : ''}
          </button>)}
        </div>
        <div role="tabpanel" aria-label={TAB_WORDS[shown]} className="plant-tabpanel">
          {shown === 'station' && selected && <StationPanel sim={sim} station={selected} person={plant.person} onAct={plant.act}
            onClose={() => { setSelected(null); setTab('alarms'); }} />}
          {shown === 'machine' && machine && <MachineSheet sim={sim} symbol={machine} onStation={select}
            onClose={() => { setMachine(null); setTab('alarms'); }} />}
          {shown === 'alarms' && <AlarmList sim={sim} person={plant.person} onAct={plant.act} />}
          {shown === 'work-orders' && <WorkOrderList sim={sim} />}
          {shown === 'maintenance' && <MaintenancePanel sim={sim} onStation={select} />}
          {shown === 'log' && <ShiftLog sim={sim} />}
          {shown === 'quality' && (sim.def.assurance ? <QualityPanel sim={sim} person={plant.person} onAct={plant.act} /> : <HeldWork sim={sim} person={plant.person} onAct={plant.act} />)}
          {shown === 'safety' && <SafetyPanel sim={sim} person={plant.person} onAct={plant.act} />}
          {shown === 'people' && <PeopleList sim={sim} person={plant.person} />}
          {shown === 'drills' && <Drills sim={sim} onAct={plant.act} />}
        </div>
      </div>
    </main>
  </div>;
}
