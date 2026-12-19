# Bolt check

Every screwed joint of an assembly reads Pass or Fail in the [Checks panel](checks.md), with its numbers, with no button to press. The check is worked out from the design each time the design is read, so it follows the weight of the parts, the payload and the screws, and is never older than they are. It is a rough static estimate that answers one question: do these screws, and the material they press on, hold what the joint carries, at the project's required safety factor. It is not a joint analysis, and the result says so.

The numbers are in `src/library/bolts.ts`, on the loads of `analyzeFasteners` in `src/library/sizing.ts`; the check is the `bolts` provider in `src/checks/providers.ts`. Every figure goes through `src/units`, so it follows the project's [unit system](units.md).

## What a joint is

The screws that hold the same components, as in [sizing a joint](standard-parts.md#sizing-a-joint): the component a screw is fastened to, those with a hole it passes through, and a bought part such as a motor whose thread its tip reaches. One row stands for the whole set ("Base – Top: 4 × M5"); a screw that holds nothing is one row of its own, Not checked.

## What it checks

**The screws.** The load each screw takes is the one Size fasteners proposes: the weight of what comes loose from the anchored component without the joint, plus the payload of the brief at the farthest point of what is carried, at the worst pose (gravity may act in any direction, so each moment is taken at its worst direction), plus the torque of a motor the joint holds. Tension is compared with the screw's published proof load and shear with its estimated shear rating, each multiplied by the required safety factor. Where the joint's parts are cut apart in more than one plane, as a bolt through both ears of a clevis, the shear is shared by those planes; the number and where they cross (thread or plain shank) can be set on the placed screw in **Standard parts, Check**. A number set higher than the joint shows is used, and the row warns with both counts.

**The material under the screws.** Under the head, or its washer, and under the nut or its washer, the part with the clearance hole is held to two limits, both from the tension on the screw:

| Limit | Worked out as | Against |
| --- | --- | --- |
| Crushing | tension over the ring the head or washer presses on, from the hole's edge to the washer's outside (or the head's) | what the material bears pressed on its surface |
| Pull-through | tension over the wall the head would shear out: the washer's outside perimeter times the thickness that carries load | the material's shear strength, 0.6 of its tensile strength |

**The thread in a tapped hole.** Where a screw threads into a modeled part, the tension is also held against what strips that thread: 0.5 π × pitch diameter × the length of thread engaged, times the material's shear strength. Only thread the shank reaches counts: a **Thread** feature cut short is taken where it lies in its hole, from the end it starts at, and a hole with several counts them all. The least engaged screw of the set decides. Where the hole is made for a threaded insert, the insert [pulling out](standard-parts.md#inserts-rivets-springs-and-couplings) of the part is judged in place of the thread.

Printed material is taken at its **across-layers** strength, the weaker of the two, because which way the screw loads the layers is not worked out. The wall that carries load is the thickness of an FDM part's two shells plus its infill share of what lies between (the shell is the generic profile's, `data/print-processes.seed.json`), the same split the printed weight uses. Other material is taken at its handbook tensile strength.

Each row's wording names these figures as a **rough estimate**: the strengths are assumed typical values for comparing designs, not test data (see [3D printing](3d-printing.md)), and the check does not count tightening (the preload of a screw tightened by hand may crush soft plastic before any load arrives), creep, fatigue or impact.

## Pass, Fail, Not checked

| State | Meaning |
| --- | --- |
| Pass | Every link holds at the safety factor, and every load and every material is known. The row names the weakest link and how much of its limit it uses. |
| Fail | Any link is over its limit, even with parts left out of the load. The row names the weakest link and how many others are over. |
| Not checked | It holds for what is known, but it is never called Pass: a part with no mass yet, bending that the screws cannot resist, a part under the head with no material or no strength on record, a screw with no published strength (set and self-tapping screws), a hole the screw was placed through that is gone or still being built, or no part with a hole modeled under the head. Or the loads cannot be worked out at all: nothing is anchored, what is behind the screws is not modeled, or the screws hold nothing. |

A joint held to a higher safety factor than the project's, stated on its screws, is held to that.

## An overload

A failing joint suggests what would carry it. For the library's listed socket head screws (M3 to M8, class 8.8) with no tapped hole, every hole still modeled and the shear taken through the thread, each suggestion is found by working the joint out again with the load shared among the new set, the new screw's rating, head and washer, and the hole the new size takes:

- the smallest larger screw with the same number of screws, with a button that queues one review for it ([choosing a screw](standard-parts.md#a-screw-and-its-holes)) which resizes the holes, hardware and drawings together;
- the smallest number of the same screws, spread the same way;
- where the head presses on the plastic alone and is not sunk in a seat, a washer under it.

Where nothing in the library carries it, the row says so and suggests spreading the load over more screws, moving it closer to the joint, or holding the part another way.

Where a head or nut has nothing to press on because it is [out of its seat, inside a part or over a countersink](standard-parts.md#counterbores-and-countersinks), the row says how to seat it instead.

Any other failing joint is advised in words only: a larger or stronger screw, a longer thread engagement, or more screws.

## It stays current

The Checks panel runs the check whenever the design changes: the mass of a part (its material, its process or infill, a measured weight), the payload, the screws, the holes or what is mated to what. There is nothing to rerun. The loads Size fasteners records on the screws, for the selection check and the bill of materials, are separate and still go Out of date when the design moves on.

## Not done here

- Preload, friction between the clamped faces, fatigue, creep, impact and joint stiffness.
- The thread of a motor or of any other part whose tapped hole is not modeled.
- The direction of the layers against the screw: the weaker strength is always taken.
- Plates that spread the load.
- Bending of the plate between screws.
