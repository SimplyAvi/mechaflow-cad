# Sketch constraint solver

The 3D workspace solves sketch constraints with [planegcs](https://github.com/Salusoft89/planegcs), a WebAssembly build of PlaneGCS, the 2D solver of the FreeCAD Sketcher. `src/precision/sketchSolver.ts` is the only module that imports it, and it loads in the browser on first use.

## What it does

- Constraints: coincident, horizontal, vertical, parallel, perpendicular, equal, tangent.
- Driving dimensions: distance (straight, or with an `axis` only across or up), point to line, between parallel lines, diameter, angle.
- Definition state per sketch and per element: under-defined (with the degrees of freedom left, worded as sizes or positions left), fully defined, or over-defined. Conflicting and repeated constraints both count as over-defined. No state blocks finishing or extruding a sketch.
- What is still free: `analyze` also reports, per point whether it can move across or up, and per curve whether its size or angle can change (`loose`; a point that only follows its curve's size or angle is left to the curve), and `independent` picks, from ranked alternatives, constraints and dimensions that each take one more degree of freedom without repeating or contradicting another. [Fully define](frontend.md#3d-workspace) is built on both (`fullyDefine.ts`), so what it suggests can be taken in any order without over-defining the sketch.
- Dragging free geometry: `drag` pulls points, or the radius of a circle nothing else sizes, with temporary constraints, so constraints and dimensions hold and whatever is already fixed stays put.

## Behaviour to know before changing it

- A "converged" result does not mean the constraints are met. Every constraint and dimension is measured again from the solved geometry (`satisfied` in `sketchConstraints.ts`).
- Some contradictions "solve" by shrinking a line or circle to nothing, such as horizontal and vertical on one line. Those are refused.
- PlaneGCS reports degrees of freedom for the sketch, not per element. An element counts as fully defined when pinning each of its coordinates where it is leaves that number unchanged.
- Tangency between curves that share an end needs its own constraint form; the general one does not hold there.
- A distance to a line has no sign, so either side of the line satisfies it. Off a level or upright line the solver is given it as a step up or across. Off any other line it is a distance square to the line towards the side the geometry is on, through a helper point that is not part of the sketch, except where the solver's own forms are used (next point): there it is the solver's plain distance, which either side meets. An edit or drag keeps the side. A result that still crosses is refused: an edit reports the problem and leaves the sketch unchanged, and a drag does not move.
- Parallel and perpendicular have no direction: a line may be turned end for end and still meet them. The solver's own forms are also met by shrinking a line to nothing. So a sketch that holds a distance to a line is first edited with those relations as signed angles, the way the lines are drawn, weighted by the length of the lines so they count the same as distances at any size. If that fails, the solver's own forms are tried, so one side of a plate can still pass the other. A drag tries them the other way about. A sketch with no distance to a line uses only the solver's own forms.
- A distance between two lines also keeps them parallel. The parallel relation is given to the solver only where the rest of the sketch does not already hold it, since saying it twice counts as over-defined. That is found by pulling one line slightly out of parallel, because the count of degrees of freedom can be off by one for regular drawings such as a level hexagon.
- Arcs run counterclockwise from start to end. Clockwise arcs are passed with their ends swapped.

`sketchSolver.test.ts` covers degrees of freedom and conflicts, and `fullyDefine.test.ts` the suggestions, against the real solver.

## Why this library

| Candidate | Result |
| --- | --- |
| planegcs (FreeCAD PlaneGCS) | Chosen. Handles every constraint above, reports degrees of freedom and conflicting and redundant constraints, runs in the browser, and LGPL allows use from MIT code. |
| SolveSpace solver | GPL-3.0, which would put the whole app under the GPL. |
| Cassowary and kiwi | Linear constraints only, so no tangent, angle or distance between points. |
| Writing one | Not justified while a maintained solver fits. |

## License review record

Following [dependency license verification](dependency-license-verification.md).

- Repository: https://github.com/Salusoft89/planegcs
- Artifact: npm `@salusoft89/planegcs` 1.3.0, tarball SHA-256 `8bd29ab7e1ba2c3e370431289d369087078e803bb59ecbf3732374ea98a12b20`
- License files: one `LICENSE` in the package, the LGPL 2.1 text
- License metadata: `LGPL-2.0-or-later` in `package.json`
- File types used: compiled WebAssembly, JavaScript and type declarations
- Commercial use, redistribution and modification: allowed
- Obligations: keep the notices and license text with the app, keep the library replaceable, and publish the source of any change to the library itself. It is used unmodified
- Vendored content in the compiled file: PlaneGCS from FreeCAD (LGPL-2.0-or-later), Eigen (MPL-2.0), Boost headers (BSL-1.0)
- Reviewer and date: Claude (crew agent for plan task F5), 2026-12-15

The app ships the notice and license text at `/licenses/planegcs.txt` (`public/licenses/planegcs.txt`), linked from the workspace Help dialog. The solver is a separate `.wasm` file, and its JavaScript wrapper is built into the workspace chunk. Replacing the library means installing a modified `@salusoft89/planegcs` and rebuilding from this repository's source, so this arrangement needs another review if MechaFlow is ever distributed without its source.
