# Part solver

A [study](document-schema.md#studies) that is defined can be solved: one part, linear static, meshed with Gmsh and solved with CalculiX. The workspace shows stress, displacement and safety factor on the part. Only these solver runs are labeled "Solver result"; every other figure in MechaFlow is an estimate or a check.

![Von Mises stress on a bracket, with the study panel beside it](screenshots/part-solver-stress.png)

## Set up

The solver is part of the Python API, which starts the `gmsh` and `ccx` commands it finds on `PATH`. Nothing is bundled.

| | Install |
|---|---|
| Ubuntu or Debian | `sudo apt-get install gmsh calculix-ccx` |
| macOS or Windows | `conda install -c conda-forge gmsh calculix` (on macOS, `brew install gmsh` also provides Gmsh) |
| Python backend | `pip install -e .` in `.venv`, or point `MECHAFLOW_PYTHON` at another interpreter |

`npm start` and `npm run dev:full` then start the service on a free port beside the mock backend, and say in their first lines where it is or why it did not start. To run it yourself:

```bash
MECHAFLOW_API_PORT=8000 MECHAFLOW_CORS_ORIGINS=http://127.0.0.1:5173 python -m mechaflow_api
VITE_SOLVER_API_URL=http://127.0.0.1:8000 npm run dev
```

Without `VITE_SOLVER_API_URL` the workspace uses `VITE_API_BASE_URL`. When a solver is missing or the service is not running, the study panel says which and how to fix it. Nothing is estimated in its place.

The service asks each tool for its version (`gmsh --version`, `ccx -v`) and keeps the answer until the program changes. A launch that takes longer than 20 seconds, as the first launch of an Intel build on Apple Silicon can while macOS translates it, gives no version that time; the next status read or solve asks again. A program that has not answered after three launches is not asked again until it is replaced or the service restarts, so one that hangs on its version flag stops slowing every status read and solve; its solves still run and name the version as unknown.

## Solve a study

1. Open a part, or a component in an assembly, and choose **Study**.
2. Give it at least one fixture and one load on named faces, and a material.
3. Choose a mesh and **Solve**. The panel follows the run through export, meshing, solving, checking against coarser meshes and reading, and can cancel it.

A result is first shown as **safety factor**, and can be switched to von Mises stress or displacement, with the movement exaggerated. Hovering the part reads the value there, and says when that is at a held edge.

While a study is open, and under its result, the model shows what the study says: an arrow for every load with its value and direction (gravity too), and a mark and a name on every held face. The color key names the material and lists the same loads and held faces, and opens with one line on whether the part holds: **Holds** when the lowest safety factor reaches the project's [required safety factor](workspace.md#required-safety-factor), **Does not hold** when it does not, with the lowest safety factor and where it is. The solver reads its figures at mesh nodes, which can lie inside the part, so a place not on a face is said to be inside it and how far from the nearest face. The line is kept at the top of the study panel, under the material, as the panel scrolls. A material with no strength recorded gets no verdict, only the highest stress.

In the stress view the scale ends at the highest stress away from held edges. Stress above it near a held edge has a color of its own (pink) and a row in the key, so it is not mistaken for the top of the scale, and the "highest" marker sits where the stress truly peaks. **Solver inputs and versions** lists the material values, mesh, held faces, loads with their provenance, the Gmsh and CalculiX versions, and a Save button for each kept file (the input deck and logs), which fetches the file and saves it as a download.

Changing the part, its material or the study marks the result out of date and removes its colors. Results last for the browser session; they are not saved in the document.

The design-rationale report includes the results of studies solved in this session, labeled **Result** with their solver, mesh and caveats. A result whose study has changed since is left out. Decision records compare options with hand estimates only.

## What is computed

| | |
|---|---|
| Geometry | The exact solid from the [geometry kernel](geometry-kernel.md) as BREP, in the part's own axes. Each study face is matched to a mesh surface by area and centroid; a face that does not match stops the run. |
| Mesh | 10-node tetrahedra (C3D10). The element size follows the part's size and wall thickness, scaled by coarse, medium or fine. If a curved element turns inside out, the run is repeated with straight edges. |
| Fixtures | The whole face is held in every direction. |
| Force | Spread evenly over the face's area. |
| Torque | A pure couple on the face about the given axis, with no net force. |
| Gravity | Body force from the material's density. |
| Material | The catalog values in `backend/mechaflow_api/catalog.py`, with their confidence and notes. They are representative values, not certified data. |
| Safety factor | Yield strength over von Mises stress, [away from held edges](#held-edges-and-mesh-convergence). A material without a yield strength gets none. A [3D-printed part](#3d-printed-parts) is checked differently. |

CalculiX runs on one thread. With several, Ubuntu's CalculiX 2.21 package now and then returns wrong displacements and stresses without reporting an error.

A run is stopped after 180 s of meshing or 600 s of solving, and a mesh over 400,000 elements is refused. One run solves at a time, and at most four can be queued or running.

## 3D-printed parts

A part with a [print process](3d-printing.md) is solved as the same in every direction within a layer and softer across layers: CalculiX engineering constants, with the third axis along the build direction. The ratios are the assumed ones in `data/print-processes.seed.json`, the same the study panel shows, and results name them as assumptions.

The safety factor is the lower of two figures:

- strength within a layer (the lower of yield and breaking strength) over von Mises stress;
- strength across layers over the pull and shear between layers, `sqrt(tension² + 3 · shear²)` on the layer plane. Pressing layers together does not count.

The result says which of the two decides it. On a held face only the stress the face itself transmits counts towards the second figure, because holding a face perfectly still otherwise invents a pull along it.

Infill is not modeled: the part is solved solid and the result says so. Layer height has no effect.

![Safety factor on a bar printed standing on end, limited across its layers](screenshots/part-solver-printed.png)

## Held edges and mesh convergence

Holding a face perfectly still makes the stress at the edges of that face rise without limit as the mesh is refined. No finer mesh gives that peak a value, so it is not reported as the part's figure.

- **Where the figures are read.** The stress and safety factor are taken at least 0.75 × the part's wall thickness (twice its volume over its area) from the edges of held faces. The distance follows from the part, not the mesh. Where it falls between two nodes, CalculiX's stress is taken linearly between them.
- **What is nearer.** The peak there is shown separately, labeled a singularity. The part keeps its computed colors, and the color key and hover readout say where they include it. In the stress view those values are above the scale and have their own color and key row; in the safety factor view they fall in the bands they belong to.
- **Convergence.** Each solve is repeated on two coarser meshes, with elements 1.6 and 1.25 times larger. The figure is converged when all three are within 5% of the reported one. The panel and the report list the figure on each mesh. A figure that has not converged is marked and warned about, which is what happens at a sharp inside corner.

The bar above is 100 × 20 × 10 mm PETG, printed standing on end, held at one end and pushed with 50 N at the other. Bending at its root is 15 MPa by hand, so the safety factor across layers is 24 / 15 = 1.6:

| Mesh | Reported | At the held edge |
|---|---|---|
| Coarse | 1.62 | 1.30 |
| Medium | 1.66 | 1.11 |
| Fine | 1.67 | 1.07 |

The reported figure is a little above the root value because it is read 4.7 mm along the bar, where the moment is 5% smaller. That is the cost of the method: on a part that is short against its thickness, stress read away from a held edge can be noticeably lower than the stress carried there. The real stress at a bolt, clamp or glued joint needs its own check.

### When a result is marked possibly optimistic

![A short block marked as possibly optimistic at its held face](screenshots/part-solver-optimistic.png)

Each result estimates how much reading the stress away from the held face leaves out, and marks the figures in the panel, the color key and the report when that is over **10%**.

- **What is estimated.** The share by which the bending moment about the held faces has fallen one read distance into the part. For a force at the end of a bar that is the read distance over the load arm; under the part's own weight it is twice that. The load arm shown is the read distance divided by the share.
- **How.** By statics, from the applied forces, moments and gravity alone. No CalculiX figure goes into it and none is changed by it.
- **What it means.** With a share `s`, the moment at the held face is `s / (1 - s)` higher than where the stress is read, so expect about that much more stress there and a safety factor about `s` lower. It is about the held face; where the lowest figure is somewhere else on the part, that figure is not affected.
- **No figure.** From a share of 50% the load acts so near the held face that the result is marked without a number.
- **Not estimated.** The estimate needs one direction from the held faces into the part. There is none where two held faces are on different sides of the part, such as both ends of a beam, where the support is centered in the part, such as the wall of a hole in the middle of a plate, or where it reaches across more than half of the part. The result says which.

The upright bar above is at 4.7% and is not marked. A 30 × 20 × 20 mm block held at one end and pushed at the other is at 19% and is.

The estimate takes the held faces as one rigid support and the section as unchanging over the read distance. It does not see a hole, step or corner near the face, or how a bolt, clamp or glue line carries the load; an unmarked result is not a checked joint.

![A part with a sharp inside corner, marked as not converged](screenshots/part-solver-not-converged.png)

## Limits

- One part at a time. No assemblies, contact, dynamics, buckling, thermal or nonlinear analysis. Yielding is not modeled: above yield the real part deforms more than shown.
- A fully fixed face is stiffer than a real bolted or clamped joint.
- Stress at sharp inside corners can rise without limit as the mesh is refined. The convergence check marks the figure when it does; it does not remove it.
- A part too small against its held faces to have anywhere far enough from their edges is reported with the edge peak included, and says so.
- A load or fixture bound to a mate connector solves only when the connector lies on one flat face of the part.
- A result is a numerical analysis of the stated inputs, not a certification. A qualified engineer should review anything that matters.

## HTTP interface

| Route | |
|---|---|
| `GET /api/solver/status` | Whether each tool is installed, its version, and how to install it |
| `POST /api/solver/runs` | Queue a solve. `503` without the tools, `422` for a request that could not run, `429` when the queue is full |
| `GET /api/solver/runs/{id}` | State, stage, elapsed time, and the result or error |
| `DELETE /api/solver/runs/{id}` | Cancel, stopping the solver process |
| `GET /api/solver/runs/{id}/files/{name}` | `study.inp`, `part.brep`, `study.dat` and the logs |

Kept files follow the retention of the [local artifact store](local-solver-execution.md#api-checks). The service is meant for the local machine: it is open in local mode and runs solvers on the geometry it is sent. When a token is set, its routes follow the roles in [access](access.md); the launchers set one for each launch.

## Tests

`tests/test_part_solver.py` checks a cantilever under an end force, a pure moment and gravity against beam theory, a printed bar and cantilever with layers along and across the load, and solves a holed bracket. It checks the held-face estimate against the load arms of those shapes. It holds the upright bar and the bracket to within 10% of their hand calculations on coarse, medium and fine meshes, and an angle to being reported as not converged. Without `gmsh` and `ccx` those tests skip; `MECHAFLOW_REQUIRE_SOLVERS=1`, set in CI, makes a missing solver fail instead. The fixtures in `tests/fixtures/solver/` come from the real geometry kernel:

```bash
UPDATE_SOLVER_FIXTURES=1 npx vitest run src/solver/geometry.test.ts
```
