/* The plant simulation screen: a shift in one plant, run by the person at the screen in one role while the simulated crew plays the rest. A strip across the top says what the view is for,
 * what is going on and the next step; the floor map with its key fills the left; beside it, the steps waiting for
 * someone else, the alarms, the shift so far and the panels the role may see. A picked station opens levels under the
 * plant: its shop's line, its cell and, for a role that sees work orders, the work order at it. Under every level the
 * shift timeline lays the shift so far out against its hours. */
import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Users } from 'lucide-react';
import { workspaceHref, plantIdOf } from '../../precision/route';
import { plantById, plants } from '../plants';
import { personOf, roleNames, sees, type PanelId, type WorkOrder } from '../sim';
import { FloorMap } from './FloorMap';
import { Figures } from './Figures';
import { Legend } from './Legend';
import { CellLevel } from './CellLevel';
import { LevelBar, type Level } from './LevelBar';
import { AlarmList, Drills, HeldWork, PeopleList, WorkOrderList } from './Panels';
import { repairOrderAt } from './relay';
import { RepairLevel, repairLevelName } from './RepairLevel';
import { ShopLevel } from './ShopLevel';
import { StationPanel } from './StationPanel';
import { Strip, Waiting } from './Strip';
import { ShiftTimeline } from './ShiftTimeline';
import { SPEEDS, usePlant, type Speed } from './usePlant';
import { clockAt, span } from './words';
import './plant.css';

const SPEED_WORDS: Readonly<Record<Speed, string>> = { 1: 'Real time', 10: '10 times', 60: '1 min a second', 300: '5 min a second' };

type Tab = 'station' | 'work-orders' | 'quality' | 'people' | 'drills';
const TAB_WORDS: Readonly<Record<Tab, string>> = {
  station: 'Station', 'work-orders': 'Work orders', quality: 'Quality', people: 'People', drills: 'Drills',
};

export default function PlantView({ search = window.location.search }: { search?: string }) {
  const def = plantById(plantIdOf(search) ?? '') ?? plants[0];
  const plant = usePlant(def);
  const { sim } = plant;
  const me = personOf(sim, plant.person);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('quality');
  const [level, setLevel] = useState<Level>('plant');
  const [orderPick, setOrderPick] = useState<string | null>(null);
  const panels = useRef<HTMLDivElement>(null);
  const floorArea = useRef<HTMLDivElement>(null);
  const [reveals, setReveals] = useState(0);

  const tabs = (['work-orders', 'quality', 'people', 'drills'] as const).filter(item => sees(me.role, item as PanelId));
  const shown: Tab | null = tab === 'station' && selected ? 'station' : tabs.includes(tab as typeof tabs[number]) ? tab : tabs[0] ?? null;
  const select = (station: string) => {
    setSelected(station);
    setTab('station');
  };
  const pickOnMap = (station: string) => {
    select(station);
    setOrderPick(null);
    setReveals(count => count + 1);
  };
  // The shop, the cell and the work order are those of the picked station, so with none picked only the plant is open;
  // the work order's level shows only to a role that sees work orders, at a station that has had one this shift. It is
  // the order picked on the timeline, else the one repairOrderAt chooses for the station.
  const picked = selected ? def.stations.find(station => station.id === selected) : undefined;
  const pickedOrder = sim.workOrders.find(order => order.id === orderPick && order.station === picked?.id);
  const repairOrder = picked && sees(me.role, 'work-orders') ? pickedOrder ?? repairOrderAt(sim, picked.id) : undefined;
  const open: Level = !picked ? 'plant' : level === 'repair' && !repairOrder ? 'cell' : level;
  const openCell = (station: string) => {
    select(station);
    setOrderPick(null);
    setLevel('cell');
  };
  const openOrder = (order: WorkOrder) => {
    select(order.station);
    setOrderPick(order.id);
    setLevel('repair');
  };
  const unpick = () => {
    setSelected(null);
    setOrderPick(null);
    setLevel('plant');
  };
  // A level opens at its top, wherever the one before it was scrolled to, and so does a level that comes to show
  // another shop, cell or work order, as a pick on the timeline under it can make it. The plant level shows the whole
  // floor whatever is picked, so a pick there leaves it where it is.
  const shows = open === 'plant' ? open : open === 'shop' ? `shop ${picked?.area}` : open === 'cell' ? `cell ${selected}` : `repair ${repairOrder?.id}`;
  useEffect(() => {
    floorArea.current?.scrollTo?.(0, 0);
  }, [shows]);
  // The panels sit under the alarms and figures, so a station picked on the plant map brings its panel into view. A
  // station picked on a shop's line opens its cell instead, and where the page scrolls as one column the faceplate
  // sits below it, so that pick leaves the page where it is.
  useEffect(() => {
    if (reveals) panels.current?.scrollIntoView?.({ block: 'start' });
  }, [reveals]);
  const actAs = (person: string) => plant.setPerson(person);

  return <div className="plant-app">
    <header className="plant-header">
      <div className="plant-brand">
        <span className="plant-symbol" aria-hidden="true">M</span>
        <h1>MechaFlow <span>Plant simulation</span></h1>
      </div>
      <div className="plant-title">
        <strong>{def.name}<span className="plant-badge">Simulation only</span></strong>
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
      <p className="plant-clock" aria-live="off">
        <strong>{clockAt(sim)}</strong>
        <span className="plant-muted">{span(sim.now)} into the {span(def.shiftSeconds)} shift</span>
      </p>
    </div>

    <LevelBar sim={sim} level={open} station={selected} repair={repairOrder && repairLevelName(repairOrder)} onLevel={setLevel} />

    <Strip sim={sim} person={plant.person} crew={plant.crew} last={plant.last} onAct={plant.act} onRunUntilNeeded={plant.runUntilNeeded} level={open} />

    <main className="plant-main">
      <div className="plant-floor-area" ref={floorArea}>
        {open === 'plant' && <section className="plant-floor-card" aria-label="Plant floor">
          <div className="plant-floor-head">
            <h2>Plant floor <span className="plant-muted">{def.areas.length} shops, material flowing left to right and on into the band below</span></h2>
            <Legend role={me.role} />
          </div>
          <FloorMap sim={sim} role={me.role} selected={selected} onSelect={pickOnMap} />
        </section>}
        {/* Under a work order its cell follows it, for the machine and guards being worked on; under a cell its shop's
            line follows, for where the stop sits and how it spreads. */}
        {open === 'repair' && repairOrder && <RepairLevel sim={sim} order={repairOrder} person={plant.person} onAct={plant.act} />}
        {(open === 'cell' || open === 'repair') && picked && <CellLevel sim={sim} station={picked.id} person={plant.person} onAct={plant.act} />}
        {(open === 'shop' || open === 'cell') && picked && <ShopLevel sim={sim} role={me.role} area={picked.area} selected={selected} onSelect={openCell} compact={open === 'cell'} />}
        <ShiftTimeline sim={sim} role={me.role} selected={selected} onStation={pickOnMap} onOrder={openOrder} />
      </div>
      <div className="plant-side">
        <Waiting sim={sim} person={plant.person} onActAs={actAs} />
        {sees(me.role, 'alarms') && <AlarmList sim={sim} person={plant.person} onAct={plant.act} />}
        {sees(me.role, 'figures') && <Figures sim={sim} />}
        {shown && <div className="plant-panels" ref={panels}>
          <div className="plant-tabs" role="tablist" aria-label="Panels">
            {selected && <button type="button" role="tab" aria-selected={shown === 'station'} onClick={() => setTab('station')}>{TAB_WORDS.station}</button>}
            {tabs.map(item => <button key={item} type="button" role="tab" aria-selected={shown === item} onClick={() => setTab(item)}>{TAB_WORDS[item]}</button>)}
          </div>
          <div role="tabpanel" aria-label={TAB_WORDS[shown]} className="plant-tabpanel">
            {shown === 'station' && selected && <StationPanel sim={sim} station={selected} person={plant.person} onAct={plant.act}
              onClose={() => { unpick(); setTab('quality'); }} />}
            {shown === 'work-orders' && <WorkOrderList sim={sim} />}
            {shown === 'quality' && <HeldWork sim={sim} person={plant.person} onAct={plant.act} />}
            {shown === 'people' && <PeopleList sim={sim} person={plant.person} />}
            {shown === 'drills' && <Drills sim={sim} onAct={plant.act} />}
          </div>
        </div>}
      </div>
    </main>
  </div>;
}
