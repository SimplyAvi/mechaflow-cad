import { useId, useMemo, useRef, type Dispatch, type MouseEvent, type SetStateAction } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useUnits } from '../units/UnitsContext';
import type { Units } from '../units/units';
import { bySystem, massKg, pieces, type CarDesign, type CarPart } from './design';
import { Figure } from './Figure';
import { bySystemLines, nextSort, partLines, search, sorted, sortText, type PartLine, type Sort, type SortKey } from './partsView';

export type TableView = 'structured' | 'flattened';
const views: readonly { id: TableView; name: string; hint: string }[] = [
  { id: 'structured', name: 'Structured', hint: 'Structured groups the lines under their systems. Press a system to open it, then a part to pick it.' },
  { id: 'flattened', name: 'Flattened', hint: 'Flattened puts every line in one table. Press a column’s name to sort by it, and a part to pick it.' },
];

/** What a person has done with the parts list. It is kept by the lab, so it is there on coming back from another step. */
export interface PartsList {
  view: TableView;
  query: string;
  sort: Sort;
  /** The systems opened in the Structured view. */
  opened: ReadonlySet<string>;
  /** A search opens every system it finds a line in; these are the ones closed again since the search last changed. */
  shut: ReadonlySet<string>;
  /** The id of the part picked, which the model lights the system of. */
  picked: string | null;
  /** Whether a system has been opened and a part picked, which is what the step asks for. A part picked in Structured
   * is in an open system, whether a press opened it or a search did. */
  openedOne: boolean;
  pickedOne: boolean;
}
export const startingPartsList: PartsList = { view: 'structured', query: '', sort: null, opened: new Set(), shut: new Set(), picked: null, openedOne: false, pickedOne: false };

const tags = (part: CarPart, design: CarDesign): string[] => [
  ...part.control === 'driver' ? ['Driver control'] : part.control === 'service' ? ['Service point'] : [],
  ...part.feeds?.length ? [`Can turn on: ${part.feeds.map(id => design.warnings.find(item => item.id === id)!.name).join(', ')}`] : [],
];

interface Column { key: SortKey; name: string; wide?: boolean; cell: (line: PartLine, units: Units) => string | number }
const columnsOf = (units: Units): Column[] => [
  { key: 'system', name: 'System', cell: line => line.system.name },
  { key: 'quantity', name: 'Quantity', cell: line => line.part.quantity },
  { key: 'each', name: units.label('Each', 'mass'), cell: line => units.figure('mass', line.part.unitMassKg) },
  { key: 'line', name: units.label('Line', 'mass'), cell: line => units.figure('mass', line.lineKg) },
  { key: 'material', name: 'Material', wide: true, cell: line => line.material },
  { key: 'process', name: 'How it is made', wide: true, cell: line => line.process },
  { key: 'source', name: 'Make or buy', cell: line => line.source },
];

/** One line of the list. A press anywhere on it picks it, as its name, a button, does from the keyboard. */
function PartRow({ line, columns, design, picked, onPick }: { line: PartLine; columns: readonly Column[]; design: CarDesign; picked: boolean; onPick: (part: CarPart) => void }) {
  const units = useUnits();
  const { part } = line;
  // A drag over a line's words selects them, to copy, and the click that ends the drag is not a pick.
  const press = (event: MouseEvent<HTMLTableRowElement>): void => {
    const selection = window.getSelection();
    const selecting = selection !== null && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode);
    if (!selecting || (event.target as Element).closest('button')) onPick(part);
  };
  return <tr role="row" className={picked ? 'is-picked' : undefined} onClick={press}>
    <td role="cell" className="car-lab-number"><span className="car-lab-cell-label" aria-hidden="true">Number</span>{part.number}</td>
    <th role="rowheader" scope="row">
      <button type="button" className="car-lab-pick" aria-pressed={picked}>{part.name}</button>
      <span>{part.role}</span>
      {tags(part, design).map(tag => <span key={tag} className="car-lab-tag">{tag}</span>)}
    </th>
    {columns.map(column => <td key={column.key} role="cell" className={column.wide ? 'is-wide' : undefined}>
      <span className="car-lab-cell-label" aria-hidden="true">{column.name}</span>{column.cell(line, units)}
    </td>)}
  </tr>;
}

/** The parts list of the car lab's first step: its totals, its downloads, and its lines in the view chosen. */
export function PartsViews({ design, list, onList, onDownload }: {
  design: CarDesign; list: PartsList; onList: Dispatch<SetStateAction<PartsList>>; onDownload: (extension: 'csv' | 'json') => void;
}) {
  const units = useUnits();
  const ids = useId();
  const lines = useMemo(() => partLines(design), [design]);
  const kept = useMemo(() => search(lines, list.query), [lines, list.query]);
  const query = list.query.trim();
  const heaviest = Math.max(...bySystem(design).map(item => item.massKg));
  const allColumns = columnsOf(units);
  const view = views.find(item => item.id === list.view)!;
  const searchBox = useRef<HTMLInputElement>(null);

  const holding = (set: ReadonlySet<string>, system: string, hold: boolean): Set<string> => { const next = new Set(set); if (hold) next.add(system); else next.delete(system); return next; };
  const pick = (part: CarPart): void => onList(now => now.picked === part.id ? { ...now, picked: null }
    // The part's system is opened too, with a search typed or without, so the line picked in one view is in sight in the other.
    : { ...now, picked: part.id, pickedOne: true, openedOne: now.openedOne || now.view === 'structured',
      opened: holding(now.opened, part.system, true), shut: holding(now.shut, part.system, false) });
  const toggle = (system: string, open: boolean): void => onList(now => query ? { ...now, shut: holding(now.shut, system, open), openedOne: now.openedOne || !open }
    : { ...now, opened: holding(now.opened, system, !open), openedOne: now.openedOne || !open });
  // The button that clears the search goes with the search's words, so the keyboard is put where they were typed.
  const showAll = (): void => { onList(now => ({ ...now, query: '', shut: new Set() })); searchBox.current?.focus(); };

  const found = `${kept.length} of ${lines.length} lines ${kept.length === 1 ? 'matches' : 'match'} “${query}”`;
  const systems = bySystemLines(design, kept);
  const count = !kept.length ? `No line matches “${query}”.`
    : list.view === 'structured' ? (query ? `${found}, in ${systems.length} ${systems.length === 1 ? 'system' : 'systems'}.` : `${lines.length} lines in ${systems.length} systems.`)
      : `${query ? found : `${lines.length} lines`}, ${sortText(list.sort)}.`;

  const head = (columns: readonly Column[], sortable: boolean) => {
    const all: { key: SortKey; name: string }[] = [{ key: 'number', name: 'Number' }, { key: 'name', name: 'Part' }, ...columns];
    return <thead role="rowgroup"><tr role="row">
      {all.map(column => {
        const mine = sortable && list.sort?.key === column.key ? list.sort : null;
        const Mark = !mine ? ArrowUpDown : mine.descending ? ArrowDown : ArrowUp;
        return <th key={column.key} role="columnheader" scope="col" aria-sort={mine ? (mine.descending ? 'descending' : 'ascending') : undefined}>
          {sortable ? <button type="button" className={mine ? 'is-sorted' : undefined} onClick={() => onList(now => ({ ...now, sort: nextSort(now.sort, column.key) }))}>
            {column.name}<Mark size={12} aria-hidden="true" />
          </button> : column.name}
        </th>;
      })}
    </tr></thead>;
  };
  const row = (line: PartLine, columns: readonly Column[]) => <PartRow key={line.part.id} line={line} columns={columns} design={design} picked={line.part.id === list.picked} onPick={pick} />;

  return <section className="car-lab-parts" aria-labelledby={`${ids}-name`}>
    <header><h3 id={`${ids}-name`}>Parts list</h3><span className="car-lab-badge">simulated design data</span></header>
    <dl className="car-lab-figures is-totals" aria-label="Parts list totals">
      <Figure label="Lines" value={String(design.parts.length)} />
      <Figure label="Pieces" value={String(pieces(design.parts))} />
      <Figure label="Curb mass" value={units.text('mass', massKg(design.parts), { digits: 4 })} />
    </dl>
    <p className="car-lab-quiet">Screws, clips and small fasteners are grouped in kits.</p>
    <div className="car-lab-actions">
      <button type="button" onClick={() => onDownload('csv')}>Download CSV</button>
      <button type="button" onClick={() => onDownload('json')}>Download JSON</button>
      <span className="car-lab-quiet">A spreadsheet to read, and the same list with its ids for a tool to build from.</span>
    </div>

    <div className="car-lab-parts-bar">
      <div className="car-lab-segments" role="group" aria-label="Table view">
        {views.map(item => <button key={item.id} type="button" aria-pressed={item.id === list.view} onClick={() => onList(now => ({ ...now, view: item.id }))}>{item.name}</button>)}
      </div>
      <label className="car-lab-search">Find a part, number or material
        <input ref={searchBox} type="search" name="car-part-search" value={list.query} placeholder="Try spark, MF1-BRK or aluminum" autoComplete="off" aria-describedby={`${ids}-count`}
          onChange={event => { const typed = event.target.value; onList(now => ({ ...now, query: typed, shut: new Set() })); }} />
      </label>
    </div>
    <p className="car-lab-quiet">{view.hint}</p>
    <p id={`${ids}-count`} className="car-lab-parts-count" aria-live="polite">{count}</p>

    {!kept.length ? <div className="car-lab-parts-none">
      <p>The search reads part names, part numbers and materials.</p>
      <button type="button" onClick={showAll}>Show all {lines.length} lines</button>
    </div> : list.view === 'structured' ? <ul className="car-lab-tree" aria-label="Systems">
      {systems.map(item => {
        const { system } = item, open = query ? !list.shut.has(system.id) : list.opened.has(system.id);
        const columns = allColumns.filter(column => column.key !== 'system');
        return <li key={system.id}>
          <button type="button" className="car-lab-tree-row" aria-expanded={open} aria-controls={`${ids}-${system.id}`} onClick={() => toggle(system.id, open)}>
            <span className="car-lab-tree-arrow" aria-hidden="true" />
            <span className="car-lab-tree-name">{system.name}</span>
            <span className="car-lab-quiet">{query ? `${item.kept} of ${item.lines} lines` : `${item.lines} lines, ${item.pieces} pieces`}</span>
            <span className="car-lab-mass" aria-hidden="true"><span style={{ width: `${item.massKg / heaviest * 100}%` }} /></span>
            <span className="car-lab-tree-mass">{units.text('mass', item.massKg)}</span>
          </button>
          {open && <div id={`${ids}-${system.id}`} className="car-lab-tree-lines">
            <p className="car-lab-quiet">{system.role}</p>
            <div className="car-lab-table is-parts">
              <table role="table" aria-label={`Parts of ${system.name}`}>
                {head(columns, false)}
                {item.assemblies.map(({ assembly, lines: under }) => <tbody key={assembly.id} role="rowgroup">
                  <tr role="row" className="car-lab-assembly"><th role="rowheader" scope="rowgroup" colSpan={columns.length + 2}>{assembly.name}</th></tr>
                  {under.map(line => row(line, columns))}
                </tbody>)}
              </table>
            </div>
          </div>}
        </li>;
      })}
    </ul> : <div className="car-lab-table is-parts is-flat">
      <table role="table" aria-label="All parts">
        {head(allColumns, true)}
        <tbody role="rowgroup">{sorted(kept, list.sort).map(line => row(line, allColumns))}</tbody>
      </table>
    </div>}
  </section>;
}
