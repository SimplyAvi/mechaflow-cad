# The grip check

A parallel-jaw gripper holds its payload by friction. This check answers two questions about the gripper of [the gripper in the hand](gripper.md): can the servo press each jaw hard enough on the part for friction to carry the payload, and do the jaws open wide enough and close far enough for the part. It is a hand calculation and an estimate, not a contact simulation, and every row says so.

The numbers are in `src/library/gripForce.ts`; the form is `src/library/GripCheck.tsx`; the rows are the `grip` provider in `src/checks/grip.ts`. Every figure goes through `src/units`, so it follows the project's [unit system](units.md).

![The grip check on the gripper's servo: the force each jaw needs against what the servo gives, with how it was worked out](screenshots/grip-check-1440x900.png)

## Saying what the gripper holds

Standard parts, **Check**, select the gripper's servo (the library servo fastened to the gripper body). **What it has to hold** holds

| Field | Meaning |
| --- | --- |
| Pad friction (μ) | Friction of the pads on the part. Nothing is assumed in its place: with none stated the row is Not checked. 0.3 is the suggestion for plain printed plastic and 0.6 for a rubber pad, both assumed; 0.2 to 0.4 is the typical range for a friction grip. |
| Pinion efficiency (%) | The share of the servo's torque that reaches the jaws through the pinion and racks. 70% unless you change it; it is an estimate. |
| Share of a stall torque to count (%) | A stall rating is one a servo cannot hold, so at most half of it counts for holding a part: 50% unless you change it. A rating that is not a stall rating counts whole. Every library servo's torque is a stall rating today. |
| Width of the part | Optional, in the project's length unit. It is what the jaw travel is checked against. |

**Check the grip** records the answer with these figures. They are kept on the servo's component, in its `metadata.gripCheck` (`friction`, `efficiency`, `stallShare`, `partWidthMm` and what was `checked`), so they travel with the design and save with it. Nothing about the grip is stored in the document's schema.

## What each jaw needs

The payload is the brief's. Two jaws press on the part, each with force *F*, and friction at each pad holds it up:

`2 μ F ≥ safety factor × m (g + a)`

so each jaw needs `F = safety factor × m (g + a) / (2 μ)`. The safety factor is the project's required one (a higher one stated on the servo is used instead). The acceleration *a* is the swing of the arm: the angular acceleration the [motor check](motor-torque.md) allows for the joint nearest the base that carries the gripper (`α = 16 × span / cycle²`, a quarter turn in half of a 5 s cycle unless the joint, the drive or the cycle time says otherwise), times how far the part is from that joint, the stated reach or the grasp point, whichever is farther. Where no turning joint carries the gripper, no acceleration is added and only the part's weight is held. Where neither a reach nor a grasp point says how far the part swings, the grip is Not checked rather than guessed.

A stated **grip force** (a requirement of the brief, in newtons) is a second demand: each jaw has to press with at least that.

## What the servo gives

Through a pinion of radius *r* between two racks, a torque *T* presses on each jaw with `F = η T / (2 r)`: the pinion presses on both racks, each with `T / (2 r)`. *r* is the radius given to the jaws' rack-and-pinion in the mates ([the gripper in the hand](gripper.md#making-it)); the two jaws must share one. *T* is the servo's published torque rating, with a stall rating counted by the share above. A servo with no torque rating in the library is Not checked.

## What it answers

Two rows in the Checks panel, and the same words in the servo's panel:

- **Grip force against the payload.** Pass, Fail, Not checked or Out of date, with the force each jaw needs, the force the servo gives, how much is to spare or short, and under it **Library servos that carry it** at these assumptions, strongest first. A fail names the servos that would carry it, or, when none does, the pinion radius at which the strongest would. It bears on the **grip force** need (listed under Needs once a gripper exists, from the brief's grip force when one is stated), and, once worked out, on the payload and the safety factor. A not-yet-worked-out row bears on the grip force only.
- **Jaw travel against the part width.** Shown once something is stated about the grip. The jaws are measured at each limit of the pinion's turn, a box taken around each jaw, along the way the jaws slide, and held to its own slider travel (so a gripper turned with the arm is read as it is): the part has to fit between them open and the jaws have to close on it. This is measured between the jaw bodies, not the pad faces. The library does not record how far a servo turns, so the pinion's limits are taken as the travel: keep them inside your servo's. Not checked until a part width is stated and the pinion has limits.

Not checked is never Pass: a missing friction, efficiency, payload, pinion radius, servo or torque rating leaves the row Not checked and says which. Both rows go **Out of date** when what they rest on changes: the payload, the acceleration, the servo, the pinion radius, the jaws' size or travel, the friction, the efficiency, the stall share, a stated grip force, or the part's width. A change to the required safety factor only moves the verdict.

Under **How it was worked out** each row lists its steps and the sources of the assumptions: the friction range and the factor of safety of 4 suggested for a friction grip (Parker, gripper catalogue 1835cint, read 2026-12-17), the form of the balance with the number of pressing jaws in the denominator (Festo's gripper selection guide, read 2026-12-17), and the servo's own published torque. The pinion efficiency and the pad frictions of 0.3 and 0.6 are labelled assumptions: test the pads you will use.

Learning changes nothing here: the check is never asked for, the rows keep their working, and a decision linked to one reads as it does for any other check ([decision evidence](decision-evidence.md)).

## Not done here

- Contact: pad compliance, wear, the part's own finish, a part that is not held by friction alone, or one that is pinched off its centre.
- The servo's holding torque as it heats, its travel and its backlash. The library records no travel.
- Whether the arm can reach the grasp point.
- Fingers other than two parallel jaws on one pinion.
