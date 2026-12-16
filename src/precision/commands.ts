import type { StandardView } from './camera';
import type { Shortcut } from './keyboard';
import type { SelectionFilter } from './SceneController';
import type { Documents } from './useDocuments';
import type { Modeling } from './useModeling';

/* Every command the workspace offers, once. The ribbon, the viewport bars, their
 * tooltips, the hotkeys and the help dialog all read this. */

export interface Command {
  label: string;
  run: () => void;
  /** Why it cannot run now. */
  reason?: string | false;
  shortcuts?: Shortcut[];
  /** Tooltip text where the label alone does not say what will happen. */
  hint?: string;
  pressed?: boolean;
  expanded?: boolean;
  primary?: boolean;
}

export const standardViews: { view: StandardView; label: string; key: string }[] = [
  { view: 'front', label: 'Front', key: '1' },
  { view: 'back', label: 'Back', key: '2' },
  { view: 'left', label: 'Left', key: '3' },
  { view: 'right', label: 'Right', key: '4' },
  { view: 'top', label: 'Top', key: '5' },
  { view: 'bottom', label: 'Bottom', key: '6' },
  { view: 'isometric', label: 'Iso', key: '7' },
];

export interface CommandContext {
  documents: Documents;
  modeling: Modeling;
  /** The scene could not start, so nothing that needs the canvas can run. */
  sceneError: boolean;
  treeOpen: boolean;
  exploded: boolean;
  onOpen: () => void;
  onHelp: () => void;
  onToggleTree: () => void;
  onToggleExploded: () => void;
  onFit: () => void;
  onView: (view: StandardView) => void;
}

const unavailable = (label: string, reason: string): Command => ({ label, reason, run: () => {} });

export function workspaceCommands({ documents, modeling, sceneError, treeOpen, exploded, onOpen, onHelp, onToggleTree, onToggleExploded, onFit, onView }: CommandContext) {
  const { active, storage, busy } = documents;
  const { part, sketch, extrusion, session, sketching, draft, tool, panel, filter, selection, visibility } = modeling;

  const unready = storage === 'opening' || busy ? 'Working…' : false;
  const locked = unready || (sketching && 'Finish or cancel the sketch first.');
  const noDocument = !active && 'Open or create a document first.';
  const noScene = sceneError && 'The 3D view is unavailable.';
  const needPart = noDocument || (!part && 'Sketches and features belong to parts.');
  const drawing = session?.draft ?? null;
  const notDrawing = !sketching ? 'Start a sketch first.' : !drawing && 'Pick a datum plane first.';
  const noEdges = notDrawing || (!draft!.entities.length && 'Add an edge first.');
  const nothingTo = (verb: string) => sketching ? `Nothing to ${verb} in this sketch.` : `Nothing to ${verb}.`;
  const selectFilter = (next: SelectionFilter, label: string, key: string): Command => ({
    label, pressed: filter === next, shortcuts: [{ key, shift: true }],
    hint: `Select ${label.toLowerCase()}`,
    reason: sketching && 'Finish or cancel the sketch first.',
    run: () => modeling.setFilter(next),
  });
  // What the show/hide hotkey acts on: the selected sketch or solid of a part.
  const hideable = !sketching && part
    ? selection?.kind === 'sketch' ? { kind: 'sketch' as const, id: selection.id }
      : selection?.kind === 'solid' ? { kind: 'body' as const } : null
    : null;

  const view = Object.fromEntries(standardViews.map(({ view, label, key }) =>
    [`view-${view}`, { label, shortcuts: [{ key }], hint: `${label} view`, reason: noScene, run: () => onView(view) }]),
  ) as Record<`view-${StandardView}`, Command>;

  return {
    newPart: { label: 'New part', reason: locked, run: () => documents.create('part') },
    newAssembly: { label: 'New assembly', reason: locked, run: () => documents.create('assembly') },
    open: { label: 'Open…', shortcuts: [{ key: 'o', mod: true }], reason: locked, run: onOpen },
    save: {
      label: 'Save', shortcuts: [{ key: 's', mod: true }],
      reason: noDocument || unready || (sketching && 'Finish or cancel the sketch before saving.') || (storage === 'unavailable' && 'Browser storage is unavailable. Use Download.'),
      run: () => void documents.save(),
    },
    download: { label: 'Download', reason: noDocument || locked, run: documents.download },

    undo: {
      label: 'Undo', shortcuts: [{ key: 'z', mod: true }],
      hint: modeling.undoLabel && `Undo ${modeling.undoLabel}`,
      reason: unready || (!modeling.undoLabel && nothingTo('undo')),
      run: modeling.undo,
    },
    redo: {
      label: 'Redo', shortcuts: [{ key: 'z', mod: true, shift: true }, { key: 'y', mod: true }],
      hint: modeling.redoLabel && `Redo ${modeling.redoLabel}`,
      reason: unready || (!modeling.redoLabel && nothingTo('redo')),
      run: modeling.redo,
    },

    newSketch: {
      label: 'New sketch', shortcuts: [{ key: 's' }], primary: part?.features.length === 0,
      reason: needPart || unready || noScene || (part!.features.length > 0 && 'A part holds one sketch and one extrusion. Use Edit sketch.'),
      run: modeling.startSketch,
    },
    editSketch: {
      label: 'Edit sketch', shortcuts: [{ key: 's' }],
      reason: needPart || unready || noScene || (!sketch && 'This part has no sketch yet.'),
      run: modeling.editSketch,
    },
    line: { label: 'Polyline', shortcuts: [{ key: 'l' }], pressed: Boolean(drawing) && tool === 'line', reason: notDrawing, run: () => modeling.setTool('line') },
    arc: { label: 'Arc 180°', shortcuts: [{ key: 'a' }], pressed: Boolean(drawing) && tool === 'arc', reason: notDrawing, run: () => modeling.setTool('arc') },
    rectangle: unavailable('Rectangle', 'Rectangle is not implemented yet. Draw it with Polyline.'),
    circle: unavailable('Circle', 'Circle is not implemented yet. Two 180° arcs make one.'),
    trim: unavailable('Trim', 'Trim is not implemented.'),
    constraints: unavailable('Constraints', 'There is no constraint solver yet. Edges share endpoints; nothing else is held.'),
    removePoint: {
      label: 'Remove point', shortcuts: [{ key: 'Backspace' }, { key: 'Delete' }], hint: 'Remove the last point',
      reason: !sketching ? 'Only sketch points can be removed. Undo takes back a step.' : notDrawing || (!draft!.points.length && 'No point to remove.'),
      run: modeling.removePoint,
    },
    closeProfile: { label: 'Close profile', shortcuts: [{ key: 'c' }], reason: noEdges, run: modeling.closeProfile },
    finishSketch: { label: 'Finish sketch', shortcuts: [{ key: 'Enter', viewport: true }], primary: true, reason: noEdges, run: modeling.finish },
    cancelSketch: { label: 'Cancel', hint: 'Discard this sketch', reason: !sketching && 'No sketch is open.', run: modeling.cancel },

    extrude: {
      label: 'Extrude', shortcuts: [{ key: 'e' }], primary: Boolean(sketch) && !part?.body, expanded: panel === 'depth' && !extrusion,
      reason: needPart || locked || (!sketch && 'Finish a closed sketch first.') || (part!.body !== null && 'This part already has a solid. Use Edit depth.'),
      run: () => modeling.openPanel('depth'),
    },
    editDepth: {
      label: 'Edit depth', shortcuts: [{ key: 'e' }], expanded: panel === 'depth' && Boolean(extrusion),
      reason: needPart || locked || (!extrusion && 'Extrude a sketch first.'),
      run: () => modeling.openPanel('depth'),
    },
    dimension: {
      label: 'Dimension', shortcuts: [{ key: 'd' }], expanded: panel === 'dimension',
      reason: needPart || unready || (!(draft ?? sketch)?.entities.length && 'Draw a closed profile first.'),
      run: () => modeling.openPanel('dimension'),
    },
    cut: unavailable('Cut', 'Boolean cut is not implemented.'),
    datumPlane: unavailable('Datum plane', 'Only the three default datum planes are available.'),

    insert: unavailable('Insert component', 'Inserting parts is not in this workspace yet.'),
    openPart: unavailable('Open part', 'Opening a part from its assembly is not in this workspace yet.'),
    explode: {
      label: 'Explode', shortcuts: [{ key: 'x' }], pressed: exploded,
      reason: noScene || (modeling.solids.length < 2 && 'Exploding needs at least two components.'),
      run: onToggleExploded,
    },
    editInContext: unavailable('Edit in context', 'Editing a part inside its assembly is not implemented.'),

    tree: { label: 'Tree', shortcuts: [{ key: 't' }], hint: 'Show or hide the model tree', expanded: treeOpen, run: onToggleTree },
    fit: {
      label: 'Fit', shortcuts: [{ key: 'f' }], hint: 'Fit everything in view',
      reason: noScene || (!modeling.solids.length && !modeling.presentation.sketches.length && !modeling.presentation.planes.length && 'Nothing to fit yet.'),
      run: onFit,
    },
    visibility: {
      label: 'Hide or show the selection', shortcuts: [{ key: 'h' }],
      reason: !hideable && 'Select a sketch or solid of a part first.',
      run: () => {
        if (!hideable) return;
        const shown = hideable.kind === 'body' ? visibility!.body : visibility!.sketch(hideable.id);
        modeling.setVisible(hideable, !shown);
      },
    },
    filterBody: selectFilter('body', 'Bodies', 'b'),
    filterFace: selectFilter('face', 'Faces', 'f'),
    filterEdge: selectFilter('edge', 'Edges', 'e'),
    help: { label: 'Help', shortcuts: [{ key: '?' }], hint: 'Help and keyboard shortcuts', run: onHelp },
    ...view,
  } satisfies Record<string, Command>;
}
export type Commands = ReturnType<typeof workspaceCommands>;
export type CommandId = keyof Commands;
