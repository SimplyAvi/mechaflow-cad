# Frontend development

The first MechaFlow CAD frontend is a Vite, React, and TypeScript application. It is intentionally lightweight and uses local CSS so a formal design system can replace the visual layer later.

## What the cockpit demonstrates

The cockpit is useful before FreeCAD, KiCad, FEA, or supplier workers exist. It opens as a visual CAD authoring cockpit: a large SVG-based XYZ workspace, one "What are you building?" entry, compact project and model browsing on the left, and selected-part context on the right. Users can choose working units, create editable visual primitives, assemble robot or machine links, place motors and connectors, route visible wiring, and save the authored model as `.mfcad.json`. Advanced analysis, manufacturing, reporting, and backend handoff panels are grouped behind mode buttons instead of appearing as a startup checklist.

It includes mocked orchestration data for:

- Opening a bundled robot arm visual MVP with a wrist gripper.
- Viewing an interactive visual CAD workspace with XYZ grid lines, axis labels, orbit, pan, zoom, yaw, pitch, and explode controls.
- Selecting actual robot-arm parts directly on the canvas or from the assembly tree with unmistakable canvas, model-tree, selected-part-card, and inspector highlighting.
- Choosing project units across millimeters, centimeters, meters, and inches while storing backend geometry in millimeters.
- Creating and editing visual primitives for base plates, beams, cylinder joints, brackets, motors, connectors, electronics, and tool plates.
- Editing selected geometry dimensions, XYZ position, Z rotation, material, manufacturing process, parent part, and joint type.
- Routing visible wire harness polylines between parts with persisted endpoints, connector placeholders, wire segments, BOM rows, and review-required routing evidence.
- Preserving the active task while comparing compatible material and manufacturing substitutions.
- Previewing backend substitution effects before apply, with non-persisted preview panels clearly separated from persisted project mutation.
- Keeping payload capability and safety factor under review until a backend worker supplies a task-independent rating.
- Showing a prominent selected-part detail card near the canvas with part name, purpose, primitive role, dimensions, material and process rationale, weight or review-required mass, cost or review-required cost, stress or capability state, source confidence, task thresholds, load cases, constraints, wiring or serviceability criteria, demo-estimate labels, and review-required warnings.
- Showing selected-part and selected-assembly pre-solver analysis readiness with explicit load cases, constraints, material provenance, thermal guidance, expected FreeCAD, Gmsh, and CalculiX artifacts, and review-required notes. Assembly fallback previews aggregate included parts and do not copy part-level demo estimates.
- Showing a professional analysis job queue panel with pending, running, completed, failed, solver-unavailable, and review-required states; local/cloud recommendation copy; planning-only cost and wait estimates; cached reports; and downloadable local artifact links when available.
- Triggering the FastAPI local pre-solver runner when `VITE_API_BASE_URL` points at the backend. The button creates a persisted review-required artifact and keeps it labeled as not FEA.
- Inspecting local FreeCAD, Gmsh, and CalculiX availability through the solver-readiness endpoint, then running a deterministic CalculiX fixture boundary when available or showing exact missing-tool guidance when unavailable.
- Exporting and importing portable `.mfcad.json` project files directly in the browser or through a connected FastAPI backend or desktop mock API.
- Reviewing BOM, cost, manufacturing, and lead-time panels where substitutions visibly change ranged estimates without inventing exact quotes.
- Surfacing a wiring/electronics workflow with route summaries, connector details, linked electronics, wire segments, harness BOM additions, heuristic clearance and bend-radius evidence, and a simple route diagram.
- Mirroring the backend project, panel-data, wiring review, modification preview, report, catalog, and metadata contracts.

## Visual-authoring user flow

1. Launch the app, choose `Classic cockpit`, and start in its visual CAD workspace. Orbit, pan, zoom, explode, or click a concrete part before opening any advanced panel.
2. Confirm selection is visible in the canvas, model tree, selected-part detail card, and inspector. Use keyboard focus plus Enter or Space to select a canvas part accessibly.
3. Choose working units in Design mode. Values are displayed in the selected units while project JSON stores millimeter geometry for backend consistency.
4. Create parts from the canvas CAD tool palette or primitive palette, then label the selected part and edit length, width, height, XYZ position, rotation, material, process, parent, and joint type.
5. Place motors, connector blocks, electronics, and tool plates, then route visible harness polylines between parts. These routes persist as connector, wire segment, route, and BOM data but remain review-required for real electrical and CAD validation.
6. Answer `What are you building?` with a sentence and click `Start design`. The app offers kinds of arm, hand or car, ending in `Something else`, shows the requirements it read, and `Create blank design` starts a project with no parts; choosing a kind is optional. Each requirement is marked as yours, inferred, or assumed. The 3D workspace offers the same entry below the question of who the design is for and under Standard robotics, on its start screen and under `New design…` (see [starting a design](workspace.md#starting-a-design)). Domain templates live in `src/intent/templates.ts`.
7. Add reference photos or images with upload or drag/drop. Images are treated as local reference metadata only in this slice. The UI does not claim photo-to-CAD reconstruction, FEA, supplier quotes, or electrical validation.
8. Use the left sidebar to open an existing `.mfcad.json` project through the offline client path, local desktop mock, or backend, reopen the recent project, or load one of the repository-local ready examples.
9. Stay in Design mode for model tree, part selection, and authoring tools. Switch to Analysis for solver readiness and job queue, Manufacturing for BOM, make or buy paths, wiring and electronics, Reports for advisory reports and project import/export, and Backend for API handoff details.
10. Ready examples in this slice are repository-local MIT seed data. No external CAD assets were imported, so no third-party attribution is required beyond the local seed notes.

Screenshot evidence for the visual CAD authoring MVP is stored at `docs/screenshots/visual-cad-authoring-mvp.png` and `docs/screenshots/visual-cad-authoring-tools.png`.

## 3D workspace

The app opens in the WebGL 3D workspace. The classic cockpit described above is at `?workspace=cockpit`, linked from the workspace header as `Classic cockpit`.

The workspace lives in `src/precision/`. A part is modeled by picking a datum plane, drawing one closed loop of lines and arcs, or a circle, and extruding or revolving it, or by blending several such profiles with a [loft](#lofts). Circles inside the outline become holes. Geometry is drawn freely with the line, rectangle, circle, arc and polygon tools, by clicking or dragging, with no number fields; an arc dragged from start to end takes one more click for its bulge. Alt-drag orbits while a drawing tool is on. Clicks snap to points, edges, level, upright and a 1 mm grid, and a line drawn level or upright, or a point put on an edge, keeps that relation, marked beside it. Typing a number while a line, rectangle or circle is under way sets its exact size, and Enter coordinates (U) places points by U and V without a pointer. Free geometry can be dragged with Select. Dimension is a tool: pick a line, circle or arc for its size; two points, a point and a line, or two parallel lines for a distance; or two other lines for an angle; click where the value goes, and Enter keeps the size as drawn; a value can be dragged elsewhere or clicked to change. A distance to a line is measured square to it, past its ends if need be; between two lines it also keeps them parallel. Lines within half a degree of parallel count as parallel. A distance to the edge of a circle or arc is not supported yet: the panel says so and keeps the first pick. The Centerline tool draws a construction line to revolve about. Constraints are applied to selected geometry. The sketch and each element show whether they are under-defined (with the sizes or positions left), fully defined or over-defined, and none of that blocks extruding; see [sketch constraint solver](sketch-solver.md).

**Fully define** (Constrain group, Shift+D) is only ever opened by the user. It lists, under each curve, the sizes and positions still free, marks each point and curve with arrows for what is still free (across, up, size or angle), lights up what is free, and draws one dashed suggestion for each freedom at the value as drawn. Keep as drawn takes one, Type value opens the value box beside it, Skip leaves it free, and Keep all as drawn takes every one not skipped, each as one undo step. Positions are measured across and up from the sketch's level and upright edges, falling back to the origin, or from the origin alone; where the drawing already lines up, a relation is offered in place of a zero distance. A dashed value clicked on the drawing finds its row, and a row pointed at lights its geometry. Selecting and dragging keep working while it is open; a drawing or dimension tool (also one that undo or redo puts back in hand), Escape or finishing the sketch closes it, and nothing waits for a defined sketch.

A sketch can also lie on a plane of the part's own, and once there is a solid on any flat face of it: click the face (it lights up under the pointer), choose it under **Or a flat face**, or select it first and use **Sketch on this face**. A sketch on a face is drawn head-on, and stays on that face when an earlier depth changes. A finished sketch on a solid offers **Extrude**, to add another boss, **Revolve**, **Loft** (once two sketches are waiting) and **Cut**; only a sketch started from Cut goes straight to the cut. A boss must touch the solid and add to it, so a part stays one piece. **Revolve** turns the profile about a centerline or a straight side of the profile, chosen in the panel or clicked in the view; the swept shape is previewed, and its angle is set in the field, by dragging the handle on its rim (5° steps), or with the arrow keys on the handle (1°, Page Up and Page Down 15°). An added boss or a revolve is edited, and a boss removed, from its row in the tree.

Values sit on the model before they are kept: Extrude and Edit depth have a handle to pull and a depth box beside it, a hole can be dragged across its face with its size beside it, a fillet or chamfer shows its radius or distance on the edge, and each previews the result. A new hole needs no numbers; its position, screw size and diameter are under Exact values. Its position can be dimensioned from one or two straight edges of its face, by clicking an edge and accepting the distance; the hole then keeps each distance, on its side of the edge, when an edge moves, until it is moved by hand. An edge parallel to one that already holds the hole replaces it, and the panel says so. The depth and the sketch dimensions can also be edited from the values shown on the model, and the feature tree shares its selection with the viewport. Cut, Hole, Seal groove, Fillet, Chamfer, patterns and Mirror change the solid as exact B-rep features built by the [geometry kernel](geometry-kernel.md). See [planes, patterns and threads](#planes-patterns-and-threads). Existing screws, bearings and motors are inserted from the [standard parts](standard-parts.md) library.

It renders solids from analytic primitives and extruded profiles, with orbit, pan, zoom, Fit, standard views, an orientation cube, click and keyboard selection, and an exploded view. Parts with a feature the kernel builds (anything past the first extrusion, a revolve, a loft, a plane or a sketch on a face) are exact solids tessellated for display; other shapes are display meshes only. While the kernel builds a new version of a component's part, the view keeps drawing the solid that component last had, which cannot be picked until the new one is built, and a note above the view buttons names what is being built. It does not talk to the backend.

Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z undo and redo, per open document, and step by step inside a sketch; history is kept in memory only. Every command is defined once in `commands.ts`, which drives the ribbon, the tooltips, the hotkeys and the list of shortcuts under Help, where single-key shortcuts can be turned off. A selection filter picks bodies, faces or edges of the solids shown.

### Lofts

**Loft**, beside Extrude and Revolve, blends closed sketches on spaced planes into one solid. Draw each profile, finishing one before starting the next: a finished sketch that waits to be used does not stop another. Put the profiles on their own planes with **Datum plane** (an offset from a datum plane or a face), or on faces of the solid. The panel ticks the waiting sketches and lists them in the order their planes follow one another; tick or clear a sketch, and use the arrows to change the order. The chosen profiles are lit in the view, and a solid that already covers them is shown through. Profiles with circles inside them make a hollow loft when each has the same number.

The loft is checked by the kernel before it is added: the profiles need a plane each, parallel ones listed in order. It is edited from its row in the tree, or from the selected solid when it is the first one, and can take a sketch drawn after it: that sketch, with its plane, then moves up in the history to come before the loft. Removing an added loft removes its sketches too. The history itself cannot be reordered by hand, for lofts as for every other feature.

### Command ribbon

A slim bar under the header holds the commands of the whole document, and the ribbon below it holds only modeling commands. The ribbon follows the grouping that established mechanical CAD tools use; each tooltip names its tab and group:

| Tab | Shown for | Groups |
| --- | --- | --- |
| Features | parts | Add material, Remove material, Pattern, Edges, Reference, Body |
| Sketch | parts | Sketch, Draw and Body, or Sketch, Draw and Constrain while sketching |
| Assembly | assemblies | Layout, Components, Position, Fasteners, Explode & motion, Electrical, Body |
| Analyze | parts and assemblies | Studies, Check, Rationale |
| Car lab | the car lab's tab | Guide, Export, Rationale |

While the car lab's document tab is shown, the Car lab tab is the ribbon's only tab and the command bar is left out, since their commands act on a design that is not in view; the design's tab brings both back ([the MF-1 car](car.md#in-the-app)).

Every command has an icon and one of three sizes: the main command of a group is large, with its label under the icon; the rest sit two high with the label beside it; the drawing tools and sketch relations, and New screw, New pin, New fitting, New shaft, Open, Save, Download, Undo and Redo on the command bar and Fit, Tree and References on the view bar, are icons alone, named in their tooltip and accessible name. **Show labels on all tools**, under Help, puts the words back on those too, for whoever reads rather than knows the shapes; it is kept with the browser or desktop profile. On a narrow screen, which has no tooltips, every command shows its label and the bar and ribbon scroll sideways in one row, ribbon first. The icons are [Lucide](https://lucide.dev) (ISC, [notice](../public/licenses/lucide.txt)); the few CAD actions Lucide lacks are drawn on the same grid and stroke in `cadIcons.ts`. Icons of commands that draw, constrain, or make or change solid geometry are blue, the others graphite.

The command bar holds New design, New part, New assembly, [New screw](standard-parts.md#a-hole-made-for-a-screw), [New pin](standard-parts.md#pins), [New fitting](standard-parts.md#inserts-rivets-springs-and-couplings), [New shaft](shafts.md), Open, Save and Download; Undo and Redo; Propose, Proposals and Part tree; Standard parts (parts only; an assembly has it on its tab), 2D drawing and Sourcing; and the Learning switch. A sketch leaves only Undo, Redo and Learning there. Fit, Tree and References are on the bar over the view beside the standard views, and the unit system and display units are in the status bar.

With nothing open, commands that have nothing to act on are left out rather than greyed, as are tabs that would be empty. Otherwise a command that cannot run stays, and says why.

The ribbon opens the tab for the next step: Sketch for an empty part or an open sketch, Features once there is something to build on, Assembly for an assembly. A tab picked by hand stays until the document or that next step changes. A face or edge selected in the view is taken as the start of a new Hole, Seal groove, Thread, Keyway, Ring groove, Bearing seat, Coupling end, Datum plane, Fillet or Chamfer.

### Planes, patterns and threads

**Polygon** (G) draws a regular polygon of 3 to 64 sides from its center, sized to a corner or to the middle of a flat. It stays regular while it is edited: its corners are held on a dashed guide circle and its sides equal, so it has four degrees of freedom (position, size and turn). Sized across flats, a second guide circle touches the sides, ready for an across-flats dimension. Guide circles are never part of the profile.

**Datum plane** makes a plane offset from a datum plane, another plane or a flat face, or through three points: corners of the solid or points of a sketch. The panel shows the plane before it is made. A new sketch can start on it from the plane's own panel, the plane buttons or a click in the view. A profile drawn above the solid cuts back down into it, and **Cut the other way** turns a blind cut around.

**Linear pattern**, **Circular pattern** and **Mirror** copy cuts, holes and other patterns. Choose what to copy by ticking it or clicking it on the model. A linear pattern runs along X, Y, Z or a straight edge, optionally in a second direction; a circular one turns about X, Y, Z or a round face; a mirror reflects about a plane or a flat face. The outlines of the copies are drawn before the feature is made. Every copy must remove material, or the panel says which one does not. A pattern makes at most 200 copies in all, counting every copy of a pattern it copies.

**Seal groove** cuts an O-ring or gasket groove in a flat face, or round a shaft or bore, sized from its standard, and checks its squeeze and fit: see [seal grooves](seals.md).

**Thread** records a cosmetic thread on a hole or shaft: a standard size (ISO metric coarse and fine, UNC, UNF) and its length, full or measured from either end. The size a hole was drilled to be tapped for is offered first. The thread is drawn on the model and called out on the [2D drawing](drawings.md); the solid and its exports keep the drilled or turned diameter.

**Keyway** and **Ring groove** cut a seat for a standard parallel key or retaining ring into a round shaft or bore, sized by its diameter, and say whether it takes a stated load. See [shafts](shafts.md).

**Coupling end** turns the end of a round shaft to the bore of a jaw coupling, the depth it goes into the hub. See [standard parts](standard-parts.md#inserts-rivets-springs-and-couplings).

**Bearing seat** cuts a bore with a shoulder in a flat face, or a journal on a shaft, sized and fitted for a standard ball bearing. See [bearing seats](bearing-seats.md).

All of these stay in the feature tree: double-click to edit, and what is built on a feature must be removed before it.

### Proposals

`Propose…` takes a sentence and starts a blank part or assembly holding proposed changes; nothing is applied until you accept it. The review queue shows each proposal's changes, its reason and its inputs, marked as said by you, default or set by you. `Accept`, `Edit` and `Reject` decide it. A decided card offers `Undo accept` or `Undo reject`, and Ctrl/Cmd+Z steps back through decisions like any other edit. Undecided geometry is drawn dashed and translucent, and cannot be selected.

Two recipes read a sentence: a mounting plate with four ISO 273 clearance holes (M3 to M6), and a revolute joint with a NEMA 17 or NEMA 23 motor mount and a link. They read sizes from the sentence by simple rules, not a language model. Proposed sizes are starting values that no analysis has checked, and the joint is a revolute mate that can be moved once accepted. A [forearm cuff](measuring.md#forearm-cuff) is proposed from a measured arm instead. See [proposals](document-schema.md#proposals).

### Assemblies

**Insert component** adds saved parts to an assembly, one at a time, [placed where you point](#placing-a-part); the first one is anchored, unless the assembly has a [layout](layout.md#motors-and-parts), which also changes what dragging a part that stands on it does. A join of sizes that do not suit each other [says so](standard-parts.md#sizes-of-joined-parts) without stopping it. **Anchor** (also on a part's right-click menu, or the menu key with the part selected) keeps a component where it is, marks it in the view and the tree, and lets other parts be dragged to it. **Drag any part that nothing anchors** and it moves across the view, with whatever is mated to it, and the camera stays still; a part that is anchored or fully mated is not picked up, and dragging it orbits as before. **Drop it onto another part**, or bring a face or hole of it near one of another's, and they join with a live preview (Alt-drag moves without joining): releasing mates them, turning the dragged part to fit, as one Undo step. **Mate** also takes a click on a face, hole or straight edge of the part that moves and then one of the same kind on the part it joins to. [Joints by picking](#joints-by-picking) says what each makes. The form stays for exact values and the keyboard: it chooses only the selected component for the user, never a pair. **Mate** by form joins a point on one component (its center, a face center or a placed port) to a point on another as fastened, revolute, slider, cylindrical or planar, with optional limits. The moving component is brought onto the base point and is not turned. Drag a mated part to move its joint, or select the mate and use its slider or exact value. **Explode** separates components along their mate axes. Each custom part takes a material, standard parts count their published mass, and the assembly shows its degrees of freedom, mass and center of mass. **Size fasteners** queues a [load check for each screwed joint](standard-parts.md#sizing-a-joint). Inserting, mating, each joint move, grounding and removing are each one undo step, and Delete removes the selected mate or component. The solver and its limits are described under [mates](document-schema.md#mates). Electrical connectors are added to parts and wired in the assembly; see [wiring](wiring-electronics.md#harness-design-in-the-3d-workspace).

#### Placing a part

A part that is inserted (a saved part, a library part, or the part of a tree node not yet placed) rides the cursor, see-through, and is recorded only when it is put down. Click in the view to put it there, standing on the floor. Over a face or hole of a placed part it is met against it, with the [inferred joint](#joints-by-picking) that clicking would make shown in a line (Alt places without mating); the insert and the mate are one Undo step. Over a joint of a [layout](layout.md#motors-and-parts) it is mounted there instead. **Escape** puts it at the origin.

The bar under the view turns it by quarters about X, Y or Z (Shift turns back), shows and takes its exact position, and has **Place**, **At origin** and **Don’t insert**. From the view, the keys X, Y and Z turn it (with single-key shortcuts on), the arrows move it 10 mm (Shift 1 mm), Page Up and Page Down raise and lower it, Enter places it and Delete puts it away. A quantity of more than one is placed one after another.

A part can also be **dragged into the view** from the Standard parts panel, My library, or the saved parts in the Files view. The view is outlined, the part follows the pointer and snaps the same way, and dropping it places it. Dropped with no assembly open, it starts one. The buttons that insert do the same without a pointer.

**Relationships you can see.** Point at a part in the view, step to it with the bracket keys, or point at or focus its row (or a mate's) in the tree, and the view shows how it is joined before anything moves:

- The parts that go with it tint violet as one group: what a drag of it would move. For a part a drag cannot move, such as an anchored one, the group is the parts held rigidly to it. A selected part keeps its amber and takes a violet outline.
- The freedom left at the joint a drag would move: a ring where it turns, cut down to the joint's limits with a dot where it is now, and an arrow for each way it can still slide.
- A thin line joins the mated faces of each mate on the part, through the joint, and outlines the faces.
- A line of words at the top of the view says it, such as "Upper arm turns on Base plate, ±90°". The same sentence is under each mate's name in the tree; ranges are of the moving part, in the document's units.

Dragging is always a safe test: a joint drag, a carry and a snap are each one step that Undo takes back, and Escape drops a drag without keeping it. The overlay is off while sketching, while faces are being picked, while the view is exploded and over a study result. A closed loop of mates is not solved, so it shows no freedom.

![Hovering an upper arm: the parts that move with it tinted, the turn it has left and the line to its mates](screenshots/relationships-hover.png)

Every component is marked **Anchored**, **Static**, **Driven** or **Free** in the view, the tree and the inspector. **Motion role** on a component, or **Motion** on a mate, sets it. A driven mate records a speed and range, which a motor that drives it is checked against ([motor torque](motor-torque.md)). **Preview motion** sweeps the driven and free joints without saving anything; with reduced motion it moves only by its slider. See [motion](document-schema.md#motion).

![Components marked Ground, Driven, Free and Static](screenshots/motion-roles.png)

![A selected revolute mate with its axis drawn on the model](screenshots/assembly-joint-selected.png)

### Joints by picking

Picking two pieces of geometry, or dropping a part onto another, makes the joint at once and opens a chip at the pointer that names it in words. Choosing another joint there changes what is left free without moving the part, and stays the same Undo step.

| Picked | Inferred | Also offered | Axis |
| --- | --- | --- | --- |
| Two faces | **Rests on** (planar): slides and turns on the face | Fixed | the face |
| Two holes, or a shaft and a hole | **Turns about this hole**, or **shaft** when a shaft was picked (revolute) | Turns and slides, Fixed | the picked hole |
| Two straight edges | **Slides along this edge** (slider) | Fixed | the picked edge |

The part keeps its place along the face, axis or edge. Two holes that would fill the same space are stacked end to end, on every hole-to-hole pick and drop (on the side the moving part is already on, or on top when the two are level), so a part never passes through the one it lands on. An edge joint turns the part about the edge when it would otherwise sit inside the other. A drop takes a shaft or hole brought onto another's axis first, then whatever is under the pointer, then a face brought close to a face.

**Set range by dragging**, on the chip or on a turning or sliding mate, sets its limits by hand: drag the part to one end stop and let go, then to the other. Both stops are drawn as see-through ghosts, the part returns to where it was, or to the nearer stop when it was outside the new range (the message says so), and the limits are one Undo step; two stops on a turning joint a full turn or more apart clear its limits, and it is said to turn freely. Escape cancels. The mate's **Limits** fields stay the exact and keyboard way.

### Studies

Each component, and each modeled part, can have a [study](document-schema.md#studies): what holds it and what loads it. Start one from the status shown beside it in the tree, the selected solid's panel, or **Study** in the ribbon. The study panel lists what is still needed, takes fixtures and loads on named faces or mates, and can propose them for review with where each came from and why. A complete study reads **Defined, not solved** until the [part solver](part-solver.md) solves it. Parts that stopped matching it, such as a removed face or mate, are flagged as broken. Standard library parts are checked against their rated limits instead and get no study.

**Decisions** records what was considered at a design choice and why one option won, and **Report** turns those records into a Markdown or PDF write-up. See [decision records and the rationale report](design-rationale.md).

**2D drawing** draws the open part for a machinist, dimensioned from datums, with a section and a title block, and saves it as PDF, DXF or SVG. See [2D manufacturing drawings](drawings.md).

![A study of a mated component, with its fixtures, loads and status](screenshots/study-defined.png)

### Design tree

The left panel is one **Design tree** with a tab strip, and one tab shows at a time under it so none pushes another out of sight. **Tree** is what the open document is made of: for a part its features, for an assembly its components (a custom part opens to its features with Right or its arrow, and Left closes it), then its fasteners (the standard screws, pins, nuts, washers, inserts, rivets and springs), then its mates. **Plan** is the system tree the design was broken down into, and comes forward when a breakdown is accepted. **Requirements** are what the design has to meet. A document that has no plan and no requirements shows the Tree alone, without tabs. Each document keeps the tab it was left on. The strip of open documents above the workspace is labelled **Open**. A row's end is left free for a check result.

### Part tree

Starting a design of a kind with a template (industrial arm, human or prosthetic arm, anatomical hand, robot gripper) also proposes its system tree; `Part tree` in the command bar proposes it for a design that has none. The queue shows it as one tree: accept a node, a node with everything below it, or the whole tree, and set each node's fidelity target. Every node names the template and requirements that produced it. Accepted nodes appear in the model tree as empty parts and subassemblies; standard parts are marked, and each can be filled from the [standard parts](standard-parts.md#the-part-tree) library. Accepting shapes, places and analyzes nothing else.

`Open part` on a selected part node (or a double-click in the tree) opens its Part document, which starts empty from the copy the design pins and is kept once saved; a standard part with nothing chosen is opened the same way to model its outline, and a chosen library part is bought as it is, so it is not opened. The part leads back with `Back to design`. A saved solid can then be put in the assembly with `Place in assembly`, where it is mated like any component. The tree marks each node `Modeled` or `Placed`. `Open part` also works on a selected component.

### Documents

Work is organized as isolated Part and Assembly documents, each in its own tab; the viewport shows only the active one. You can create, rename, save, open and download documents, or open the built-in sample assembly.

- Documents belong to the current [project](workspace.md); the header's project switcher changes it.
- **Save** (Ctrl/Cmd+S) writes to the project in the browser's private storage for this origin (OPFS). It survives reload, is separate per origin and port, and is removed when site data is cleared. The last saved document reopens on load. A save never overwrites a version that another window saved in the meantime.
- **Download** writes the active document as a native `.mfpart.json` or `.mfassembly.json` file, and **Open** reads one back. Body measurements are [left out unless included](measuring.md#privacy).
- An assembly embeds the exact part versions its instances pin. `documents.ts` holds the model, `documentFile.ts` its validation ([document schema](document-schema.md), shared with the backend), and `savedDocuments.ts` the content-addressed layout (`project.mfproject.json`, `documents/index.json`, `versions/<id hash>/<content hash>`).

`SceneController` owns the renderer and camera for one canvas: `SolidPart[]` goes in (canonical millimeters, Z up) and selection comes out. Each route is its own chunk, so the cockpit loads no Three.js and the workspace loads none of the cockpit's styles.

## Install

Use Node.js matching `^22.22.2 || ^24.15.0 || >=26.0.0`, as declared in `package.json`.

```sh
npm ci
```

## Configurable ports

Developers often run multiple local projects, so choose ports explicitly when possible. The frontend accepts both short local names and the backend handoff names.

Frontend variables:

- `MECHAFLOW_FRONTEND_PORT`: preferred frontend dev or preview port.
- `FRONTEND_PORT`: shorter alias.
- `PORT`: fallback frontend port understood by many hosts.
- `MECHAFLOW_FRONTEND_HOST` or `FRONTEND_HOST`: host bind address, default `127.0.0.1`.

Mock or real backend variables:

- `MECHAFLOW_API_PORT`: preferred API port when using the backend scaffold.
- `BACKEND_PORT`: shorter mock-backend alias.
- `API_PORT`: fallback mock API alias.
- `MECHAFLOW_API_HOST` or `BACKEND_HOST`: host bind address, default `127.0.0.1`.
- `MECHAFLOW_CORS_ORIGINS`: comma-separated browser origins allowed by the Node mock, defaulting to Vite on `127.0.0.1:5173` and `localhost:5173`.

Vite is configured with `strictPort: true`. If the selected frontend port is busy, startup fails clearly instead of silently moving to another port. Pick another port with `MECHAFLOW_FRONTEND_PORT`, `FRONTEND_PORT`, or use the helper below.

Find currently unused local ports:

```sh
npm run ports:find
```

Example with explicit ports:

```sh
MECHAFLOW_API_PORT=7331 MECHAFLOW_FRONTEND_PORT=7332 npm run dev:full
```

If either port is busy, choose another pair:

```sh
PORT_COUNT=4 npm run ports:find
```

## Open as a local desktop app

The captain-friendly desktop path starts the mock API, Vite frontend, and Electron shell in one command:

```sh
npm start
```

`npm run desktop:macos:shortcut` installs a double-clickable macOS `.command` launcher for the same path. See [Desktop demo](desktop.md) for visual test steps, toolchain rationale, and the smoke check.

## Run only the frontend

The frontend can run without a backend by using bundled backend-shaped mock panel data:

```sh
MECHAFLOW_FRONTEND_PORT=7332 npm run dev
```

Open the URL printed by Vite.

## Run frontend and mock backend together

Use the integrated local stack for frontend-to-backend development:

```sh
MECHAFLOW_API_PORT=7331 MECHAFLOW_FRONTEND_PORT=7332 npm run dev:full
```

This starts:

- Mock API at `http://127.0.0.1:$MECHAFLOW_API_PORT`.
- Vite frontend at `http://127.0.0.1:$MECHAFLOW_FRONTEND_PORT`.
- `VITE_API_BASE_URL` wired to the mock API.

You can also run both processes manually:

```sh
MECHAFLOW_API_PORT=7331 MECHAFLOW_CORS_ORIGINS=http://127.0.0.1:7332 npm run mock:api
VITE_API_BASE_URL=http://127.0.0.1:7331 MECHAFLOW_FRONTEND_PORT=7332 npm run dev
```

`npm run dev:full` supplies its selected frontend origin to the mock automatically.
Browser mutation requests to the mock must come from an origin allowed by `MECHAFLOW_CORS_ORIGINS`, and
JSON mutation bodies must use `Content-Type: application/json`.

## Checks and tests

Type-check and build:

```sh
npm run build
```

Unit and component tests:

```sh
npm test
```

Desktop shell smoke test:

```sh
npm run desktop:smoke
```

End-to-end local smoke test:

```sh
npm run smoke
```

The smoke test chooses unused ports unless `MECHAFLOW_API_PORT` and `MECHAFLOW_FRONTEND_PORT` are set. It starts the mock backend, verifies `/health`, `/api/metadata`, and `/api/projects/sample/panel-data`, builds the frontend with `VITE_API_BASE_URL`, starts Vite preview, executes the built app in a browser-like DOM, verifies the default entry renders the 3D workspace, and verifies the classic cockpit it links to loaded project panel data from the configured backend. A termination signal to its process group stops the mock backend and preview it started as well (`tests/cancelled-run.test.mjs`).

## Backend contract mirrored by the frontend

The frontend loads from `VITE_API_BASE_URL` when it is set. It first requests:

```text
GET /api/metadata
GET /api/projects/project-open-gripper-demo/panel-data
```

`/api/projects/{project_id}/panel-data` should return the backend `ProjectPanelData` shape containing:

- `project`: active task, assemblies, materials, analysis jobs, modifications, and reports.
- `task_requirements`: active task rows for task-preserving UI.
- `bom_items`: BOM rows for cost and sourcing panels.
- `manufacturing_options`: part-grouped manufacturing choices.
- `electronics_components`: PCBs, sensors, service disconnects, and connector accessories linked to parts.
- `wire_segments`: conductors or cable bundles with length estimates, AWG, endpoint references, and BOM item ids.
- `wiring_rules`: explicit heuristic thresholds for clearance, bend radius, and service-loop slack.
- `wiring_routes`: connector-to-connector harness routes with basic geometry and WireViz diagram references.
- `wiring_review`: deterministic MVP `pass`, `warning`, or `review_required` route evidence. These are heuristic screening results, not exact electrical or CAD validation.
- `reports`: advisory summaries from local modification previews or workers.
- `analysis_readiness_previews`: optional pre-solver readiness previews keyed by part or assembly id. When omitted, the frontend derives clearly labeled local previews from the same part, material, and task fields for demo continuity; assembly fallbacks aggregate all included parts and remain review-required when aggregate inputs are incomplete.
- `analysis_job_queue`: optional enriched queue rows with execution recommendations, cached artifact references, cached report references, and estimate metadata. When omitted, the frontend still renders base `project.analysis_jobs` but labels recommendations as unavailable.

The frontend also displays readiness endpoints, can save and reopen project files, can preview/apply material substitutions, and, when connected to FastAPI, can trigger the local pre-solver runner:

```text
GET /api/projects/{project_id}/export-file
POST /api/projects/import-file
GET /api/projects/{project_id}/analysis-readiness/{target_id}
POST /api/projects/{project_id}/analysis-readiness/previews
GET /api/projects/{project_id}/parts/{part_id}/material-substitutions
POST /api/projects/{project_id}/material-substitutions/preview
POST /api/projects/{project_id}/material-substitutions/apply
GET /api/projects/{project_id}/wiring-electronics
POST /api/projects/{project_id}/wiring-review
GET /api/projects/{project_id}/electronics-components
GET /api/projects/{project_id}/wire-segments
GET /api/projects/{project_id}/wiring-rules
GET /api/projects/{project_id}/analysis-job-queue
GET /api/projects/{project_id}/analysis-jobs
POST /api/projects/{project_id}/analysis-jobs/recommendation
POST /api/projects/{project_id}/analysis-jobs/pre-solver-runs
GET /api/local-analysis/tool-boundaries
GET /api/local-analysis/solver-readiness
POST /api/projects/{project_id}/analysis-jobs/solver-readiness-runs
```

The project file controls in Design and Reports mode download and read `.mfcad.json` files in the browser or Electron shell. Local imports also work without a configured backend; backend imports use the configured API when available. The JSON format is documented in [Project files](project-files.md). Unsupported or malformed files stay in the current project and show an understandable import error.

Readiness responses are not FEA results. The local pre-solver run packages explicit worker inputs, computes only a demo-safe nominal screening estimate when possible, and lists FreeCAD, Gmsh, and CalculiX command availability. Missing solver binaries appear as `unavailable_review_required`; available binaries are still not invoked by this runner. The separate solver-readiness fixture can invoke CalculiX for a deterministic generated deck when `ccx` is installed, but that output is labeled as a fixture result, not project FEA. Cloud recommendations in the queue are planning-only and disabled until a provider, credentials, budget policy, and explicit approval are configured by a future slice.

The substitution selector is generated only from explicit material/process intersections in project panel data. It shows current versus substitute material, process, weight delta from density when possible, stiffness modulus, material yield, heat screening limit, cost range, lead-time range, source confidence, and review-required warnings. The `Preview backend impact` button calls the non-persisting preview endpoint and temporarily drives BOM, manufacturing, readiness, and report panels from projected backend data. The `Apply validated substitution` button is disabled until a preview succeeds; it then calls the apply endpoint and reloads persisted panel data.

The lower-level mutation endpoint is still documented for API handoff and custom local edits:

```text
POST /api/projects/{project_id}/modifications
```

The mutation payload mirrors the backend `Modification` shape: required `id`, `target_part_id`, and
`description`, plus optional `material_id`, `dimension_changes`, and `manufacturing_process`. The FastAPI
backend owns the conditional validation and mass-invalidation rules in the
[backend material substitution and modification contracts](backend.md#material-substitution-and-modification-contracts). A real backend response should attach an
advisory report until CAD, FEA, wiring, and supplier workers produce authoritative artifacts.

The bundled mock lives in `src/data/backendPanelData.json` and follows the backend handoff concepts from the local FastAPI scaffold. The Node mock API in `scripts/mock-backend.mjs` serves the same data for frontend-to-backend development. The current visual MVP seed intentionally keeps the legacy `project-open-gripper-demo` id for compatibility while presenting a robot arm with a wrist gripper.

## Connecting to a real backend later

Run or deploy the backend scaffold, then start the frontend with:

```sh
VITE_API_BASE_URL=https://your-api.example MECHAFLOW_FRONTEND_PORT=7332 npm run dev
```

Until the backend is available, or if it fails during local development, the app falls back to bundled mock panel data so frontend work is not blocked by FreeCAD or cloud compute integrations.
