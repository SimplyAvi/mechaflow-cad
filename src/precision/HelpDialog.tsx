import type { RefObject } from 'react';
import type { Command, Commands } from './commands';
import { shortcutText } from './keyboard';

const groups: { title: string; ids: (keyof Commands)[] }[] = [
  { title: 'Documents and edits', ids: ['undo', 'redo', 'save', 'open', 'help'] },
  { title: 'Sketch and features', ids: ['newSketch', 'editSketch', 'line', 'arc', 'closeProfile', 'finishSketch', 'removePoint', 'extrude', 'editDepth', 'dimension'] },
  { title: 'View and selection', ids: ['fit', 'tree', 'explode', 'visibility', 'filterBody', 'filterFace', 'filterEdge'] },
];

export function HelpDialog({ commands, dialog, singleKeys, onSingleKeys }: {
  commands: Commands; dialog: RefObject<HTMLDialogElement | null>; singleKeys: boolean; onSingleKeys: (on: boolean) => void;
}) {
  return <dialog ref={dialog} className="precision-help" aria-labelledby="help-title">
    <h2 id="help-title">Using the workspace</h2>
    <dl>
      <dt>Model a part</dt>
      <dd>New part, New sketch, pick a datum plane, place points until the loop closes, Finish, then Extrude.</dd>
      <dt>Pointer</dt>
      <dd>Drag orbits, Shift-drag or right-drag pans, scroll zooms, click selects. Click a cube face for that view, or an on-model value to edit it.</dd>
      <dt>Keyboard, with the viewport focused</dt>
      <dd>Arrows pan, Shift + arrows orbit, + and - zoom, [ and ] step through whatever the selection filter allows.</dd>
      <dt>Keyboard, elsewhere</dt>
      <dd>Tab moves between areas. Arrows move inside the ribbon, view bars and tree; in the tree, Right reaches Show or Hide. Escape closes an editor, then puts the drawing tool away, then clears the selection.</dd>
      <dt>Documents</dt>
      <dd>Saving keeps the document in this browser's private storage, which clearing site data removes. Download keeps a copy as a file. Undo history lasts until the document is closed or the page reloads.</dd>
      <dt>What you are seeing</dt>
      <dd>Display meshes in millimeters, not exact B-rep solids. Sketches have no constraint solver. The sample is not a solved assembly.</dd>
    </dl>
    <h3>Shortcuts</h3>
    <label className="help-toggle">
      <input name="single-key-shortcuts" type="checkbox" checked={singleKeys} onChange={event => onSingleKeys(event.target.checked)} />
      Single-key shortcuts
    </label>
    <p className="help-note">Turn these off if speech input or a screen reader sends stray letters. {shortcutText({ key: 'z', mod: true })} style shortcuts stay on.</p>
    {groups.map(group => <table key={group.title}>
      <caption>{group.title}</caption>
      <tbody>{group.ids.map(id => {
        const shortcuts = (commands[id] as Command).shortcuts?.filter(item => item.mod || singleKeys).slice(0, 1) ?? [];
        return shortcuts.length ? <tr key={id}>
          <th scope="row">{commands[id].label}</th>
          <td>{shortcuts.map(item => <kbd key={item.key}>{shortcutText(item)}</kbd>)}</td>
        </tr> : null;
      })}</tbody>
    </table>)}
    {singleKeys && <table>
      <caption>Standard views</caption>
      <tbody><tr><th scope="row">Front, Back, Left, Right, Top, Bottom, Iso</th><td><kbd>1</kbd> to <kbd>7</kbd></td></tr></tbody>
    </table>}
    <form method="dialog"><button type="submit">Close</button></form>
  </dialog>;
}
