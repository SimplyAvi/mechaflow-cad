# 3D printing

A custom part can be given a print process: FDM, SLA or SLS. Set it under **Manufacturing process** on the open part, then use **Print setup and checks**. The printer the part is checked against, and every rule, is in [process rules](process-rules.md).

The setup also compares which way up to print, and **Export STL or 3MF** takes the part on to [a file and a slicer](slicing.md).

## What is stored

Only the choice, as the part's [`manufacturing`](document-schema.md#process-setup) record: the process, the part's direction that points up from the print bed, the layer height, for FDM the infill, and a copy of the printer profile when it is not the generic one. Findings, estimates and directional properties are worked out from the document each time and never saved. A part saved to [your own library](part-libraries.md) keeps its choice; a bought standard part has none.

## Estimate assumptions

`data/print-processes.seed.json` holds, per process: the usual layer heights, the materials it uses with their price range and how much weaker they are across layers, and the time and machine-rate ranges. A soft filament also names the share of the usual flow it prints at (`flowShare`), so its time is longer. They are starting assumptions, not measurements of any printer, material or service. Stiffness, strength and Poisson's ratio within a layer come from the backend material catalog through `schema/materials.json`.

## Time and cost

One copy, printed alone, always as a range with its assumptions listed beside it. It is not a quote: labor, post-processing, failed prints, shipping, tax and markup are left out. There is no estimate for a part that does not fit, and no cost without a material the process uses.

## In a study

A [study](document-schema.md#studies) of a printed part shows stiffness and strength within a layer and across layers, with the build direction turned into the study's coordinates. A force running mostly across the layers is pointed out. A material the process does not use leaves the study unresolved. Before a solve they are only that: inputs. The [part solver](part-solver.md#3d-printed-parts) solves the part with them.

The values are for solid material. Infill below 100% makes an FDM part weaker by an amount that is not estimated.
