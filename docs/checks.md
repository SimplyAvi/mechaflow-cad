# Checks

The **Checks** panel (Analyze tab, Check group) is the one place that says whether the open design works. It lists every need the user stated and every check that has been worked out, each as one of four states:

| State | Meaning |
| --- | --- |
| Pass | Worked out against the current design, and it holds. |
| Fail | Worked out against the current design, and it does not hold. |
| Not checked | Nothing has judged it yet, or what judges it could not run. |
| Out of date | It was worked out before the design changed, so it says nothing now. |

Every row says why, has a **Show me** action that takes the user to the component, face, study or panel concerned, and a suggested fix where there is one. The Analyze tab and the Checks button carry a count of the checks that fail or are out of date. A failing or out-of-date check marks the component's row in the tree, and the system tree node standing for it. The design rationale report carries the same states in its Checks section and its open items.

## Needs and checks

A **need** is something the user stated: the design brief's requirements and what the project accepted from its purpose. A **check** is something worked out about the design. Each check names the needs it bears on, and a need is the worst of its checks: with none it is Not checked, and it is Pass only when every check that bears on it passes. A need with no check never reads Pass.

Judged now: payload, reach, cycle time, weight limit (the stated mass budget), budget, and the project's required safety factor (default 2, kept in the project charter and set in the Checks or study panel). Any other stated number is listed too, as Not checked.

| Check | Reads | Bears on |
| --- | --- | --- |
| Standard part against its ratings | what the design asks of a placed standard part, at the larger of its own safety factor and the project's | safety factor, and payload for screws sized from it |
| Screw loads | loads recorded by Size fasteners, compared with the loads worked out now | out of date when the design or payload changed |
| Bolted joints | every screwed joint: the tension and shear each screw takes at the worst pose, from the weight it holds up and the payload, against the screw's rating, and the material under the head, washer and nut (crushing and pull-through, a rough estimate), at the required safety factor; worked out from the design as it is, so never old ([bolt check](bolt-check.md)) | payload, safety factor |
| Study | the safety factor of a solved study, and its fingerprint | safety factor |
| Process rules, printer fit | the rules of how each part of your own is made | none |
| Parts fit together | the placed parts of an assembly, compared in pairs: material they share, and holes of parts that meet which are not on one axis ([Assembly fit](assembly-fit.md)) | none |
| Cables clear the parts | each cable run drawn at its real thickness against the exact solid of every part: Fail where it goes through material with no opening, Pass where it clears the parts or goes through a hole wide enough for it, naming the hole; worked out while Wiring is open and Out of date when the wiring or a part changes; a Fail offers a hole or groove to review ([wiring](wiring-electronics.md#where-a-cable-meets-the-parts)) | none |
| Cable heat | each cable run's wires, warmed by the current entered for each, against the heat limit of the material of every part the cable goes through and against the wire's own insulation: Not checked with no current (never Pass), Fail with a larger opening or a sleeve suggested and the working shown, Out of date when a current, gauge, insulation, route or part changes; an estimate from a published ampacity table, not a thermal simulation ([wiring](wiring-electronics.md#wire-heat)) | none |
| Weight | the placed parts against the stated weight limit | weight limit |
| Motor torque | the torque the joint a motor drives needs, from the weight beyond it at its worst pose, the payload at its reach and an acceleration allowance from the cycle time, against the motor's rating through its gear ratio and the required safety factor; Out of date when what it was worked out from changes ([motor torque](motor-torque.md)) | payload, cycle time, safety factor |
| Screw and holes | each screw against the hole in every part it joins and its washer and nut ([standard parts](standard-parts.md#a-screw-and-its-holes)) | none |
| Downloaded files | a drawing or print file downloaded from a part, against the part now | out of date when the part changed since |

**Budget** is judged for an assembly of standard parts: the list prices of the priced parts, in US dollars as the library records them, against the stated budget (`src/checks/budget.ts`). A budget in US dollars needs nothing more. A budget in another currency reads Not checked, and says where to enter a rate, until you enter once what one unit of it is in US dollars (**Budget rate** in the Checks panel, kept in the project charter as `budgetRate` for that currency only). There is no built-in rate: it would go stale and need a source and a date. With a rate it reads Fail when the priced parts are already over the budget, and Pass when they are within it, and the row says plainly that the total is a floor: pieces with no price, the parts you make, wire and connectors, shipping and tax are not in it, and it is an estimate from list prices, not a quote. Reach has no check yet and reads Not checked, and so does the cycle time until a motor says which joint it drives. A load typed in by hand on a screw is never called out of date; only loads that Size fasteners recorded are (`loadsFrom` in the instance metadata).

## Adding a check

Checks register in `src/checks/registry.ts`. A provider is a pure function of `CheckInput` (the open document, the units, the library, the stated needs, the study and process-rule results) returning `CheckEntry` rows; give each a stable `id`, the `needs` it bears on, the `components` it concerns (for tree marks) and a `show` target. Register it once with `registerChecks`; the panel, the ribbon count, the tree marks and the report pick it up. A provider that throws shows as a Not checked row, never as Pass. The fit check, the motor check and the bolt check were. A check may also offer `remedies`, fixes that put one review in the queue when pressed; the screw and hole check does.

Every figure goes through `src/units`, so the panel follows the project's unit system.

## Decisions that rest on a check

A [decision](design-rationale.md) can link to any check listed here, a study's included. It then reads Backed by analysis while the check passes, Out of date when the check goes out of date and Contradicted when it fails; see [what a decision rests on](decision-evidence.md). Only checks whose id survives edits to the design can be linked.
