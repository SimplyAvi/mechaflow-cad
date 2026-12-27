/* The plant simulation screen: a shift in one plant, run by the person at the screen in one role while the simulated
 * crew plays the rest. The floor map shows every station and buffer; beside it, what is going on and the next step;
 * the side panels show what the role may see; the figures run along the bottom. */
import { useState } from 'react';
import { Pause, Play, RotateCcw, Users, X } from 'lucide-react';
import { workspaceHref, plantIdOf } from '../../precision/route';
import { plantById, plants } from '../plants';
import { personOf, roleNames, sees, type PanelId } from '../sim';
import { FloorMap } from './FloorMap';
import { Figures } from './Figures';
import { Guidance } from './Guidance';
import { AlarmList, Drills, HeldWork, PeopleList, WorkOrderList } from './Panels';
import { StationPanel } from './StationPanel';
import { SPEEDS, usePlant, type Speed } from './usePlant';
import { clockAt, span } from './words';
import './plant.css';

const SPEED_WORDS: Readonly<Record<Speed, string>> = { 1: 'Real time', 10: '10 times', 60: '1 min a second', 300: '5 min a second' };

type Tab = 'station' | 'alarms' | 'work-orders' | 'quality' | 'people' | 'drills';
const TAB_WORDS: Readonly<Record<Tab, string>> = {
  station: 'Station', alarms: 'Alarms', 'work-orders': 'Work orders', quality: 'Quality', people: 'People', drills: 'Drills',
};

export default function PlantView({ search = window.location.search }: { search?: string }) {
  const def = plantById(plantIdOf(search) ?? '') ?? plants[0];
  const plant = usePlant(def);
  const { sim } = plant;
  const me = personOf(sim, plant.person);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('alarms');
  const [intro, setIntro] = useState(true);

  const tabs = (['alarms', 'work-orders', 'quality', 'people', 'drills'] as const).filter(item => sees(me.role, item as PanelId));
  const shown: Tab = tab === 'station' && selected ? 'station' : tabs.includes(tab as typeof tabs[number]) ? tab : tabs[0] ?? 'people';
  const select = (station: string) => {
    setSelected(station);
    setTab('station');
  };
  const actAs = (person: string) => plant.setPerson(person);
  const active = sim.alarms.filter(alarm => alarm.active && !alarm.acknowledged).length;

  return <div className="plant-app">
    <header className="plant-header">
      <div className="plant-brand">
        <span className="plant-symbol" aria-hidden="true">M</span>
        <h1>MechaFlow <span>Plant simulation</span></h1>
      </div>
      <div className="plant-title">
        <strong>{def.name}</strong>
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
      <button type="button" className="plant-tool" onClick={() => { plant.restart(); setSelected(null); }}>
        <RotateCcw size={18} aria-hidden="true" /><span>Restart the shift</span>
      </button>
      <p className="plant-clock" aria-live="off">
        <strong>{clockAt(sim)}</strong>
        <span className="plant-muted">{span(sim.now)} into the {span(def.shiftSeconds)} shift</span>
      </p>
    </div>

    {intro && <aside className="plant-intro" aria-label="How this works">
      <ol>
        <li><strong>Run the shift.</strong> Press Play, or Run until something needs you.</li>
        <li><strong>Take your step.</strong> When something stops, your next step appears on the right; the crew does the rest.</li>
        <li><strong>Look closer.</strong> Click a station to see its robots, wear signals, safety cell and checks.</li>
      </ol>
      <button type="button" onClick={() => setIntro(false)} aria-label="Hide how this works"><X size={16} aria-hidden="true" /></button>
    </aside>}

    <main className="plant-main">
      <div className="plant-floor-area">
        <FloorMap sim={sim} role={me.role} selected={selected} onSelect={select} />
        {sees(me.role, 'figures') && <Figures sim={sim} />}
      </div>
      <div className="plant-side">
        <Guidance sim={sim} person={plant.person} crew={plant.crew} last={plant.last} onAct={plant.act} onActAs={actAs}
          onRunUntilNeeded={plant.runUntilNeeded} />
        <div className="plant-tabs" role="tablist" aria-label="Panels">
          {selected && <button type="button" role="tab" aria-selected={shown === 'station'} onClick={() => setTab('station')}>{TAB_WORDS.station}</button>}
          {tabs.map(item => <button key={item} type="button" role="tab" aria-selected={shown === item} onClick={() => setTab(item)}>
            {TAB_WORDS[item]}{item === 'alarms' && active ? ` (${active})` : ''}
          </button>)}
        </div>
        <div role="tabpanel" aria-label={TAB_WORDS[shown]} className="plant-tabpanel">
          {shown === 'station' && selected && <StationPanel sim={sim} station={selected} person={plant.person} onAct={plant.act}
            onClose={() => { setSelected(null); setTab('alarms'); }} />}
          {shown === 'alarms' && <AlarmList sim={sim} person={plant.person} onAct={plant.act} />}
          {shown === 'work-orders' && <WorkOrderList sim={sim} />}
          {shown === 'quality' && <HeldWork sim={sim} person={plant.person} onAct={plant.act} />}
          {shown === 'people' && <PeopleList sim={sim} person={plant.person} />}
          {shown === 'drills' && <Drills sim={sim} onAct={plant.act} />}
        </div>
      </div>
    </main>
  </div>;
}
