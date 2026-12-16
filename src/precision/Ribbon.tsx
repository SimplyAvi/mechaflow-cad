import { Fragment, useId, type ReactNode } from 'react';
import { moveFocus } from './keyboard';
import { constraintKinds, DIMENSION_NEEDS } from './sketchConstraints';
import { canCloseLoop, type SketchTool } from './sketchDraft';
import type { ConstraintKind } from './documents';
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

const constraintLabels: Record<ConstraintKind, string> = {
  coincident: 'Coincident', horizontal: 'Horizontal', vertical: 'Vertical', parallel: 'Parallel',
  perpendicular: 'Perpendicular', equal: 'Equal', tangent: 'Tangent',
};
const unitNames: Record<AuthoringUnit, string> = { mm: 'Millimeters', cm: 'Centimeters', m: 'Meters', in: 'Inches' };

export interface RibbonProps {
  documents: Documents;
  modeling: Modeling;
  /** The scene could not start, so nothing that needs the canvas can run. */
  sceneError: boolean;
  treeOpen: boolean;
  exploded: boolean;
  referencesOpen: boolean;
  onToggleReferences: () => void;
  onOpen: () => void;
  onNewDesign: () => void;
  onToggleTree: () => void;
  onToggleExploded: () => void;
  onFit: () => void;
}

export function Ribbon({ documents, modeling, sceneError, treeOpen, exploded, referencesOpen, onToggleReferences, onOpen, onNewDesign, onToggleTree, onToggleExploded, onFit }: RibbonProps) {
  const { active, storage, busy } = documents;
  const { document, part, sketch, extrusion, session, sketching, tool, panel } = modeling;
  const explain = documents.announce;
  const run = (label: ReactNode, reason: string | false | undefined, onRun?: () => void, extra?: Partial<CommandProps>) =>
    <Command reason={reason} onRun={onRun} onExplain={explain} {...extra}>{label}</Command>;

  const unready = storage === 'opening' || busy ? 'Working…' : false;
  const locked = unready || (sketching && 'Finish or cancel the sketch first.');
  const noDocument = !active && 'Open or create a document first.';
  const noScene = sceneError && 'The 3D view is unavailable.';
  const needPart = noDocument || (!part && 'Sketches and features belong to parts.');
  const drawing = session?.draft ?? null;
  const notSelected = !drawing && 'Pick a datum plane first.';
  const solverDown = modeling.solverStatus === 'failed' ? 'The constraint solver could not start.'
    : modeling.solverStatus === 'loading' && 'The constraint solver is still loading.';
  const toolButton = (label: string, name: SketchTool) =>
    run(label, notSelected, () => modeling.chooseTool(name), { pressed: Boolean(drawing) && tool === name });

  return <div className="precision-ribbon" role="toolbar" aria-label="CAD commands" onKeyDown={event => moveFocus(event, 'horizontal', 'button')}>
    {sketching ? <>
      <Group label="Draw">
        {toolButton('Select', 'select')}
        {toolButton('Line', 'line')}
        {toolButton('Rectangle', 'rectangle')}
        {toolButton('Circle', 'circle')}
        {toolButton('Arc', 'arc')}
      </Group>
      <Group label="Constrain">
        {constraintKinds.map(kind => <Fragment key={kind}>
          {run(constraintLabels[kind], notSelected || solverDown || modeling.constraintReason(kind), () => modeling.constrain(kind))}
        </Fragment>)}
        {run('Dimension', notSelected || solverDown || (!modeling.canDimension && DIMENSION_NEEDS), () => modeling.openDimension(), { expanded: panel === 'dimension' })}
      </Group>
      <Group label="Edit">
        {run('Undo', !session!.history.length && 'Nothing to undo.', modeling.undo)}
        {run('Delete', !modeling.picked.length && 'Select geometry to delete.', modeling.deletePicked)}
      </Group>
      <Group label="Sketch">
        {run('Close profile', notSelected || (!canCloseLoop(session!.draft!) && 'Draw an open run of edges first.'), modeling.closeProfile)}
        {run('Finish sketch', notSelected || (!session!.draft!.sketch.entities.length && 'Add an edge first.'), modeling.finish, { primary: true })}
        {run('Cancel', false, modeling.cancel)}
      </Group>
    </> : <>
      <Group label="Document">
        {run('New design…', locked, onNewDesign)}
        {run('New part', locked, () => documents.create('part'))}
        {run('New assembly', locked, () => documents.create('assembly'))}
        {run('Open…', locked, onOpen)}
        {run('Save', noDocument || locked || (storage === 'unavailable' && 'Browser storage is unavailable. Use Download.'), () => void documents.save())}
        {run(window.mechaflowProject ? 'Export…' : 'Download', noDocument || locked, window.mechaflowProject ? documents.exportDevice : documents.download)}
      </Group>

      {document?.kind !== 'assembly' && <Group label="Sketch">
        {run('New sketch', needPart || unready || noScene || (part!.features.length > 0 && 'A part holds one sketch and one extrusion. Use Edit sketch.'), modeling.startSketch, { primary: part?.features.length === 0 })}
        {run('Edit sketch', needPart || unready || noScene || (!sketch && 'This part has no sketch yet.'), () => modeling.editSketch())}
      </Group>}

      {document?.kind !== 'assembly' && <Group label="Features">
        {run('Extrude', needPart || locked || (!sketch && 'Finish a closed sketch first.') || (part!.body !== null && 'This part already has a solid. Use Edit depth.'), () => modeling.openPanel('depth'), { primary: Boolean(sketch) && !part?.body, expanded: panel === 'depth' && !extrusion })}
        {run('Edit depth', needPart || locked || (!extrusion && 'Extrude a sketch first.'), () => modeling.openPanel('depth'), { expanded: panel === 'depth' && Boolean(extrusion) })}
        {run('Cut', 'Boolean cut is not implemented.')}
        {run('Datum plane', 'Only the three default datum planes are available.')}
      </Group>}

      {document?.kind === 'assembly' && <Group label="Assembly">
        {run('Insert component', 'Inserting parts is not in this workspace yet.')}
        {run('Open part', 'Opening a part from its assembly is not in this workspace yet.')}
        {run('Explode', sceneError ? noScene : modeling.solids.length < 2 && 'Exploding needs at least two components.', onToggleExploded, { pressed: exploded })}
        {run('Edit in context', 'Editing a part inside its assembly is not implemented.')}
      </Group>}
    </>}

    <Group label="View">
      {run('Tree', false, onToggleTree, { expanded: treeOpen })}
      {run('References', false, onToggleReferences, { expanded: referencesOpen })}
      {run('Fit', noScene || (!modeling.solids.length && !modeling.presentation.sketches.length && !modeling.presentation.planes.length && 'Nothing to fit yet.'), onFit)}
      <select aria-label="Display units" value={modeling.units} disabled={!document || sketching}
        onChange={event => modeling.setUnits(event.target.value as AuthoringUnit)}>
        {Object.entries(unitNames).map(([unit, name]) => <option key={unit} value={unit}>{name}</option>)}
      </select>
    </Group>
  </div>;
}
