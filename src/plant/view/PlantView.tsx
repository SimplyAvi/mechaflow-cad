/* The plant simulation screen: a shift in one plant, run by the person at the screen in one role while the simulated
 * crew plays the rest. A strip across the top says what the view is for, what is going on and the next step. On the
 * left is the plant's drawing: its process flow where the plant gives one, with the station map and its key behind a
 * switch, and the overview of the shift for a role that runs it. On the station map a picked station opens two levels
 * under the plant: its shop's line, and its cell. Beside it: the steps waiting for someone else, the alarms, the shift
 * so far, and the panels for a machine's data sheet, a station and what the role may see. */
import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Users } from 'lucide-react';
import { workspaceHref, plantIdOf } from '../../precision/route';
import { plantById, plants } from '../plants';
import { personOf, roleNames, sees, type PanelId } from '../sim';
import { CellLevel } from './CellLevel';
import { Figures } from './Figures';
import { LevelBar, type Level } from './LevelBar';
import { MachineSheet } from './MachineSheet';
import { QualityPanel, SafetyPanel } from './Assurance';
import { AlarmList, Drills, HeldWork, PeopleList, WorkOrderList } from './Panels';
import { Overview } from './Overview';
import { drawingsFor, PlantDrawing, type Drawing } from './PlantDrawing';
import { PlantPicker } from './PlantPicker';
import { SeedField } from './SeedField';
import { ShopLevel } from './ShopLevel';
import { StationPanel } from './StationPanel';
import { Strip, Waiting } from './Strip';
import { ShiftTimeline } from './ShiftTimeline';
import { SPEEDS, usePlant, type Speed } from './usePlant';
import { MaintenancePanel, ShiftLog } from './Upkeep';
import { clockAt, span } from './words';
import './plant.css';

const SPEED_WORDS: Readonly<Record<Speed, string>> = { 1: 'Real time', 10: '10 times', 60: '1 min a second', 300: '5 min a second' };

export type Tab = 'station' | 'machine' | 'work-orders' | 'maintenance' | 'quality' | 'safety' | 'people' | 'drills' | 'log';
const TAB_WORDS: Readonly<Record<Tab, string>> = {
  station: 'Station', machine: 'Machine', 'work-orders': 'Work orders', maintenance: 'Maintenance', quality: 'Quality', safety: 'Safety', people: 'People',
  drills: 'Drills', log: 'Shift log',
};

export default function PlantView({ search = window.location.search }: { search?: string }) {
  const def = plantById(plantIdOf(search) ?? '') ?? plants[0];
  const plant = usePlant(def);
  const { sim } = plant;
  const me = personOf(sim, plant.person);
  const [selected, setSelected] = useState<string | null>(null);
  const [machine, setMachine] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('quality');
  const [wanted, setDrawing] = useState<Drawing | null>(null);
  const [level, setLevel] = useState<Level>('plant');
  const panels = useRef<HTMLDivElement>(null);
  const alarms = useRef<HTMLDivElement>(null);
  const floorArea = useRef<HTMLDivElement>(null);

  const tabs = (['work-orders', 'maintenance', 'quality', 'safety', 'people', 'drills', 'log'] as const).filter(item => sees(me.role, item as PanelId) && (item !== 'safety' || sim.def.assurance));
  const shown: Tab | null = tab === 'station' && selected ? 'station' : tab === 'machine' && machine ? 'machine'
    : tabs.includes(tab as typeof tabs[number]) ? tab : tabs[0] ?? null;
  // The panels sit under the alarms and figures, so a station or machine picked on the drawing, or a panel opened
  // from the overview, is brought into view. A station picked on a shop's line opens its cell instead, and where the
  // page scrolls as one column the faceplate sits below it, so that pick leaves the page where it is.
  const [reveals, setReveals] = useState(0);
  useEffect(() => {
    if (reveals) panels.current?.scrollIntoView?.({ block: 'start' });
  }, [reveals]);
  const reveal = () => setReveals(count => count + 1);
  const select = (station: string) => {
    setSelected(station);
    setTab('station');
    reveal();
  };
  const open = (symbol: string) => {
    setMachine(symbol);
    setTab('machine');
    reveal();
  };
  const openCell = (station: string) => {
    setSelected(station);
    setTab('station');
    setLevel('cell');
  };
  const unpick = () => {
    setSelected(null);
    setLevel('plant');
  };
  const show = (panel: Tab | 'alarms') => {
    if (panel === 'alarms') return alarms.current?.scrollIntoView?.({ block: 'start' });
    setTab(panel);
    reveal();
  };
  const actAs = (person: string) => plant.setPerson(person);
  // A role that may not read the overview falls back to the plant's first drawing when the person acting changes.
  const drawings = drawingsFor(sim, sees(me.role, 'overview'));
  const drawing = wanted && drawings.includes(wanted) ? wanted : drawings[0];
  // The shop and the cell are those of the picked station on the station map, so with none picked, or on another
  // drawing, only the plant is open.
  const picked = selected ? def.stations.find(station => station.id === selected) : undefined;
  const at: Level = picked && drawing === 'map' ? level : 'plant';
  // A level opens at its top, wherever the one before it was scrolled to.
  useEffect(() => {
    floorArea.current?.scrollTo?.(0, 0);
  }, [at]);
  const restart = (seed?: number) => {
    plant.restart(seed);
    unpick();
  };

  return <div className="plant-app">
    <header className="plant-header">
      <div className="plant-brand">
        <span className="plant-symbol" aria-hidden="true">M</span>
        <h1>MechaFlow <span>Plant simulation</span></h1>
      </div>
      <div className="plant-title">
        <div className="plant-title-row"><PlantPicker plants={plants} open={def.id} /><span className="plant-badge">Simulation only</span></div>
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
      <button type="button" className="plant-tool" onClick={() => restart()}>
        <RotateCcw size={18} aria-hidden="true" /><span>Restart the shift</span>
      </button>
      <SeedField seed={plant.seed} onRestart={restart} />
      <p className="plant-clock" aria-live="off">
        <strong>{clockAt(sim)}</strong>
        <span className="plant-muted">{span(sim.now)} into the {span(def.shiftSeconds)} shift</span>
      </p>
    </div>

    {drawing === 'map' && <LevelBar sim={sim} level={at} station={selected} onLevel={setLevel} />}

    <Strip sim={sim} person={plant.person} crew={plant.crew} last={plant.last} onAct={plant.act} onRunUntilNeeded={plant.runUntilNeeded} level={at} />

    <main className="plant-main">
      <div className="plant-floor-area" ref={floorArea}>
        <PlantDrawing sim={sim} role={me.role} playing={plant.playing} station={selected} machine={machine} onStation={select} onMachine={open}
          drawing={drawing} drawings={drawings} onDrawing={setDrawing}
          under={at === 'plant' || !picked ? undefined : <>
            {/* Over a cell its shop's line follows it, for where the stop sits and how it spreads. */}
            {at === 'cell' && <CellLevel sim={sim} station={picked.id} person={plant.person} onAct={plant.act} />}
            <ShopLevel sim={sim} role={me.role} area={picked.area} selected={selected} onSelect={openCell} compact={at === 'cell'} />
          </>}
          overview={<Overview sim={sim} person={plant.person} onAct={plant.act} onStation={select} onPanel={show} panels={[...(sees(me.role, 'alarms') ? ['alarms' as const] : []), ...tabs]} />} />
      </div>
      <div className="plant-side">
        <Waiting sim={sim} person={plant.person} onActAs={actAs} />
        {sees(me.role, 'alarms') && <div ref={alarms}><AlarmList sim={sim} person={plant.person} onAct={plant.act} /></div>}
        {sees(me.role, 'figures') && drawing !== 'overview' && <Figures sim={sim} />}
        {shown && <div className="plant-panels" ref={panels}>
          <div className="plant-tabs" role="tablist" aria-label="Panels">
            {machine && <button type="button" role="tab" aria-selected={shown === 'machine'} onClick={() => setTab('machine')}>{TAB_WORDS.machine}</button>}
            {selected && <button type="button" role="tab" aria-selected={shown === 'station'} onClick={() => setTab('station')}>{TAB_WORDS.station}</button>}
            {tabs.map(item => <button key={item} type="button" role="tab" aria-selected={shown === item} onClick={() => setTab(item)}>{TAB_WORDS[item]}</button>)}
          </div>
          <div role="tabpanel" aria-label={TAB_WORDS[shown]} className="plant-tabpanel">
            {/* Keyed by station, so what was picked or typed in a form at one station never carries to the next. */}
            {shown === 'station' && selected && <StationPanel key={selected} sim={sim} station={selected} person={plant.person} onAct={plant.act}
              onClose={() => { unpick(); setTab('quality'); }} />}
            {shown === 'machine' && machine && <MachineSheet sim={sim} symbol={machine} onStation={select}
              onClose={() => { setMachine(null); setTab('quality'); }} />}
            {shown === 'work-orders' && <WorkOrderList sim={sim} />}
            {shown === 'maintenance' && <MaintenancePanel sim={sim} onStation={select} />}
            {shown === 'log' && <ShiftLog sim={sim} />}
            {shown === 'quality' && (sim.def.assurance ? <QualityPanel sim={sim} person={plant.person} onAct={plant.act} /> : <HeldWork sim={sim} person={plant.person} onAct={plant.act} />)}
            {shown === 'safety' && <SafetyPanel sim={sim} person={plant.person} onAct={plant.act} />}
            {shown === 'people' && <PeopleList sim={sim} person={plant.person} />}
            {shown === 'drills' && <Drills sim={sim} onAct={plant.act} />}
          </div>
        </div>}
      </div>
    </main>
  </div>;
}
