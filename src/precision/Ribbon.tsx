import type { ReactNode } from 'react';
import { CommandButton } from './CommandButton';
import type { CommandId, Commands } from './commands';
import { useToolbar } from './keyboard';
import { constraintKinds } from './sketchConstraints';
import type { AuthoringUnit } from '../types';
import type { Modeling } from './useModeling';

const unitNames: Record<AuthoringUnit, string> = { mm: 'Millimeters', cm: 'Centimeters', m: 'Meters', in: 'Inches' };

export interface RibbonProps {
  commands: Commands;
  modeling: Modeling;
  singleKeys: boolean;
  onExplain: (reason: string) => void;
}

export function Ribbon({ commands, modeling, singleKeys, onExplain }: RibbonProps) {
  const { document, sketching } = modeling;
  const toolbar = useToolbar<HTMLDivElement>('button, select');
  const buttons = (...ids: CommandId[]) => ids.map(id => <CommandButton key={id} command={commands[id]} onExplain={onExplain} singleKeys={singleKeys} />);
  const group = (label: string, children: ReactNode) => <div className="ribbon-group" role="group" aria-label={label}>
    <div className="ribbon-commands">{children}</div>
    <span className="ribbon-caption" aria-hidden="true">{label}</span>
  </div>;

  return <div {...toolbar} className="precision-ribbon" role="toolbar" aria-label="CAD commands">
    {sketching ? <>
      {group('Draw', buttons('select', 'line', 'rectangle', 'circle', 'arc'))}
      {group('Constrain', buttons(...constraintKinds, 'dimension'))}
      {group('Edit', buttons('undo', 'redo', 'delete'))}
      {group('Sketch', buttons('closeProfile', 'finishSketch', 'cancelSketch'))}
    </> : <>
      {group('Document', buttons('newDesign', 'newPart', 'newAssembly', 'open', 'save', 'download'))}
      {group('Edit', buttons('undo', 'redo'))}
      {group('Automate', buttons('propose', 'proposals', 'partTree', 'fasteners', 'sizing', 'problems'))}
      {document?.kind !== 'assembly' && group('Parts', buttons('parts', 'drawing', 'sourcing'))}
      {document?.kind !== 'assembly' && group('Sketch', buttons('newSketch', 'editSketch'))}
      {document?.kind !== 'assembly' && group('Features', buttons('extrude', 'editDepth', 'cut', 'hole', 'fillet', 'chamfer', 'connector', 'datumPlane'))}
      {document?.kind === 'assembly' && group('Assembly', buttons('insert', 'parts', 'mate', 'ground', 'removeComponent', 'openPart', 'wiring', 'explode', 'previewMotion', 'editInContext', 'sourcing'))}
      {group('Analyze', buttons('study', 'analyses', 'decisions', 'report'))}
    </>}

    {group('View', <>
      {buttons('tree', 'references', 'fit')}
      <select name="display-units" aria-label="Display units" value={modeling.units} disabled={!document || sketching}
        onChange={event => modeling.setUnits(event.target.value as AuthoringUnit)}>
        {Object.entries(unitNames).map(([unit, name]) => <option key={unit} value={unit}>{name}</option>)}
      </select>
    </>)}
  </div>;
}
