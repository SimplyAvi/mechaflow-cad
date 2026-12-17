# Design acceptance gate

The `Design acceptance gate` CI job builds the app, starts the real FastAPI backend, and drives three design journeys in headless Chromium:

- an industrial pick-and-place arm (`e2e/journeys/robot-arm.ts`)
- a human hand with jointed fingers (`e2e/journeys/human-hand.ts`)
- a car that has to reach a top speed (`e2e/journeys/vehicle.ts`)

## What a green run proves

Every step listed in `e2e/required-steps.json` still works for a user: stating the intent, being asked which kind, starting a blank design with recorded requirements, building labeled parts that render, dimensioning one, chaining them with joint types, routing a wire, naming connectors and nets in the 3D workspace (and, for the arm, checking the cable over joint travel and exporting it), saving and reopening with the backend, and running a pre-solver job bound to a modeled part.

The `solve-study` steps run the [part solver](part-solver.md), so the gate needs `gmsh` and `ccx` on `PATH`; CI installs them.

In the 3D workspace, a requirement can be cross-referenced against a reference with a reasoned compliance state that survives a reload, a sample assembly renders, can be selected and measured, and explodes, a labeled part tree is proposed from the stated design and applied only when accepted, with a fidelity target per node, a named part document can be saved and survives a reload, proposed parts and joints are reviewed and applied only when accepted, a new project requires a one-sentence purpose whose suggestions apply only when accepted and then scope the next design, a second project keeps its documents and designs apart from the first, a part can be sketched and extruded into a solid, and a sketch can be constrained from under-defined to fully defined, shows when it is over-defined, and drives the size of its solid. The same part can be modeled with the keyboard alone, edits, sketch geometry and constraints can be undone and redone, the feature tree can be walked with arrows, and faces and edges can be picked through the selection filter. An extruded solid can be cut, drilled, filleted and chamfered, keeping each feature on its face or edge through a reload and a depth edit. Saved parts can be inserted into an assembly, mated, and articulated by dragging within limits. A part nothing anchors is dragged across the view without turning the camera, an anchored part is marked and stays put, and a part dragged to another, or two clicked faces, snap and mate and turn it to fit, each in one Undo. Parts that share material are flagged before anything is made from them: a clean assembly passes the fit check, a mate that puts one part in another turns the result Out of date, checking again fails it with both parts named, and Show me marks the overlap in the view. The assembly leaves as one STEP file with every part named and in place, and its panel warns about what is unchecked or failing without blocking the file. A wired assembly's cable is drawn as thick as its wires make it and judged against the exact solid of every part: clear of them it reads Pass, and a waypoint that puts it through a part with no opening reads Fail with the part named and a Show me that marks the material, in the Wiring panel and in Checks, and one Undo makes it clear again. Pinning a point on that part in the view lists where the cable crosses it and offers a hole to review, which, accepted, makes the cable pass and puts the callout on the part's drawing, and one Undo takes it back ([openings for cables](wiring-electronics.md#openings-for-cables)). A wire's heat is estimated from the current entered for it: with no current the cable reads Not checked, never Pass, and a warm 20 AWG wire through PETG fails with a larger opening or a sleeve suggested and the working shown, from a published ampacity table ([wire heat](wiring-electronics.md#wire-heat)). Every component and mate of that assembly can be reached under one Design tree heading, and a component opens to its features from the keyboard. A component can be declared anchored, driven or free, is marked so in the view, and a motion preview moves what may move and nothing anchored. A part node of an accepted tree can be opened, modeled, placed in the assembly and mated, and a robot gripper is broken down with the number of fingers asked for. A component can be given a study: proposed fixtures and loads are accepted one at a time, a load is bound to a named face, and the study reads as defined but not solved, through a reload, until the part solver solves it and its result is shown on the part. A new part's process is not decided; only the user's word that it will be 3D printed sets it, and says where that came from. A part can be set to FDM printing: a thin wall is measured and reported, time and cost show as ranges with their assumptions, turning the part changes them, and its study carries strength that differs across the layers. It is turned the better way up, passes the mesh check and downloads as a 3MF in millimetres and an STL of the right size, with the [slicer service](slicing.md) saying whether PrusaSlicer is installed. Every need and check of the design reads Pass, Fail, Not checked or Out of date in one Checks panel, with why, a suggested fix and a mark on the part in the tree. A motor says which joint it drives; the torque that joint needs is worked out from the payload at its reach, the weight beyond the joint and the cycle time, the direct NEMA 17 fails with its numbers, the library motors and gear ratios that pass are listed with the speed they give, and the check goes Out of date when the joint's range changes ([motor torque](motor-torque.md)). Every screwed joint reads Pass or Fail there with its numbers: the tension and shear on each screw and the material under the head, a rough estimate, at the required safety factor. It follows the weight and payload, and an overload fails and says which larger screw or how many more would carry it ([bolt check](bolt-check.md)). A part is checked in that panel against the printer limits, each with its source, then against a printer profile the user enters, a mill and a mold. A drilled part gets a 2D drawing dimensioned from its datum faces, reports a dimension left off, carries a tolerance and finish through a reload, and downloads as PDF, DXF and SVG. Unsaved work is copied as it is made without making a revision, offered back after a reload, and Save makes the next revision and clears the copy ([autosave](workspace.md#autosave)). A part's weight is shown with its basis: solid while its process is not decided, a shell-and-infill estimate with the solid figure beside it once it is FDM printed, and the mass the user weighed, labelled, in place of either; the assembly says how many planned parts its weight counts. A material choice for a component can be recorded with its estimated figures and the reason the other option was rejected, and a design-rationale report shows it with requirement coverage and a standards matrix and downloads as Markdown. A decision lists what it rests on: with nothing linked it reads Chosen by you, not analyzed and never approved; linking the bolted joint, which passes, makes it Backed by analysis with the figure; when the joint fails it reads Contradicted in the panel and under the report's open items; and the report and its Markdown carry an Evidence column ([decision evidence](decision-evidence.md)). A decision recorded in the assembly about a component is listed on that part's own page under How the design uses this part, with the assembly that holds it, without changing the part or its revision ([part roll-up](part-rollup.md)). Every custom part has a process label in the Fabrication lookup; no process is recommended until the part has a solved study, after which recommendations are reviewed one at a time, and what was accepted reads back after a reload with its reasons and sources, in the lookup and in the report. In the [sourcing view](sourcing.md) imported synthetic shops are ranked for a machined part while a standard bearing is listed to buy, the estimate shows its date, a chosen shop and a needed-by limit survive a reload, and a quote packet downloads as a ZIP. Every custom part has a process label in the Fabrication lookup; no process is recommended until the part has a solved study, after which recommendations are reviewed one at a time, and what was accepted reads back after a reload with its reasons and sources, in the lookup and in the report. In the [sourcing view](sourcing.md) imported synthetic shops are ranked for a machined part while a standard bearing is listed to buy, the estimate shows its date, a chosen shop and a needed-by limit survive a reload, and a quote packet downloads as a ZIP. The same view puts the shops on an offline map by distance and direction from a location the device gave once on a click, with the shop that has no place listed apart, phone and email as call, mail and copy links on each card, a hardware store told apart from a fabrication shop, pick up or deliver changing the lead time and marking a shop with no pickup, miles under US customary units, and no request to anything outside this computer. The standard bearing in a design says which kinds of store may sell it and lists the stores you keep of those kinds, never stock or price. Find nearby stores online is off, says what it sends and to whom and shows the rounded location beside the exact one, and with the service stubbed asks nothing until it is turned on and the button is pressed; its three searches are plain requests that hold only the rounded place, what they find is listed nearest first as unverified with its source and day, a repeat of the same area asks nothing, a shop pack carries each source and the licence and not the location, and the stores nobody confirmed can be removed again.

For the car, the same front door asks what kind it is, proposes a part tree for that powertrain, screens top speed, acceleration and mass with their trust level, shows combustion, thermal, drivetrain dynamics and crash as unsupported with no figure, recommends how to make a part that is not modeled yet with its reason and source, counts a placed part against the mass budget, links an EPA rule with a reasoned judgement, carries all of it into the report, and ranks shops for a modeled car part while naming the parts still to model.

It does not prove that the model is real CAD. Cockpit parts are still box and cylinder proxies and its joint types are labels, workspace mates solve open chains and the fit check judges the placed parts afterwards (overlaps on exact geometry, holes by a mesh heuristic), and the only finite element analysis is one part at a time, linear and static; everything about a whole vehicle is screening. The steps that would prove more are written already and marked pending.

## Run it

```sh
pip install -e '.[dev]'     # in .venv, or set MECHAFLOW_PYTHON
npm ci
npx playwright install chromium
npm run gate
```

It uses ports 4788 and 4789 (`GATE_API_PORT`, `GATE_WEB_PORT`) and takes a few minutes. Each journey may run for eight seconds a step in all, and each thing a required step waits for for ten. `GATE_DEBUG=1` prints why each pending step still fails. On failure, `test-results/` holds a screenshot of the failed step and a trace (`npx playwright show-trace <trace.zip>`); CI uploads both.

## Results

The job log and the CI job summary list each journey's steps:

| Result | Meaning |
| --- | --- |
| PASS | A required step works. |
| FAIL | A required step regressed. The job fails and later steps in that journey are not run. |
| pending | The app cannot do this yet. The follow-up id (F1-F29, F0) is from the design-workflow review's task list. |
| PROMOTE | A pending step now works. CI raises a warning; make it required. |

Pending steps run in a throwaway copy of the session, including its browser file storage, so they cannot disturb required steps.

## Add a step

Add it to a journey file, or to `e2e/journeys/shared.ts` if more than one journey needs it. A step is an id, a title, and a `run` function that acts as a user and asserts on what the user can see.

- Select by role and accessible name, never by CSS class.
- Ids are permanent.
- Make `run` safe from a fresh page holding only the saved session: start with a helper such as `openCockpit` or `selectPart`.
- A step that does not work yet takes `pending: '<task id>'`. A step that works is run with `npm run gate:promote` to add it to the ratchet file.

## Turn a pending step into a required one

The pull request that builds a feature:

1. Updates the pending step's selectors to match the UI it built. The names in pending steps are placeholders; the outcome asserted is the requirement.
2. Deletes its `pending` line.
3. Runs `npm run gate:promote` and commits `e2e/required-steps.json`.

## The new workspace

The modeling workspace is the default entry, so its steps open `/`, and cockpit steps open `/?workspace=cockpit`. Both paths are set in `e2e/gate/environment.ts` (`GATE_WORKSPACE_PATH` overrides the first). Required steps cover what the workspace does today: the sample assembly renders, can be measured and explodes, a part document survives a reload, a sketch extrudes into a solid, the sketch constraint solver reports each definition state, the geometry kernel features rebuild to exact volumes, inserted components move as a mated chain, and standard parts are shown as pictures, found by everyday words, sizes and needs, inserted, checked against their ratings, a motor or servo shows its voltage range, current and power in V, A and W with their source, proposed as fasteners, weighed, priced, sized against the load on their joint and chosen for tree nodes.

When a workspace step replaces a cockpit step, retire the old id in `required-steps.json`: remove it from `required` and add `"retired": { "<old id>": "<new required id>" }`.

## Merge rule

A pull request merges only when all CI jobs are green and it does not turn any passing step pending or failing.

The job enforces the second half: a required step cannot be marked pending, deleted, or dropped from `required-steps.json` compared with the base branch unless a required replacement is named. A reviewer still has to check that an edit to a required step does not weaken what it asserts.
