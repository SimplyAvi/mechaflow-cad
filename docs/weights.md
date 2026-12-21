# Weights

Every part, subassembly and assembly in the 3D workspace shows a weight together with what it rests on, and a total says how much of the plan it counts. All of it is in `src/precision/massProperties.ts` (the numbers) and `src/precision/WeightFigure.tsx` (how they read). Figures go through the project's [unit system](units.md).

## Basis

| Basis | Used when | Figure |
| --- | --- | --- |
| Solid | A part of your own with a material, and no 3D printing chosen: the process is still *not decided*, or it is resin, powder, machined or molded | exact volume × density |
| Printed estimate | The part's chosen process is FDM printing | the shell and infill the print estimate lays (`printedMaterial.ts`, a 1.2 mm solid shell and the infill share inside, without support), × density. The solid figure is shown beside it; at 100% infill they are the same and nothing is shown beside |
| Published | A standard part, or a standard screw made with New screw | the mass its library version publishes. None published means no weight, and the part is named as left out |
| Estimated | A standard screw, nut or washer the library has no published mass for, and every dowel and clevis pin, threaded insert, blind rivet, die spring and shaft coupling | its simplified shape as solid steel (an insert as brass, a rivet and a coupling as aluminium, a spring as a steel coil filling half its tube), which the library works out (source `mechaflow-estimate`). It is never labelled *Published* |
| Measured | You typed what the real part weighs (`measuredMassKg` on the part document, [schema](document-schema.md)) | what you typed, labelled *Measured*. It replaces any estimate, needs no material, and the calculated figure is kept beside it |

A part whose process has not been decided is never assumed to be printed. Choosing the process, or the analysis recommending one, changes the basis from solid to printed estimate; the study panel's gravity load still applies the modeled solid, which the reason it gives says.

The estimate of the printed weight is a generic profile's, as the print time and cost are: it is a way to compare designs and to size a motor or a screw, not a scale reading. Weigh the printed part and type it in when it matters.

## Where it shows

- **A part's left panel** (Weight): the figure, its basis, a sentence of what it rests on, and the *Measured weight* field. Clear the field to go back to the estimate.
- **A component** in an assembly, **a part node** and **a subassembly node** of the design tree: their weight and basis.
- **The assembly summary** under the tree: the total, how many components rest on each basis, and `Counts 3 of 36 planned parts` (the industrial arm plans 36 parts; the Plan tab says so, and how many are standard and how many are made). The planned parts it leaves out (not placed yet, or placed with no weight) are listed under *Which parts*. A total over a few of the planned parts never reads as the whole.
- A subassembly's total counts only the part nodes under it, with the same statement for them.

## The working

Under every weight is **How it was worked out**: its source (hand calculation, your word, or published or estimated by the library) and the steps, one each: the volume, the density, and for a printed estimate the surface area, the shell, the infill inside and the material laid, ending with what it would weigh solid. A decision's mass uses the same calculation (`weighShape`), so the decision table and the part panel always agree. See [decision evidence](decision-evidence.md#one-weight).

## What uses it

`partWeight` gives the basis; `partMassKg` is its figure, so everything that sizes from mass reads the same number the part shows: the assembly roll-up and center of mass, motor and fastener sizing (`library/sizing.ts`), moments beyond a joint and gravity (`precision/studyAutomation.ts`) and the car mass check (`analysis/run.ts`).

An assembly pins a copy of each part at a revision. Changing a part's process, infill or measured weight changes the assembly's weight when its component is updated to the new revision.

A layout's stand-ins and cables are weighed beside the parts, with what rides on the arm shown apart: see [machine mass](layout.md#machine-mass).

## Not done here

- The finite element solve still loads the modeled solid at its material's density, so a printed part's own weight is on the heavy side there.
- Infill is a share of the volume inside the shell; the weight does not model the infill pattern, top and bottom layers, or support.
