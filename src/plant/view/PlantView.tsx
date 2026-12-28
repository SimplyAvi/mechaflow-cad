/* The plant simulation screen: a shift in one plant, run by the person at the screen in one role while the simulated
 * crew plays the rest. A strip across the top says what the view is for, what is going on and the next step. On the
 * left is the plant's drawing: its process flow where the plant gives one, with the station map and its key behind a
 * switch, and the overview of the shift for a role that runs it. On the station map a picked station opens levels
 * under the plant: its shop's line, its cell and, for a role that sees work orders, the work order at it. Under every
 * drawing and level the shift timeline lays the shift so far out against its hours. Beside it: the steps waiting for
 * someone else, the alarms, the shift so far, and the panels for a machine's data sheet, a station and what the role
 * may see. */
import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Users } from 'lucide-react';
import { workspaceHref, plantIdOf } from '../../precision/route';
import { plantById, plants } from '../plants';
import { personOf, roleNames, sees, type PanelId, type WorkOrder } from '../sim';
import { CellLevel } from './CellLevel';
import { Figures } from './Figures';
import { LevelBar, type Level } from './LevelBar';
import { MachineSheet } from './MachineSheet';
import { QualityPanel, SafetyPanel } from './Assurance';
import { AlarmList, Drills, HeldWork, PeopleList, WorkOrderList } from './Panels';
import { Overview } from './Overview';
import { drawingsFor, PlantDrawing, type Drawing } from './PlantDrawing';
import { PlantPicker } from './PlantPicker';
import { repairOrderAt } from './relay';
import { RepairLevel, repairLevelName } from './RepairLevel';
import { SeedField } from './SeedField';
import { ShiftTimeline } from './ShiftTimeline';
import { ShopLevel } from './ShopLevel';
import { StationPanel } from './StationPanel';
import { Strip, Waiting } from './Strip';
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
  const [orderPick, setOrderPick] = useState<string | null>(null);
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
  const pick = (station: string) => {
    select(station);
    setOrderPick(null);
  };
  const openCell = (station: string) => {
    setSelected(station);
    setTab('station');
    setOrderPick(null);
    setLevel('cell');
  };
  // A work order picked on the timeline opens at the repair level, which sits under the station map.
  const openOrder = (order: WorkOrder) => {
    select(order.station);
    setOrderPick(order.id);
    setLevel('repair');
    setDrawing('map');
  };
  const unpick = () => {
    setSelected(null);
    setOrderPick(null);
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
  // The shop, the cell and the work order are those of the picked station on the station map, so with none picked, or
  // on another drawing, only the plant is open. The work order's level shows only to a role that sees work orders, at
  // a station that has had one this shift: the order picked on the timeline, else the one repairOrderAt chooses.
  const picked = selected ? def.stations.find(station => station.id === selected) : undefined;
  const pickedOrder = sim.workOrders.find(order => order.id === orderPick && order.station === picked?.id);
  const repairOrder = picked && sees(me.role, 'work-orders') ? pickedOrder ?? repairOrderAt(sim, picked.id) : undefined;
  const at: Level = !picked || drawing !== 'map' ? 'plant' : level === 'repair' && !repairOrder ? 'cell' : level;
  // A level opens at its top, wherever the one before it was scrolled to, and so does a level that comes to show
  // another shop, cell or work order, as a pick on the timeline under it can make it. The plant level shows the whole
  // drawing whatever is picked, so a pick there leaves it where it is.
  const shows = at === 'plant' ? at : at === 'shop' ? `shop ${picked?.area}` : at === 'cell' ? `cell ${selected}` : `repair ${repairOrder?.id}`;
  useEffect(() => {
    floorArea.current?.scrollTo?.(0, 0);
  }, [shows]);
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

    {drawing === 'map' && <LevelBar sim={sim} level={at} station={selected} repair={repairOrder && repairLevelName(repairOrder)} onLevel={setLevel} />}

    <Strip sim={sim} person={plant.person} crew={plant.crew} last={plant.last} onAct={plant.act} onRunUntilNeeded={plant.runUntilNeeded}
      runFrom={plant.runFrom} onStopRun={plant.stopRun} level={at} />

    <main className="plant-main">
      <div className="plant-floor-area" ref={floorArea}>
        <PlantDrawing sim={sim} role={me.role} playing={plant.playing} station={selected} machine={machine} onStation={pick} onMachine={open}
          drawing={drawing} drawings={drawings} onDrawing={setDrawing}
          under={at === 'plant' || !picked ? undefined : <>
            {/* Under a work order its cell follows it, for the machine and guards being worked on; under a cell its
                shop's line follows, for where the stop sits and how it spreads. */}
            {at === 'repair' && repairOrder && <RepairLevel sim={sim} order={repairOrder} person={plant.person} onAct={plant.act} />}
            {(at === 'cell' || at === 'repair') && <CellLevel sim={sim} station={picked.id} person={plant.person} onAct={plant.act} />}
            {(at === 'shop' || at === 'cell') && <ShopLevel sim={sim} role={me.role} area={picked.area} selected={selected} onSelect={openCell} compact={at === 'cell'} />}
          </>}
          overview={<Overview sim={sim} person={plant.person} onAct={plant.act} onStation={select} onPanel={show} panels={[...(sees(me.role, 'alarms') ? ['alarms' as const] : []), ...tabs]} />} />
        <ShiftTimeline sim={sim} role={me.role} selected={selected} onStation={pick} onOrder={openOrder} />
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
