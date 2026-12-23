# Wrist control

The person who wears or steers the arm opens and closes its hand with their wrist. There is no switch: the wrist comes up and the hand opens, the wrist goes down and the hand closes.

**Wrist control** is on the ribbon beside **Preview motion**, under Explode & motion, on any assembly except a design for a person's forearm, wrist or hand, which has no motor (its [hand assist](hand-assist.md) is moved by tension cables). It needs a [gripper](gripper.md): a revolute pinion with limits and two jaws that follow it.

![The wrist control panel beside a gripper, the wrist raised and the jaws open](screenshots/wrist-control-1440x900.png)

## The rule

| The wrist | The hand |
|---|---|
| Up 20° or more, held 0.5 s | Opens |
| Down 20° or more | Closes |
| Anywhere in between | Stays as it is |

The band in the middle is what keeps a load from being dropped. A wrist that wobbles, or that rests level while the person carries something, asks for nothing, and the hand does not chatter at a threshold because opening and closing are 40° apart. Opening is the step that can drop a load, so it alone waits: a raise shorter than the hold does nothing. Closing is at once.

The three figures can be changed in the panel: each angle from 5° to 60°, the hold from 0 to 5 s. They are starting values, not from a study. Set them to the range the wearer can move comfortably.

## The sensors

**Add wrist control** places two motion sensors from the [standard parts](standard-parts.md#electronics), each an Adafruit LSM6DSOX breakout (an accelerometer and a gyroscope, 1.7 g): one for the back of the hand and one for the forearm. The wrist angle is the difference between what the two read, positive with the wrist up.

One sensor on the hand would not do. It reads how the hand is tilted against gravity, so lifting the forearm with the wrist straight would read as a raised wrist and open the hand under the load. A flex sensor across the wrist was set aside: it senses bending one way, and the library has no part to read it through.

The sensors are parts of the design like any other: they are in its weight and its parts list, and they can be chosen in the view and bought. They are first set down beside the design, since the design holds no model of the wearer. Removing either one removes the wrist control.

Which sensor is which is their [wiring role](wiring-electronics.md#wiring-roles). Giving one sensor the other's role swaps the two, giving a sensor role to another part makes the wrist control read that part, and leaving a sensor role with no placed part removes the wrist control.

## Wiring

With the sensors placed, the Wiring panel's [Wire the arm](wiring-electronics.md#wiring-the-whole-arm) joins them to the controller: its 5 V and ground to each, and one I2C bus (data and clock) that both sit on. The forearm sensor's address pin is pulled high from the hand sensor's 3.3 V output, so the two answer at different addresses (`0x6B` and `0x6A`) on the one bus. The pins the plan leaves alone are marked unused with a reason.

The panel says **Both sensors are wired** once each has supply and ground, both share one data net and one clock net with another part, only the forearm sensor's address pin is pulled high from a 3.3 V output, and no third sensor board is on the data net, since the board has only the two addresses. Wires made by hand under **Connect** are held to the same.

When a sensor role moves after wiring, the wires **Wire the arm** ran for the old roles come off in the same step: the address wire when the two swap, and all of a board's when it is no longer a sensor. Press **Wire the arm** again to run them for the new roles. Wires made by hand stay as they are.

## Trying it

The panel has a slider for the wrist angle, painted with the three zones of the rule, a drawing of the forearm and hand, and the gap between the jaws. The gripper in the view moves as the slider does, between the two ends of the pinion's own limits and no faster than [Preview motion](gripper.md#making-it) would move it.

The preview starts with the wrist level and the gripper as the design has it. A gripper saved part-way open reads **Hand part open** and stays there until the wrist crosses a threshold; opening it from there waits for the hold like any opening.

With reduced motion turned on in the system, the jaws jump instead of moving.

While the panel is open the pinion and jaws are the wrist's, so they cannot be dragged; other parts, the sensors among them, can still be picked in the view. A part dragged over one the wrist has moved does not join it, because the design has that one somewhere else. Moving the wrist saves nothing. Adding the control, changing its figures and removing it are edits, each one Undo.

## What this does not do

- It is a preview of the rule, not a program for a board. No firmware is written.
- Sensor noise, drift, the filtering that turns two readings into an angle, and a lost signal are not modelled.
- No force is computed. Whether the servo grips hard enough is the [grip check](grip-check.md).
- The cables from the arm to the wearer are not routed, so their length and weight are not counted.
- Only the wrist is read, and only the hand answers it: no other gesture or sensor.

## In the file

The assembly's `wristControl` holds the two sensors' instance ids, `openAboveRad`, `closeBelowRad` and `openHoldS`; the gripper it drives is read from the mates. It is in schema version `2.46` ([document schema](document-schema.md#wrist-control)). The rule, its preview and the edits are in `src/precision/wrist.ts`.
