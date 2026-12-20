# The gripper in the hand

A parallel-jaw gripper is designed as parts of the arm's own assembly, not drawn beside it: a tool flange screwed to the forearm, a gripper body, a servo from the standard-parts library, a pinion on the servo and two jaws that slide on the body. One control opens and closes both.

The industrial-arm (version 3) and robot-gripper (version 2) templates plan these parts: *Tool flange* in the wrist, and in the *Gripper* group *Gripper body*, *Finger drive* (*Gripper actuator*, *Drive pinion*, *Drive bearing*), *Left jaw*, *Right jaw*, and the two pads. The arm plans 36 parts, with its electronics, so the assembly's weight says `Counts 7 of 36 planned parts` once the forearm, flange, body, pinion, two jaws and servo are placed ([weights](weights.md)). The robot gripper's *Drive linkage* is now the *Drive pinion*, a rack-and-pinion drive being what the plan builds.

![The gripper in the arm's hand: flange, body, servo, pinion and two jaws, with the grasp point set between the jaws](screenshots/gripper-in-hand-1440x900.png)

## Making it

1. Model and place the parts from the plan, as for any node. Put clearance holes (Ø4.5 mm for M4) through the forearm and the flange where they meet.
2. Mate them: flange to forearm and body to flange *Fastened*, the servo to the body *Fastened*, the pinion to the body *Revolute* about its axis with a limit (for example 0 to 90 degrees), and each jaw to the body as a *Slider* with its travel limits, the two on opposite sides.
3. Select a jaw's Slider in the Mates list. Its panel has **Rack and pinion**: choose the pinion joint, give the pinion radius, and tick *Slides the other way* for the second jaw. *Follow the pinion* makes the jaw ride the pinion: its travel is the radius times the turn, held to its own limits. The panel states the stroke over the pinion's limits. A jaw that follows has no travel of its own to enter, counts no degree of freedom, and *Move on its own* releases it.
4. Turn the pinion (its Rotation field) or run **Preview motion** from Explode & motion. Both jaws move together, the same distance in opposite directions, and nothing else of the gripper moves. The preview strip says how far each jaw travels from closed. Nothing is saved by the preview.
5. Select the gripper body and, under **Grasp point**, press *Set between the jaws*, or type the X, Y and Z of the point. It is drawn as a red ring and cross in the view and stays on the body as it moves. It is where the payload hangs: the [motor check](motor-torque.md) reads each joint's payload lever from it.

Add fasteners proposes the M4 screws, washers and nuts for the shared holes. The [fit check](assembly-fit.md) then passes, counting the new parts, and the [bolt check](bolt-check.md) lists the joint between the forearm and the flange, with the payload's weight and the gripper's own.

## Opening it with the wrist

[Wrist control](wrist-control.md) opens and closes this gripper from the wearer's wrist, read by two motion sensors.

## In the file

A following slider's `coupling` and the assembly's `graspPoint` are in schema version `2.24` ([document schema](document-schema.md#rack-and-pinion-and-the-grasp-point)). A file from `2.23` opens unchanged.

## What this does not do yet

The pads, the bearing and the servo's travel are planned or placed but their data is not read: the library records no stroke for the servos. The [grip check](grip-check.md) judges that the servo can press the jaws hard enough for the payload and that the jaws' stroke suits a part's width, reading the couplings stored here and the grasp point for how far the part swings. Nothing yet checks that the grasp point is reachable. The [motor check](motor-torque.md#the-gripper-and-the-motors-in-the-weight) reads the grasp point as well: each joint's payload lever is its distance to the point (at the base joint, the stated reach where that is longer, as the grip check does), and the flange, body, servo and jaws are weighed on the shoulder and the elbow.
