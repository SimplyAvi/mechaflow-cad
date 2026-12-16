# 3D printing

A custom part can be given a print process: FDM, SLA or SLS. Set it under **Manufacturing process** on the open part, then use **Print setup and checks**.

## What is stored

Only the choice, as the part's [`manufacturing`](document-schema.md#print-setup) record: the process, the part's direction that points up from the print bed, the layer height and, for FDM, the infill. Findings, estimates and directional properties are worked out from the document each time and never saved. A part saved to [your own library](part-libraries.md) keeps its choice; a bought standard part has none.

## Assumptions

`data/print-processes.seed.json` holds one generic profile per process: build volume, layer heights, the minimum wall, the overhang angle, the materials it uses with their price range and how much weaker they are across layers, and the time and machine-rate ranges. They are starting assumptions, not measurements of any printer, material or service. Stiffness, strength and Poisson's ratio within a layer come from the backend material catalog through `schema/materials.json`. Editing profiles in the app is not built yet (F21).

## Printability checks

`src/precision/printChecks.ts` asks three questions of the solid's triangle mesh:

| Check | How | Limits |
| --- | --- | --- |
| Fits the printer | The part's size with the chosen way up, turned on the bed only if it does not fit as modeled | One piece, no margin for supports, brim or raft |
| Wall thickness | A ray goes straight into the material from points all over the surface; the shortest way out through a face turned nearly back the other way is the thinnest wall | Sampled, so a very small thin spot can be missed; wedges sharper than about 37° read as thin |
| Overhangs | Surfaces leaning further from vertical than the process holds, other than what rests on the bed | Bridges count as overhangs. SLS needs no support |

Solids modeled here are built by the [geometry kernel](geometry-kernel.md), so findings can point at a named face. Imported boxes and cylinders are checked without names; an imported stack of pieces is not checked.

## Time and cost

One copy, printed alone, always as a range with its assumptions listed beside it. It is not a quote: labor, post-processing, failed prints, shipping, tax and markup are left out. There is no estimate for a part that does not fit, and no cost without a material the process uses.

## In a study

A [study](document-schema.md#studies) of a printed part shows stiffness and strength within a layer and across layers, with the build direction turned into the study's coordinates. A force running mostly across the layers is pointed out. A material the process does not use leaves the study unresolved. Before a solve they are only that: inputs. The [part solver](part-solver.md#3d-printed-parts) solves the part with them.

The values are for solid material. Infill below 100% makes an FDM part weaker by an amount that is not estimated.
