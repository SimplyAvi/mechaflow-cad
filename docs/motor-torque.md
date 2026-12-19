# Motor torque

A motor in an assembly says which joint it drives. The app then works out the torque that joint needs, from the design, and judges the motor through a gear ratio. It is a rough static estimate that answers one question: can this motor, through this reduction, move this joint at all. It is not a dynamic simulation, and the result says so.

The numbers are in `src/library/motorTorque.ts` and `src/library/motorCheck.ts`; the form is `src/library/MotorDrive.tsx`; the check is the `motors` provider in `src/checks/providers.ts`. Every figure goes through `src/units`, so it follows the project's [unit system](units.md). A [layout](layout.md#what-each-joint-needs) shows the same estimate for its joints before any motor or part is in the design.

## Saying which joint a motor drives

Standard parts, **Check**, select the motor: **What it drives** holds

| Field | Meaning |
| --- | --- |
| Joint it drives | One of the assembly's turning joints (revolute and cylindrical mates). A sliding joint pushes rather than turns, and is not worked out here. |
| Gear ratio | Output turns per motor turn, 1 or more. `30` and `30:1` both read as thirty. 1 is direct drive. |
| Gearbox efficiency | The share of torque the gearbox passes on, default 90%. It applies above 1:1 only: a direct drive loses nothing. |

**Check motor torque** records the answer with the drive. The drive is kept on the motor's component, in its `metadata.motorDrive` (`mateId`, `gearRatio`, `efficiency` and what was `checked`), so it travels with the design and saves with it. Leave the motor's own Torque field above it empty: that field is a number you type for a motor, which this replaces with a worked-out one.

## What the joint needs

A joint of a [layout](layout.md#what-each-joint-needs) is worked out from the drawing, so the check and the Layout panel give one figure: stated masses, stand-ins with no part yet and [tension cables](layout.md#tension-cables) are counted as described there, and the check names the stand-ins it weighed from their size. A turning mate made by hand at a joint of the layout, on its axis and either at its point or on something standing there, such as the motor, is worked out the same way: what it turns, and everything that hangs from that, is added to what the drawing puts on the joint, in the panel and in the check. The angle range, limits and turning speed are those of the mate the motor drives. Where the layout cannot work that joint out, because nothing holds it or it is held from both sides, a mate made by hand there is worked out from its parts as below.

For any other joint, one made by mating parts, all three parts are worked out about the joint's axis, in the joint's own frame, from what is beyond the joint: the component it turns and everything that hangs from it through mates.

1. **Weight beyond the joint, at its worst pose.** Each component's mass (the weight it shows, with its basis: solid, printed estimate, published or measured; see [weights](weights.md)) times its centre's distance from the axis, added as vectors, times g. The lever is taken to be level, the worst pose of the joint turning. A joint drawn with a vertical axis, where weight turns nothing in that pose, is still worked out level, in case it is mounted another way, and the result says so. The other joints beyond are taken at their saved pose.
2. **The payload at its reach.** The brief's payload times g times its distance from the axis, across the axis. Where the design has a [grasp point](gripper.md) (set on the gripper body), the payload hangs from it: the distance is the grasp point's, measured from each joint, so the shoulder and the elbow each read their own lever. At the base of the chain, where the reach is measured from, the stated reach is held as well and the longer of the two is the lever, as in the [grip check](grip-check.md), so a design modeled shorter than its brief is not let off the brief; the joints beyond the base read only their own grasp point distance. A grasp point on a component that is not beyond the joint (on the base, say) puts no payload on it, and the result says so. With no grasp point the distance is the farthest corner of what is beyond the joint or, at the base of the chain, the stated reach where that is longer. The result says which: *read from the grasp point*, *the stated reach, longer than the N mm to the grasp point* (when the brief's reach is the longer), *the stated reach*, or neither.
3. **An allowance to speed the move up.** The moment of inertia of what is beyond the joint (point masses, and the payload at its reach) times an angular acceleration worked out from the cycle time: one move takes half of the cycle, speeding up for half of it and slowing down for the other half, `α = 16 × span / cycle²`. The span is the drive's angle range on the joint, else its limits, else a quarter turn, said as assumed. The cycle time is the stated one, else 5 s, said as assumed. The speed the joint must reach is the drive's turning speed where one is set, else the peak of that move.

The required torque is the sum, on a joint of a layout with the pull of any [tension cable](layout.md#tension-cables) across it taken off or added, multiplied by the project's required safety factor (default 2, kept in the project charter and set in the Checks panel; a higher factor stated on the motor is used instead). The Drive of a mate (Angle range and Turning speed, in its panel) is what the check reads.

### The gripper, and the motors, in the weight

Everything fastened beyond a joint is counted: the tool flange, the gripper body, its servo, the pinion and the jaws weigh on the shoulder and on the elbow at their own lever, so a gripper fastened to the forearm raises both figures by exactly its mass times g times its lever (a unit test holds that to the hand arithmetic). A **motor placed beyond a joint is counted too**: it is a part of the chain, so the elbow motor mounted on the upper arm is carried by the shoulder, and the result names it (`counting the weight of Elbow motor`). **The motor that drives the joint is never added to that joint**, wherever it is mated, and the result says that too. Give each joint its own motor to have each judged: every motor has its own row in the Checks panel, under its own name, worked out about its own joint.

![The Checks panel with a row for the shoulder motor and one for the elbow motor, the shoulder holding the payload at the stated reach, longer than its distance to the grasp point, and the elbow reading it from the grasp point on the gripper body](screenshots/motor-gripper-1440x900.png)

## What the motor gives

Its published torque rating (holding, continuous, stall: the rating's own label is quoted) times the gear ratio times the gearbox efficiency, against the required torque. Where the library rates a speed, the output speed (rated speed over ratio) must also reach the speed the move needs. Steppers publish none, so their speed is not checked, and the result says so.

A part beyond the joint with no mass yet is named and left out. A total with parts left out is only a floor, so a motor that would hold is then Not checked, never Pass; a motor that fails with them left out fails.

## What it answers

The result in the panel, and the row in the Checks panel, say Pass, Fail, Not checked or Out of date, with the figures: each of the three parts, what tension cables take off or add, the safety factor, the motor's torque through the ratio and how much is to spare or short. A fail names the smallest reduction that would carry it. Under it, **Library motors that carry it** lists every library motor with the smallest ratio of 1, 3, 5, 10, 15, 20, 30, 50 or 100 that carries both torque and speed, with the torque and speed it then gives, those with a rated speed first.

The Checks row bears on the payload, the cycle time and the safety factor, so those needs read Pass or Fail from it. It does not bear on reach, which only sets the lever.

**Out of date.** The check is recorded when you press the button. A fingerprint of the figures it rests on (the three torques, what tension cables take off or add, the speed, the motor, the joint, the ratio and efficiency) is kept with it. When the mass of a part, the payload, the reach, the grasp point, the cycle time, the joint's range or speed, the geometry, the gearing or the pull of a tension cable change, the figures no longer match and the row reads Out of date until you check again. A change to the required safety factor only changes the verdict, so it does not.

## Not done here

- Full dynamics: friction, backlash, damping, the torque-speed curve of the motor (a stepper's torque falls as it speeds up), and gearbox inertia.
- The weight of the reduction, and the weight of the motor on the joint it drives.
- Sliding joints, and joints in a closed loop of mates.
- A reducer library. Gear ratios are the user's, from a fixed ladder when listing what passes.
- Choosing the motor's joint from where it sits; the user says it. Only a motor mounted on a [layout](layout.md#motors-and-parts) joint has its recorded drive follow the joint it is on or, with no joint recorded, shows that joint's figures as Not checked.
