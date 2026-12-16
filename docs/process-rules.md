# Printer and machine profiles, and process rules

A custom part can be given a manufacturing process: FDM, SLA or SLS 3D printing, CNC milling, sheet metal, sand casting or injection molding. The process setup on the part and the **Problems** panel, which covers every part of your own in the open document, list each rule with the value measured on the solid, the limit, and where the limit comes from.

## Limits and their sources

`data/process-rules.seed.json` holds the built-in profiles and rule tables. Every limit in it names one of the file's `sources`, a published page, and is shown with a link to it. They are vendors' and teaching guidelines, read on the date in the file's `retrieved`, not measurements. A limit entered in a profile of your own has no source and reads "Entered by you". Which materials go with a built-in profile is MechaFlow's own list, and the finding says so.

## Profiles

A profile states what one printer or machine can do; `limitFields` in `src/precision/processRules.ts` lists the fields of each process. Built-in profiles are read-only. **Printer and machine profiles**, in the setup of a print, mill or sheet part, duplicates one or starts a blank one; a field left empty is not checked, and a duplicated value keeps its source until it is changed.

Your profiles are kept for the whole workspace in `profiles/machines.json`. A part keeps its own copy of the profile it is checked against ([process setup](document-schema.md#process-setup)), so a document stays complete elsewhere and does not change when a profile is edited. The setup offers to take the current limits when they differ.

Casting and molding have no machine profile: their limits follow the alloy or plastic chosen.

## Rules

`src/precision/findings.ts` applies them to the solid's triangle mesh and the part's features.

| Process | Rules |
| --- | --- |
| 3D printing | Fits the printer, wall thickness, overhangs, layer height, whole layers, hole size, material |
| CNC milling | Fits the machine, wall thickness (metals and plastics differ), hole size, hole depth, inside corners along the tool direction, material |
| Sheet metal | Fits the sheet, sheet thickness, hole size against thickness, material; flange length and bend radius are listed as not checked until bends can be modeled |
| Casting and molding | Fits the mold machine (molding), draft, minimum wall, thickest section (molding), shrinkage, material against the alloy or plastic |

A printed wall under the limit comes with the thickness to use: whole lines of the nozzle where the profile states one. Whole layers notes a height that is not a multiple of the layer height; it has no limit and is not a problem.

Draft features cannot be modeled yet, so a molded part's straight walls are reported with no draft.

## What the geometry checks can miss

| Check | How | Limits |
| --- | --- | --- |
| Fits | The part's size with the chosen direction up, turned about it only if it does not fit as modeled | One piece, no margin for supports, clamps or runners |
| Wall thickness | A ray goes straight into the material from points all over the surface; the shortest way out through a face turned nearly back the other way is the thinnest wall | Sampled, so a very small thin spot can be missed; wedges sharper than about 37° read as thin |
| Thickest section | The largest ball inside, touching the surface at sampled points | Sampled |
| Overhangs | Surfaces leaning further from vertical than the process holds, other than what rests on the bed | Bridges count as overhangs. SLS needs no support |
| Draft | The tilt of each face from the pull direction | Undercuts are not detected |
| Inside corners | Concave sharp edges running along the tool direction | Tool reach is not checked |
| Holes | Read from hole features and circles in extrude and cut sketches | Holes in imported shapes are not seen |

Solids modeled here are built by the [geometry kernel](geometry-kernel.md), so findings can point at a named face. Imported boxes and cylinders are checked without names; an imported stack of pieces is not checked. A clean result does not promise the part can be made.
