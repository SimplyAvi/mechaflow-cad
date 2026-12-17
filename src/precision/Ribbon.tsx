import { useId, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { CommandButton } from './CommandButton';
import type { CommandId, Commands } from './commands';
import { moveFocus, useToolbar } from './keyboard';
import { constraintKinds } from './sketchConstraints';
import type { AuthoringUnit } from '../types';
import { useLearning } from './learning';
import { lengthUnitsOf, UNIT_SYSTEMS, unitSystemNames, type UnitSystem } from '../units/units';
import type { Modeling } from './useModeling';

const unitNames: Record<AuthoringUnit, string> = { mm: 'Millimeters', cm: 'Centimeters', m: 'Meters', in: 'Inches' };

/* Modeling commands are tabbed and grouped the way established CAD tools lay them
 * out: features by what they do to the material, the sketch tools on their own tab,
 * and evaluation on another. Commands of the whole document stay beside the tabs. */
type Tab = 'features' | 'sketch' | 'assembly' | 'analyze';
const tabNames: Record<Tab, string> = { features: 'Features', sketch: 'Sketch', assembly: 'Assembly', analyze: 'Analyze' };

/* A small screen scrolls the ribbon sideways, so the tabbed tools come first
 * there: in the document too, so focus follows what is seen. */
const narrowQuery = () => window.matchMedia?.('(max-width: 760px)');
const useNarrow = () => useSyncExternalStore(changed => {
  const query = narrowQuery();
  query?.addEventListener('change', changed);
  return () => query?.removeEventListener('change', changed);
}, () => Boolean(narrowQuery()?.matches));

export interface RibbonProps {
  commands: Commands;
  modeling: Modeling;
  singleKeys: boolean;
  /** The project's unit system, and the user choosing another. */
  system: UnitSystem;
  onSystem: (system: UnitSystem) => void;
  onExplain: (reason: string) => void;
}

export function Ribbon({ commands, modeling, singleKeys, system, onSystem, onExplain }: RibbonProps) {
  const [learning, setLearning] = useLearning();
  const { document, part, sketching } = modeling;
  const id = useId();
  const assembly = document?.kind === 'assembly';
  const narrow = useNarrow();
  // The tabs are a tab stop of their own, so the toolbar's arrows pass over them.
  const toolbar = useToolbar<HTMLDivElement>('button:not([role="tab"]), select');

  const tabs: Tab[] = assembly ? ['assembly', 'analyze'] : ['features', 'sketch', 'analyze'];
  // The tab holding the next step: a part with nothing in it yet starts with a sketch.
  const next: Tab = sketching ? 'sketch' : assembly ? 'assembly' : part && !part.features.length && !part.body ? 'sketch' : 'features';
  const context = `${document?.id ?? ''} ${next}`;
  const [chosen, setChosen] = useState<{ context: string; tab: Tab } | null>(null);
  if (chosen && chosen.context !== context) setChosen(null);
  const tab = chosen?.context === context ? chosen.tab : next;

  const group = (label: string, ids: CommandId[], tabName?: string, extra?: ReactNode) => <div className="ribbon-group" role="group" aria-label={label}>
    <div className="ribbon-commands">
      {ids.map(command => <CommandButton key={command} command={commands[command]} group={tabName ? `${tabName} · ${label}` : label} onExplain={onExplain} singleKeys={singleKeys} />)}
      {extra}
    </div>
    <span className="ribbon-caption" aria-hidden="true">{label}</span>
  </div>;
  const tabbed = (label: string, ids: CommandId[]) => group(label, ids, tabNames[tab]);

  const panels: Record<Tab, () => ReactNode> = {
    features: () => <>
      {tabbed('Add material', ['extrude', 'editDepth'])}
      {tabbed('Remove material', ['cut', 'hole', 'fasteners'])}
      {tabbed('Edges', ['fillet', 'chamfer'])}
      {tabbed('Reference', ['datumPlane', 'connector'])}
    </>,
    sketch: () => sketching ? <>
      {tabbed('Sketch', ['finishSketch', 'cancelSketch', 'closeProfile'])}
      {tabbed('Draw', ['select', 'line', 'rectangle', 'circle', 'arc'])}
      {tabbed('Constrain', ['dimension', ...constraintKinds])}
    </> : <>
      {tabbed('Sketch', ['newSketch', 'editSketch'])}
      {tabbed('Draw', ['startLine', 'startRectangle', 'startCircle', 'startArc'])}
    </>,
    assembly: () => <>
      {tabbed('Components', ['insert', 'parts', 'openPart', 'editInContext', 'removeComponent'])}
      {tabbed('Position', ['mate', 'ground'])}
      {tabbed('Fasteners', ['fasteners'])}
      {tabbed('Explode & motion', ['explode', 'previewMotion'])}
      {tabbed('Electrical', ['wiring'])}
    </>,
    analyze: () => <>
      {tabbed('Studies', ['study', 'analyses'])}
      {tabbed('Check', assembly ? ['checks', 'assemblyFit', 'sizing'] : ['checks'])}
      {tabbed('Rationale', ['decisions', 'report'])}
    </>,
  };

  const moveTab = (event: KeyboardEvent<HTMLDivElement>) => {
    moveFocus(event, 'horizontal', '[role="tab"]');
    // Arrows open the tab they land on.
    if (event.defaultPrevented) (window.document.activeElement as HTMLElement).click();
  };
  const toFix = commands.checks.badge;

  const standard = <div key="standard" className="ribbon-side">
    {sketching ? group('Edit', ['undo', 'redo', 'delete']) : <>
      {group('Document', ['newDesign', 'newPart', 'newAssembly', 'open', 'save', 'download'])}
      {group('Edit', ['undo', 'redo'])}
    </>}
  </div>;
  const tabbedTools = <div key="tabbed" className="ribbon-tabbed">
    <div className="ribbon-tabs" role="tablist" aria-label="Command tabs" onKeyDown={moveTab}>
      {tabs.map(name => <button key={name} type="button" role="tab" id={`${id}-${name}`} tabIndex={name === tab ? 0 : -1}
        aria-selected={name === tab} aria-controls={name === tab ? `${id}-panel` : undefined}
        onClick={() => setChosen({ context, tab: name })}>
        {tabNames[name]}
        {name === 'analyze' && toFix && <><span className="ribbon-badge" aria-hidden="true">{toFix.count}</span><span className="sr-only">, {toFix.label}</span></>}
      </button>)}
    </div>
    <div className="ribbon-panel" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>{panels[tab]()}</div>
  </div>;

  return <div {...toolbar} className="precision-ribbon" role="toolbar" aria-label="CAD commands">
    {narrow ? [tabbedTools, standard] : [standard, tabbedTools]}
    <div className="ribbon-side is-trailing">
      {!sketching && <>
        {group('Automate', ['propose', 'proposals', 'partTree'])}
        {group('Parts', assembly ? ['sourcing'] : ['parts', 'drawing', 'sourcing'])}
      </>}
      {group('View', ['tree', 'references', 'fit'], undefined,
        <>
          <select name="unit-system" aria-label="Unit system" value={system} onChange={event => onSystem(event.target.value as UnitSystem)}>
            {UNIT_SYSTEMS.map(option => <option key={option} value={option}>{unitSystemNames[option]}</option>)}
          </select>
          <button type="button" className="ribbon-switch" aria-pressed={learning} onClick={() => setLearning(!learning)}
            title="Analysis is never required. Choices nobody analyzed say so, and every figure shows its working.">Learning</button>
          <select name="display-units" aria-label="Display units" value={modeling.units} disabled={!document || sketching}
            onChange={event => modeling.setUnits(event.target.value as AuthoringUnit)}>
            {lengthUnitsOf(system).map(unit => <option key={unit} value={unit}>{unitNames[unit]}</option>)}
          </select>
        </>)}
    </div>
  </div>;
}
