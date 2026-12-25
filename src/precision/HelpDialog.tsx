import { Fragment, type RefObject } from 'react';
import type { Command, Commands } from './commands';
import { shortcutText } from './keyboard';

/** Copied from the kernel package into public/, which a test keeps in step. */
const licenses = [['LICENSE_LGPL_21.txt', 'LGPL 2.1'], ['OCCT_LGPL_EXCEPTION.txt', 'Open CASCADE exception'], ['SOURCE.txt', 'Source and build steps']];

const groups: { title: string; ids: (keyof Commands)[] }[] = [
  { title: 'Documents and edits', ids: ['undo', 'redo', 'save', 'open', 'help'] },
  { title: 'Sketch tools', ids: ['newSketch', 'editSketch', 'select', 'line', 'rectangle', 'circle', 'arc', 'centerline', 'polygon', 'coordinates', 'dimension', 'fullyDefine', 'delete', 'closeProfile', 'finishSketch'] },
  { title: 'Features', ids: ['extrude', 'revolve', 'loft', 'editDepth', 'cut', 'hole', 'thread', 'keyway', 'ringGroove', 'sealGroove', 'bearingSeat', 'couplingSeat', 'linearPattern', 'circularPattern', 'mirror', 'fillet', 'chamfer', 'datumPlane'] },
  { title: 'View and selection', ids: ['fit', 'tree', 'references', 'parts', 'explode', 'visibility', 'filterBody', 'filterFace', 'filterEdge'] },
];

export function HelpDialog({ commands, dialog, singleKeys, onSingleKeys, toolLabels, onToolLabels }: {
  commands: Commands; dialog: RefObject<HTMLDialogElement | null>; singleKeys: boolean; onSingleKeys: (on: boolean) => void;
  toolLabels: boolean; onToolLabels: (on: boolean) => void;
}) {
  return <dialog ref={dialog} className="precision-help" aria-labelledby="help-title">
    {/* First in the dialog, so opening it puts focus here and not on a link further down. */}
    <form method="dialog" className="help-close"><button type="submit">Close</button></form>
    <h2 id="help-title">Using the workspace</h2>
    <dl>
      <dt>Start a design</dt>
      <dd>First say who it is for. Design for a person draws a body outline: pick the parts of the body (Forearm, wrist and fingers picks the usual wrap in one click), give the person's size from photo measuring, a simulated arm or standard proportions, and only the checks that matter there are listed. Standard robotics offers the rest: sketch a part, lay out a machine (an empty assembly with the drawing tools ready), measure something or use a starter, which records what it assumes and proposes a part plan. Saying what you are building is optional and records the requirements on a blank assembly, each marked as yours, inferred or assumed. An assembly also takes requirements of your own under Add a requirement.</dd>
      <dt>Measure something</dt>
      <dd>Type tape readings of a forearm: how far from the wrist crease, the way round and the width. The arm is drawn between the first and last reading, never past them, as a see-through reference that is not a part. Make test rings to try the numbers on the person and correct them. Measure arm, on the Assembly or Features tab, opens it in any design. Measurements are health information, left out of downloads and exports unless you include them. The one exception is the hand assist standard's exported parts, whose design sheet states the hand and wrist sizes, the forearm girth and the wearer's figures.</dd>
      <dt>Lay out a machine</dt>
      <dd>Layout, on the Assembly tab, draws the machine before its parts: links with joints where they meet, envelopes and tension cables, any number of each. Drag a point to reshape it and watch what each joint needs. Drag a motor from Standard parts onto a joint to mount it, drag it to another joint to move it, and Turn into part starts a part from a link that stays its length. The torques are a rough static estimate.</dd>
      <dt>Projects</dt>
      <dd>The project menu beside the title switches, creates and closes projects. Each keeps its own documents. Closing one moves it to Recent and deletes nothing; Undo straight afterwards reopens it.</dd>
      <dt>Cross-reference requirements</dt>
      <dd>References searches the standards, regulations, datasheets and library parts you import, plus the built-in advisory rules. Link one to a requirement, record whether it is met and why. The judgement is yours; nothing here certifies compliance.</dd>
      <dt>Use standard parts</dt>
      <dd>Standard parts holds screws, nuts, washers, bearings and motors with their published ratings. Insert one, state what the design asks of it under Check, and read the bill of materials. Add fasteners proposes screws for the clearance holes you have, and Size fasteners records the load on each screwed joint on its screws. Checks already judges every screwed joint by itself, from the weight and payload: the screws, and the material under their heads, a rough estimate. A check compares numbers; it does not certify a design.</dd>
      <dt>Model a part</dt>
      <dd>New part, New sketch, pick a datum plane, draw one closed loop or a circle, Finish, then Extrude or Revolve. For a Loft, finish a closed sketch on each of two or more spaced planes first. Circles inside the outline cut holes. Once there is a solid, a new sketch can also start on any flat face of it: click the face, or choose it from the list. Draw roughly: nothing needs a size to be drawn or extruded. Pull the handle on the model to set the depth, or type it beside the handle.</dd>
      <dt>3D print a part</dt>
      <dd>On a part, choose a Manufacturing process, then Print setup and checks: the printer, which way up, whether it fits (add the printers you have with their build volumes, and a part too large is shown with what you can do), thin walls and overhangs, and time and cost as ranges with what they assume, and the ways up compared. An estimate is not a quote, and a clean check does not promise a good print.</dd>
      <dt>Send it to a printer</dt>
      <dd>Export STL or 3MF checks that the mesh is a closed solid and saves it, standing as set for printing. Where PrusaSlicer is installed beside the local service, it can open the file there, or slice it for a time and filament estimate.</dd>
      <dt>Check how a part is made</dt>
      <dd>Machining, sheet metal, casting and molding are chosen the same way. Checks lists every need you stated and every check, each as Pass, Fail, Not checked or Out of date, with why, a way to see it and a suggested fix. Each process rule shows the measured value, the limit and where the limit comes from. Printer and machine profiles, in the setup, holds built-in limits with their sources and the ones you enter yourself. A rule that cannot be checked yet says so.</dd>
      <dt>Decide how parts are made</dt>
      <dd>Recommend fabrication, on a part with a material, proposes its process, heat treatment, finish and marking, each with its reason and what it rests on. Fabrication lookup, in the header, lists every custom part by its process label and says what each code means. The advice is a starting point, not an analysis.</dd>
      <dt>Proposals</dt>
      <dd>Propose… turns a description into changes for you to review. Accept, edit or reject each one; its card can undo that decision, and Undo steps back through decisions like any other edit. Dashed blue in the view is not built yet, and no proposed size has been analyzed.</dd>
      <dt>Draw freely</dt>
      <dd>Click or drag to draw. Clicks snap to points, edges, level and upright, and a line drawn level or upright, or a point put on an edge, stays that way. Type a number while a line, rectangle or circle is under way to set its exact size. Enter coordinates places points by number, without a pointer. With Select, drag blue geometry to move it; dark geometry holds still.</dd>
      <dt>Size and constrain a sketch</dt>
      <dd>Dimension is a tool: click a line, circle or arc for its size, two points, a point and a line or two parallel lines for a distance, or two other lines for an angle, then click where the value goes. A distance to the edge of a circle or arc is not supported yet: pick its center. Enter keeps the size as drawn, or type another. Drag a value to move it, click it to change it. For constraints, choose Select, pick geometry in the view or the list, then the constraint. Blue can still move, dark is fully defined, dashed red is over-defined.</dd>
      <dt>Fully define, when you want it</dt>
      <dd>Fully define (Shift+D) shows what is still free: arrows on each point and curve for what can still change (across, up, size or angle), and a dashed value for every size and position left, as drawn. Keep one as drawn, type another, or skip it; Keep all as drawn takes the rest. Positions are measured from the sketch's level and upright edges, or from the origin. Nothing waits for a fully defined sketch: close the list and carry on.</dd>
      <dt>Change a solid</dt>
      <dd>The Features tab groups tools by what they do: Extrude, Revolve and Loft add material, the first making the solid and each later one joined to it (a loft blends through its profiles in the order its panel lists them), Cut and Hole remove it, Fillet and Chamfer change edges. Cut removes a sketched profile; draw it on the Sketch tab, or start with Cut. Hole, Fillet and Chamfer take the face or edge already selected, or one you click or choose from a list, and show the result before you keep it. A hole lands where you click at a default size: drag it, and type its size beside it, or open Exact values. Double-click a feature in the tree to edit it.</dd>
      <dt>Assemble parts</dt>
      <dd>New assembly, then Insert component. The first component is anchored: it stays put. Drag any other part onto another to join them, or choose Mate and click a face, hole or straight edge on each; the part turns to fit, and the chip at the pointer offers what the joint can be: Rests on, Turns about this hole, Slides along this edge, or Fixed. Set range by dragging takes a turning or sliding joint to each end stop. The Mate form does the same by exact points from the keyboard. Right-click a part to anchor it. Drag a mated part to move its joint, or select the mate and use its slider or exact value. Undo takes back each step, and Delete removes the selected mate or component. Point at a part, or at a row of the tree, to see what goes with it, how it can still move and which mates join it; dragging it tries that out. Only open chains are solved, and joints are not checked for collisions as they move.</dd>
      <dt>Check how parts fit</dt>
      <dd>Check fit, on the Analyze tab of an assembly, finds parts that share material, and holes in parts that meet but are not on one axis. Each is listed in Checks with the parts involved and a Show me that marks it in the assembly. The result says Out of date once a part or a mate changes. Download STEP, in the same panel, saves the whole assembly with every part named and in place; it warns about what is unchecked or failing and still saves.</dd>
      <dt>Wire parts</dt>
      <dd>In a part, Connector places a named plug with its pins on a face. In an assembly, Wiring connects pins into nets, routes each cable, draws it as thick as its wires make it, checks it against the exact solid of every part (a cable through a part needs an opening in it; pin a point on the part for a hole or groove to review), checks its bends and length over the travel of the joints, and exports a bill of materials and a WireViz file. Current and voltage drop are not analyzed.</dd>
      <dt>Motion</dt>
      <dd>Each component is Anchor (it does not move), Static (held to its parent), Driven (an actuator moves it) or Free (it moves passively or floats). Set it with Motion role, or Motion on a mate. A driven mate records speed and range; a motor that drives it is checked against them. Preview motion sweeps every driven and free joint and saves nothing: no forces or collisions.</dd>
      <dt>Pointer</dt>
      <dd>Drag orbits (Alt-drag while drawing), Shift-drag or right-drag pans, scroll zooms, click selects. Click a cube face for that view, or an on-model value to edit it.</dd>
      <dt>Keyboard, with the viewport focused</dt>
      <dd>Arrows pan, Shift + arrows orbit, + and - zoom, [ and ] step through whatever the selection filter allows.</dd>
      <dt>Keyboard, elsewhere</dt>
      <dd>Tab moves between areas. Arrows move inside the ribbon, its tabs, the view bars and the tree; in the tree, Right reaches Show or Hide. Escape closes an editor, then steps back through a sketch: the unfinished shape, the tool, the selection, then an empty sketch.</dd>
      <dt>Documents</dt>
      <dd>{window.mechaflowProject
        ? "Saving keeps the document in the project's folder inside your workspace folder. Export writes a copy wherever you choose."
        : "Saving keeps the document in the project, in this browser's private storage, which clearing site data removes. Download keeps a copy as a file."} Undo history lasts until the document is closed or the page reloads.</dd>
      <dt>What you are seeing</dt>
      <dd>Millimeter geometry. Parts with a cut, hole, fillet or chamfer are exact OpenCascade solids; other shapes are display meshes. The sample is not a solved assembly.</dd>
      <dt>Icons</dt>
      <dd><a href="https://lucide.dev" target="_blank" rel="noreferrer">Lucide</a>, ISC, with a few CAD glyphs of our own. <a href="/licenses/lucide.txt" target="_blank" rel="noreferrer">License and notices</a>.</dd>
      <dt>Constraint solver</dt>
      <dd>FreeCAD's PlaneGCS through <a href="https://github.com/Salusoft89/planegcs" target="_blank" rel="noreferrer">planegcs</a>, LGPL 2.0 or later. <a href="/licenses/planegcs.txt" target="_blank" rel="noreferrer">License and notices</a>.</dd>
      <dt>Photo measuring</dt>
      <dd><a href="https://opencv.org" target="_blank" rel="noreferrer">OpenCV</a>, Apache 2.0, through <a href="https://github.com/TechStark/opencv-js" target="_blank" rel="noreferrer">opencv-js</a>. It runs on this computer. <a href="/licenses/opencv.txt" target="_blank" rel="noreferrer">License and notices</a>.</dd>
      <dt>Simulated hand</dt>
      <dd>Bones from <a href="https://github.com/MyoHub/myo_sim" target="_blank" rel="noreferrer">MyoHand</a>, Apache 2.0, under a skin from <a href="https://github.com/makehumancommunity/makehuman" target="_blank" rel="noreferrer">MakeHuman</a>, CC0 1.0. <a href="/licenses/lifelike-hand.txt" target="_blank" rel="noreferrer">License and notices</a>.</dd>
      <dt>Simulated body</dt>
      <dd>The skin, joints and weights of the <a href="https://github.com/makehumancommunity/makehuman" target="_blank" rel="noreferrer">MakeHuman</a> base mesh, CC0 1.0. <a href="/licenses/lifelike-body.txt" target="_blank" rel="noreferrer">License and notices</a>.</dd>
      <dt>Geometry kernel</dt>
      <dd>This app uses facilities of the Open CASCADE Technology software, LGPL 2.1 with exception, through <a href="https://github.com/andymai/occt-wasm" target="_blank" rel="noreferrer">occt-wasm</a>. {licenses.map(([file, name], i) =>
        <Fragment key={file}>{i > 0 && ', '}<a href={`/licenses/occt-wasm/${file}`} target="_blank" rel="noreferrer">{name}</a></Fragment>)}.</dd>
    </dl>
    <h3>Tools</h3>
    <label className="help-toggle">
      <input name="tool-labels" type="checkbox" checked={toolLabels} onChange={event => onToolLabels(event.target.checked)} />
      Show labels on all tools
    </label>
    <p className="help-note">For reading a tool’s name instead of knowing its shape.</p>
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
  </dialog>;
}
