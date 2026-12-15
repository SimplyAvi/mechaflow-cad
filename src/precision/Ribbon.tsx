import { useId, type ReactNode } from 'react';
import { moveFocus } from './keyboard';
import type { AuthoringUnit } from '../types';
import type { Documents } from './useDocuments';
import type { Modeling } from './useModeling';

interface CommandProps {
  children: ReactNode;
  /** Why the command cannot run now. It stays focusable and says so. */
  reason?: string | false;
  pressed?: boolean;
  expanded?: boolean;
  primary?: boolean;
  onRun?: () => void;
  onExplain: (reason: string) => void;
}

function Command({ children, reason, pressed, expanded, primary, onRun, onExplain }: CommandProps) {
  const id = useId();
  return <span className="command">
    <button type="button" className={primary && !reason ? 'is-primary' : undefined}
      aria-disabled={reason ? true : undefined} aria-describedby={reason ? id : undefined}
      aria-pressed={pressed} aria-expanded={expanded}
      onClick={() => { if (reason) onExplain(reason); else onRun?.(); }}>{children}</button>
    {reason && <span id={id} role="tooltip" className="command-reason">{reason}</span>}
  </span>;
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return <div className="ribbon-group" role="group" aria-label={label}>
    <div className="ribbon-commands">{children}</div>
    <span className="ribbon-caption" aria-hidden="true">{label}</span>
  </div>;
}

const unitNames: Record<AuthoringUnit, string> = { mm: 'Millimeters', cm: 'Centimeters', m: 'Meters', in: 'Inches' };

export interface RibbonProps {
  documents: Documents;
  modeling: Modeling;
  /** The scene could not start, so nothing that needs the canvas can run. */
  sceneError: boolean;
  treeOpen: boolean;
  exploded: boolean;
  onOpen: () => void;
  onToggleTree: () => void;
  onToggleExploded: () => void;
  onFit: () => void;
}

export function Ribbon({ documents, modeling, sceneError, treeOpen, exploded, onOpen, onToggleTree, onToggleExploded, onFit }: RibbonProps) {
  const { active, storage, busy } = documents;
  const { document, part, sketch, extrusion, session, sketching, draft, tool, panel } = modeling;
  const explain = documents.announce;
  const run = (label: ReactNode, reason: string | false | undefined, onRun?: () => void, extra?: Partial<CommandProps>) =>
    <Command reason={reason} onRun={onRun} onExplain={explain} {...extra}>{label}</Command>;

  const unready = storage === 'opening' || busy ? 'Working…' : false;
  const locked = unready || (sketching && 'Finish or cancel the sketch first.');
  const noDocument = !active && 'Open or create a document first.';
  const noScene = sceneError && 'The 3D view is unavailable.';
  const needPart = noDocument || (!part && 'Sketches and features belong to parts.');
  const drawing = session?.draft ?? null;
  const notDrawing = !drawing && 'Pick a datum plane first.';
  const noEdges = notDrawing || (!draft!.entities.length && 'Add an edge first.');

  return <div className="precision-ribbon" role="toolbar" aria-label="CAD commands" onKeyDown={event => moveFocus(event, 'horizontal', 'button')}>
    <Group label="Document">
      {run('New part', locked, () => documents.create('part'))}
      {run('New assembly', locked, () => documents.create('assembly'))}
      {run('Open…', locked, onOpen)}
      {run('Save', noDocument || locked || (storage === 'unavailable' && 'Browser storage is unavailable. Use Download.'), () => void documents.save())}
      {run('Download', noDocument || locked, documents.download)}
    </Group>

    {document?.kind !== 'assembly' && <Group label="Sketch">
      {sketching ? <>
        {run('Polyline', notDrawing, () => modeling.setTool('line'), { pressed: Boolean(drawing) && tool === 'line' })}
        {run('Arc 180°', notDrawing, () => modeling.setTool('arc'), { pressed: Boolean(drawing) && tool === 'arc' })}
      </> : <>
        {run('New sketch', needPart || unready || noScene || (part!.features.length > 0 && 'A part holds one sketch and one extrusion. Use Edit sketch.'), modeling.startSketch, { primary: part?.features.length === 0 })}
        {run('Edit sketch', needPart || unready || noScene || (!sketch && 'This part has no sketch yet.'), modeling.editSketch)}
      </>}
      {run('Rectangle', 'Rectangle is not implemented yet. Draw it with Polyline.')}
      {run('Circle', 'Circle is not implemented yet. Two 180° arcs make one.')}
      {run('Trim', 'Trim is not implemented.')}
      {run('Constraints', 'There is no constraint solver yet. Edges share endpoints; nothing else is held.')}
      {sketching && <>
        {run('Undo point', notDrawing || (!draft!.points.length && 'No point to remove.'), modeling.undo)}
        {run('Close profile', noEdges, modeling.closeProfile)}
        {run('Finish sketch', noEdges, modeling.finish, { primary: true })}
        {run('Cancel', false, modeling.cancel)}
      </>}
    </Group>}

    {document?.kind !== 'assembly' && <Group label="Features">
      {run('Extrude', needPart || locked || (!sketch && 'Finish a closed sketch first.') || (part!.body !== null && 'This part already has a solid. Use Edit depth.'), () => modeling.openPanel('depth'), { primary: Boolean(sketch) && !part?.body, expanded: panel === 'depth' && !extrusion })}
      {run('Edit depth', needPart || locked || (!extrusion && 'Extrude a sketch first.'), () => modeling.openPanel('depth'), { expanded: panel === 'depth' && Boolean(extrusion) })}
      {run('Dimension', needPart || unready || (!(draft ?? sketch)?.entities.length && 'Draw a closed profile first.'), () => modeling.openPanel('dimension'), { expanded: panel === 'dimension' })}
      {run('Cut', 'Boolean cut is not implemented.')}
      {run('Datum plane', 'Only the three default datum planes are available.')}
    </Group>}

    {document?.kind === 'assembly' && <Group label="Assembly">
      {run('Insert component', 'Inserting parts is not in this workspace yet.')}
      {run('Open part', 'Opening a part from its assembly is not in this workspace yet.')}
      {run('Explode', sceneError ? noScene : modeling.solids.length < 2 && 'Exploding needs at least two components.', onToggleExploded, { pressed: exploded })}
      {run('Edit in context', 'Editing a part inside its assembly is not implemented.')}
    </Group>}

    <Group label="View">
      {run('Tree', false, onToggleTree, { expanded: treeOpen })}
      {run('Fit', noScene || (!modeling.solids.length && !modeling.presentation.sketches.length && !modeling.presentation.planes.length && 'Nothing to fit yet.'), onFit)}
      <select aria-label="Display units" value={modeling.units} disabled={!document || sketching}
        onChange={event => modeling.setUnits(event.target.value as AuthoringUnit)}>
        {Object.entries(unitNames).map(([unit, name]) => <option key={unit} value={unit}>{name}</option>)}
      </select>
    </Group>
  </div>;
}
