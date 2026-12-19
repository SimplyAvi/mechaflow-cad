# Assembly fit

An assembly can be asked how its parts fit before anything is exported from it. **Check fit** (Analyze tab, Check group; assemblies with two or more components) opens the Assembly fit panel and works it out. Nothing runs by itself: a design that has not been asked reads **Not checked**.

## What it finds

- **Overlap.** Two components that share material. Each is built as an exact solid in the kernel, moved to where the assembly places it, and compared with `common`. A pair whose boxes do not meet is skipped; parts that only touch share no volume and are fine; less than 0.5 mm³ is treated as numerical noise. A buried screw head in a link, or a bar through a plate, is listed with the parts involved and the volume shared.
- **Holes that do not line up.** Round holes of two parts that meet, parallel and within 1 mm of one plane, whose centres are offset by more than the difference of their radii but still overlap. A smaller hole wholly inside a larger one is a clearance and is not flagged. This one reads the display meshes, so it is a heuristic, and the kernel is not asked about it.

Each finding is a row in the panel and in the Checks panel (title, why, suggested fix, the components it marks in the tree). **Show me** frames the finding in the view: overlaps as translucent red regions with their edges, holes as rings at the middle of the two. Findings not being shown are drawn fainter. The markers hide while the assembly is exploded.

## States

| State | When |
| --- | --- |
| Pass | Every pair was compared and nothing was found. |
| Fail | One row per finding. |
| Not checked | Never asked; running; the kernel failed; or a part could not be built, judged or its holes read (the row says which). It is never Pass while a part was left out. |
| Out of date | A component, a placement or a mate changed after the run. It keeps the parts it found marked, with the fix to check again. |

A run is remembered for the session, per document, and compared to the assembly by a fingerprint of its instances (part version, position, rotation) and mates. It is not saved in the document, so a reloaded assembly reads Not checked.

## Export

The panel's **Download STEP** (**Save STEP** in the desktop app) writes one file in millimetres with the exact solid of every component, each named as it is in the tree and standing where it is placed. It re-imports as an assembly with parts in place. A component that cannot be built is left out and the panel says which. It warns about what is unchecked, failing or out of date, and none of that stops the file; only an assembly holding parts to be [worn](measuring.md#before-anyone-wears-it) needs a tick first. The part mesh export (STL or 3MF) carries the same warnings in its "Before you print" note, and a part's note also lists assemblies that use it whose fit has not been checked or fails.

Limits: a standard part or imported primitive with further features on it is not built; the hole check is the heuristic above; results are not persisted.

The same comparison judges the cables: `evaluateAssembly` also takes cable runs as round bundles and returns where each shares material with a component ([wiring](wiring-electronics.md#where-a-cable-meets-the-parts)).

Code: `src/kernel/assembly.ts` (kernel side), `src/precision/fit.ts` (hole check, fingerprint, result), `useFit.ts`, `FitPanel.tsx`, `fitMarkers.ts`, `assemblyFile.ts`, and the `fit` provider in `src/checks/providers.ts`.
