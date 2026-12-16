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

## Solve a study

1. Open a part, or a component in an assembly, and choose **Study**.
2. Give it at least one fixture and one load on named faces, and a material.
3. Choose a mesh and **Solve**. The panel follows the run through export, meshing, solving and reading, and can cancel it.

A result can be shown as von Mises stress, displacement or safety factor, with the movement exaggerated. Hovering the part reads the value there. **Solver inputs and versions** lists the material values, mesh, held faces, loads with their provenance, the Gmsh and CalculiX versions, and links to the input deck and logs.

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
| Safety factor | Yield strength over von Mises stress. A material without a yield strength gets none. A [3D-printed part](#3d-printed-parts) is checked differently. |

CalculiX runs on one thread. With several, Ubuntu's CalculiX 2.21 package now and then returns wrong displacements and stresses without reporting an error.

A run is stopped after 180 s of meshing or 600 s of solving, and a mesh over 400,000 elements is refused. One run solves at a time, and at most four can be queued or running.

## 3D-printed parts

A part with a [print process](3d-printing.md) is solved as the same in every direction within a layer and softer across layers: CalculiX engineering constants, with the third axis along the build direction. The ratios are the assumed ones in `data/print-processes.seed.json`, the same the study panel shows, and results name them as assumptions.

The safety factor is the lower of two figures:

- strength within a layer (the lower of yield and breaking strength) over von Mises stress;
- strength across layers over the pull and shear between layers, `sqrt(tension² + 3 · shear²)` on the layer plane. Pressing layers together does not count.

The result says which of the two decides it. On a held face only the stress the face itself transmits counts towards the second figure, because holding a face perfectly still otherwise invents a pull along it. At the edge of a held face the figure still falls as the mesh is refined, and the result warns when the lowest one is there.

Infill is not modeled: the part is solved solid and the result says so. Layer height has no effect.

![Safety factor on a bar printed standing on end, limited across its layers](screenshots/part-solver-printed.png)

## Limits

- One part at a time. No assemblies, contact, dynamics, buckling, thermal or nonlinear analysis. Yielding is not modeled: above yield the real part deforms more than shown.
- A fully fixed face is stiffer than a real bolted or clamped joint.
- Stress at sharp inside corners and at the edges of held faces can rise without limit as the mesh is refined. There is no automatic convergence study: solve again with a finer mesh and compare.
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

Kept files follow the retention of the [local artifact store](local-solver-execution.md#api-checks). The service is meant for the local machine: it has no authentication and runs solvers on the geometry it is sent.

## Tests

`tests/test_part_solver.py` checks a cantilever under an end force, a pure moment and gravity against beam theory, a printed bar and cantilever with layers along and across the load, and solves a holed bracket. Without `gmsh` and `ccx` those tests skip; `MECHAFLOW_REQUIRE_SOLVERS=1`, set in CI, makes a missing solver fail instead. The fixtures in `tests/fixtures/solver/` come from the real geometry kernel:

```bash
UPDATE_SOLVER_FIXTURES=1 npx vitest run src/solver/geometry.test.ts
```
