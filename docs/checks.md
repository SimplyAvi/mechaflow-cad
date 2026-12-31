# Checks

The **Checks** panel (Analyze tab, Check group) is the one place that says whether the open design works. It lists every need the user stated and every check that has been worked out, each as one of four states:

| State | Meaning |
| --- | --- |
| Pass | Worked out against the current design, and it holds. |
| Fail | Worked out against the current design, and it does not hold. |
| Not checked | Nothing has judged it yet, or what judges it could not run. |
| Out of date | It was worked out before the design changed, so it says nothing now. |

Every row says why, has a **Show me** action that takes the user to the component, face, study or panel concerned, and a suggested fix where there is one. The Analyze tab and the Checks button carry a count of the checks that fail or are out of date. A failing or out-of-date check marks the component's row in the tree, and the system tree node standing for it. The design rationale report carries the same states in its Checks section and its open items.

## Checks for a person

A design started for a person (see [the body outline](body-outline.md)) lists only the checks that matter on any of the parts of the body it is for: what is worn, and, on a part that keeps its motors, what pulls with its motors and drivers. A design for the forearm, wrist or hand has no motor, so it keeps the cable check and leaves out the motor, driver and grip checks. A design for the hip, thigh, knee, lower leg or foot is for a passive suit, with no motor and no battery for power (see the [hip assist standard](hips-assist-standard.md)): it keeps the checks of what is worn and its small wiring, the cable check for its cords, and the hollow link, bolt and pin checks for its frames, and leaves out the motor, driver, power budget, fuse and stop checks. A motor, driver or supply placed in such a design is still checked: its row is listed when it fails, is out of date or bears on a stated need, and under **Show every check**. The list is of every part picked, so a design for the legs with the upper arm or the chest and back lists those checks again. A check about a stated need, one that fails and one that is out of date are always listed, so narrowing never hides a problem. The Checks panel says how many are left out and **Show every check** lists them all. Designs for standard robotics list every check.

## Needs and checks

A **need** is something the user stated: the design brief's requirements and what the project accepted from its purpose. A **check** is something worked out about the design. Each check names the needs it bears on, and a need is the worst of its checks: with none it is Not checked, and it is Pass only when every check that bears on it passes. A need with no check never reads Pass.

Besides Pass, Fail, Not checked and Out of date, a check may be a **Note**: something worth reading that may be exactly what you mean. A note is counted apart, is never something to fix and judges no need.

Judged now: payload, reach, cycle time, weight limit (the stated mass budget), budget, grip force, and the project's required safety factor (default 2, kept in the project charter and set in the Checks or study panel). Any other stated number is listed too, as Not checked.

| Check | Reads | Bears on |
| --- | --- | --- |
| Standard part against its ratings | what the design asks of a placed standard part, at the larger of its own safety factor and the project's | safety factor, and payload for screws sized from it |
| Screw loads | loads recorded by Size fasteners, compared with the loads worked out now | out of date when the design or payload changed |
| Bolted joints | every screwed joint: the tension and shear each screw takes at the worst pose, from the weight it holds up and the payload, against the screw's rating, and the material under the head, washer and nut (crushing and pull-through) and around a tapped hole's thread (stripping), a rough estimate, at the required safety factor; worked out from the design as it is, so never old ([bolt check](bolt-check.md)) | payload, safety factor |
| Study | the safety factor of a solved study, and its fingerprint | safety factor |
| Process rules, printer fit | the rules of how each part of your own is made | none |
| Pressure on the skin | only that it is not checked, in a design with a [forearm cuff](measuring.md#forearm-cuff): nothing works out how hard it or its straps press | none |
| Parts fit together | the placed parts of an assembly, compared in pairs: material they share, and holes of parts that meet which are not on one axis ([Assembly fit](assembly-fit.md)) | none |
| Cables clear the parts | each cable run drawn at its real thickness against the exact solid of every part: Fail where it goes through material with no opening, Pass where it clears the parts or goes through a hole wide enough for it, naming the hole; worked out while Wiring is open and Out of date when the wiring or a part changes; a Fail offers a hole or groove to review ([wiring](wiring-electronics.md#where-a-cable-meets-the-parts)) | none |
| Cable heat | each cable run's wires, warmed by the current entered for each, against the heat limit of the material of every part the cable goes through and against the wire's own insulation: Not checked with no current (never Pass), Fail with a larger opening or a sleeve suggested and the working shown, Out of date when a current, gauge, insulation, route or part changes; an estimate from a published ampacity table, not a thermal simulation ([wiring](wiring-electronics.md#wire-heat)) | none |
| Tension cable | each [tension cable](layout.md#tension-cables) of the layout: its highest tension with pulley friction, times the design factor or the project's safety factor where that is higher, against what it holds at its end fittings; its pulleys against the sizes published for its construction; and the load on each anchor and pulley against what you say it holds. Not checked with no breaking strength, a **Note** while it has no tension; a rough static estimate | safety factor, once something is compared |
| Hollow link | each [hollow link](layout.md#hollow-links) of the layout: the bending moment at its root, from the static estimate of the joint there, as stress in the tube against what its material is rated to at the project's safety factor. Not checked where the material has no strength figure or the link stands upright; bending only, a screening estimate | safety factor, once something is compared |
| Weight | the placed parts against the stated weight limit; once a layout is drawn, the whole [machine mass](layout.md#machine-mass) (placed parts, stand-ins and cables) against that limit, the target set on the layout, or 5 kg for a wearable arm | weight limit |
| Motor torque | the torque the joint a motor drives needs, from the weight beyond it at its worst pose (gripper and other motors included), the payload at its reach (the grasp point's once one is set, or at the base joint the stated reach where that is longer) and an acceleration allowance from the cycle time, or for an arm from a person lifting with it where that asks more, with slides at the worst of their travel, against the motor's rating through its gear ratio and the required safety factor; one row for each motor, so an arm's shoulder and elbow are each judged; Out of date when what it was worked out from changes ([motor torque](motor-torque.md)) | payload, cycle time, safety factor |
| Driver | a stepper driver wired to a motor and a supply: the motor's rated current per phase against what the driver gives bare and with the cooling you say it has, and the supply's voltage against the driver's motor supply range; Not checked until it is wired to both ([below](#stepper-drivers)) | none |
| Stop | advisory: whether a stop is present in the motor power path of the model's wiring, with no claim that the arm is safe or certified; Fail reads "No stop in the power path" and Show me opens the Emergency stops to add; Not checked until the motor supplies are wired to a power supply ([below](#the-stop-in-the-power-path)) | none |
| Voltage and pin rules | the electronics of the design: the rail on each supply pin against the range its part takes (a servo's supply, a converter's input, a driver's motor and logic supplies, a relay coil, a fuse and relay contacts), every pin a part needs connected or left unconnected with a reason, and one ground among the parts that have one; recorded when you press Check the rules in Wiring, Not checked until then, and Out of date when a net, a pin left alone or a part changes ([below](#voltage-and-pin-rules)) | none |
| Power budget | each rail a library supply or DC-DC converter makes: the loads wired to it (through any fuse, stop or relay) at what they can draw, against the source's rated current and power with a margin kept free; Fail when over or short of the margin, Not checked while a load's figure is missing ([below](#power-budget-and-fuse)) | none |
| Fuse | the fuse's rated current against the ampacity of the thinnest wire behind it from the published table, and against what the loads behind it draw ([below](#power-budget-and-fuse)) | none |
| Grip force | the force each jaw of a gripper needs to hold the payload by friction, against what the gripper's servo gives through the pinion ([grip check](grip-check.md)), a hand calculation and an estimate; Out of date when what it was worked out from changes | grip force, payload and safety factor once worked out |
| Jaw travel | whether the jaws open wide enough and close far enough for the stated part width | none |
| Screw and holes | each screw against the hole in every part it joins and its washer and nut ([standard parts](standard-parts.md#a-screw-and-its-holes)) | none |
| Sizes joined | what each mate joins: two holes, a shaft in a hole, a bearing seat or a bearing's shaft, with the matching size offered for review; a **Note**, never a failure ([standard parts](standard-parts.md#sizes-of-joined-parts)) | none |
| Hole shear | a hole made for a standard screw or pin, against a load stated across it, at the required safety factor ([standard parts](standard-parts.md#a-hole-made-for-a-screw)); a hole a placed pin goes through is judged with the pin | safety factor |
| Pin joints | every placed dowel or clevis pin: whether it shears (said here only, not again under Standard parts' ratings), from its size, steel and shear planes against the load stated on it or its hole, else the weight it holds and the payload, and whether it suits its holes; Not checked while a part it goes through does not build or cannot be read; worked out from the design as it is, with a pin size offered only once the parts build with it and its holes keep their walls all the way round ([pins](standard-parts.md#pins)) | payload, safety factor |
| Keys and retaining rings | a keyway against the torque stated for it (key shear and keyseat bearing), and a ring groove against its axial load (ring and groove capacity) and its edge margin, at the required safety factor ([shafts](shafts.md#will-it-hold)) | safety factor |
| Inserts, rivets, springs and couplings | every placed one, and each load stated on a hole made for one: an insert’s pull-out, a rivet’s shear, a spring’s deflection and a coupling’s torque, and whether a placed one still suits every hole it was placed in; said here only, not again under Standard parts’ ratings ([standard parts](standard-parts.md#inserts-rivets-springs-and-couplings)) | safety factor; payload too where a rivet's load is worked out from the design |
| Seal grooves | each O-ring or gasket groove: squeeze, how full the groove is and the ring's stretch or fit, against its maker's limits at nominal sizes, and Fail when a later feature cuts into or fills the groove; Not checked while the groove does not build ([seal grooves](seals.md)) | none |
| Bearing seats | a bearing and its seat against the radial and axial loads stated for it, at the required safety factor, and a shaft shoulder too small for the inner ring ([bearing seats](bearing-seats.md#will-it-hold)) | safety factor |
| Downloaded files | a drawing or print file downloaded from a part, against the part now | out of date when the part changed since |

**Budget** is judged for an assembly of standard parts: the list prices of the priced parts, in US dollars as the library records them, against the stated budget (`src/checks/budget.ts`). A budget in US dollars needs nothing more. A budget in another currency reads Not checked, and says where to enter a rate, until you enter once what one unit of it is in US dollars (**Budget rate** in the Checks panel, kept in the project charter as `budgetRate` for that currency only). There is no built-in rate: it would go stale and need a source and a date. With a rate it reads Fail when the priced parts are already over the budget: a total that is over the limit is a result even before the rest is counted. Under the budget it reads Pass only when every planned standard part (each standard part node of the design's plan) is placed and priced, and every placed standard part has a price; a design with no plan is judged on what is placed. Until then it reads Not checked, as "within budget so far", naming how many planned standard parts are not yet placed and priced, because a total that leaves parts out is only a lower bound and says nothing yet about the whole design. The industrial arm's plan includes standard parts the library records no price for (the Mean Well supply, the Omron relay and limit switch, the Eaton fuse and the MG996R servo), so it reads Not checked until those are priced or swapped for priced ones. Even a Pass says plainly what is not in the total: the parts you make, wire and connectors, shipping and tax, and it is an estimate from list prices, not a quote. Reach has no check yet and reads Not checked, and so does the cycle time until a motor says which joint it drives. A load typed in by hand on a screw is never called out of date; only loads that Size fasteners recorded are (`loadsFrom` in the instance metadata).

## Voltage and pin rules

`src/checks/pinRules.ts`, with the working in `src/library/pinRules.ts`. One row for the open assembly once it has any wiring, **Voltage and pin rules**, shown in the Checks panel and in the Wiring panel under **The arm's wiring** (**Wiring by role** in a design made from no arm template). It reads the library's published ratings and the nets; it is a rule check, not an electrical simulation.

- **Rail against range.** For each pin that has a range, the nets are followed from the pin (through a fuse, an emergency stop's contacts or a relay's contacts, as for the [driver](#stepper-drivers)) to a library supply, DC-DC converter or the controller's 5 V pin, and that output's voltage is read from the library. The pins and what each is held to: a servo's or integrated motor's `V+` (its supply or bus voltage range), a converter's `VIN` (input range), a controller's `VIN` (input limit), a driver's motor supply and logic supply pins (their ranges), a motion sensor's `VIN` (its supply range), a relay's `Coil 1` (the maker's operate-to-maximum range for the coil: 16.8 V to 40.8 V for the 24 V coil, 70% to 170% of rated, so a trimmed 24.5 V or 26.4 V rail passes and a 12 V one reads too low) and a relay's contacts and a fuse's blades (the most they are rated to switch or carry). The MG996R on a 24 V net reads Fail naming the net, the pin and its 4.8 to 7.2 V range, with a fix that suggests a DC-DC converter. Two outputs at different voltages on one net also fail. A rail that meets no supply, or an output with no voltage in the library, is Not checked.
- **Pins a part needs.** A servo needs signal, supply and a ground; a driver its motor supply, coils, step, direction and a ground, and its logic supply where it has the pin; a supply its mains and output pins; a relay its coil and common contact; a motion sensor its supply, data, clock and a ground; a stop and a fuse both contacts. A part with some pins wired and a needed one open reads Fail naming them. A pin left unconnected on purpose with a reason ([Mark unused](wiring-electronics.md#wiring-the-whole-arm)) is dealt with. A part with nothing wired yet is Not checked, because it is not started, not wrong.
- **Common ground.** The ground pins of one part (a controller's three `GND`, a driver's two) are one point, as on the boards, and the nets they sit on are one ground. Parts whose grounds fall on two grounds read Fail: a signal between them has no return path. MechaFlow cannot tell an isolated supply from a mistake, and says so.

| State | When |
| --- | --- |
| Not checked | the rules have not been checked yet (press **Check the rules** in Wiring), or a part has nothing wired, a rail meets no supply or a voltage is missing in the library. Never Pass while any of these holds. |
| Pass | every pin on a rail is inside its range, every pin a part needs is connected or left alone with a reason, and the grounds are one. |
| Fail | a rail is outside a pin's range, two outputs share a net, a needed pin is open on a part that is partly wired, or the grounds are separate. Each finding says what to do. |
| Out of date | a net (including only its name), a pin left alone or a part changed after the rules were checked; the earlier findings are hidden, because they say nothing about the wiring now. Check again. |

**What it is not.** No voltage drop along a wire, no ripple, no load, no switching order and no schematic. A supply with an adjustment range is judged at its stated output. A motor supply pin is also judged with the driver's current in the driver's own row, so a wrong supply fails in both.

## Stepper drivers

`src/checks/drivers.ts`, with the working in `src/library/driverCheck.ts`. One row for each stepper driver of the library in the open assembly, found by what the wiring joins:

- **The motor** is any library motor whose leads are wired to the driver's four *Motor coil* pins (the pins with the library's `motor-coil-1` to `motor-coil-4` [roles](standard-parts.md#role-keys): `1A 1B 2A 2B` on the A4988, `A1 A2 B1 B2` on the DRV8825). Its rated current per phase is the library's number, in A.
- **The supply** is found by following the nets from the driver's *Motor supply* pin (`VMOT`), straight through a fuse (`Blade 1` to `Blade 2`), an emergency stop's normally closed contact (`NC-1` to `NC-2`) and a relay's contacts (`C` to `NO` or `NC`), to the output of a library power supply (`+V`) or DC-DC converter (`VOUT`). Its voltage is the output the library gives. The row names what the rail passed through. A pin joined to nothing that makes a rail is Not checked. This is a walk through the wiring, not an electrical simulation (`src/library/rail.ts`).
- **The cooling** is yours to say, under **Cooling and supply** for the driver in Standard parts, Check: *None: bare board* or *Heat sink or fan*. Saying nothing is the bare board. It is kept on the component, so it travels with the design, and MechaFlow takes your word for it: it does not check that a heat sink or fan is big enough.

| State | When |
| --- | --- |
| Fail, needs cooling | the motor's rated current is over the driver's current per phase on the bare board but within what the maker gives with extra cooling, and no cooling is stated. For example a 2.0 A motor on the DRV8825 (1.5 A bare, 2.2 A with extra cooling). The fix says to fit a heat sink or fan and say so, or to choose a driver that carries it bare, naming the library drivers that do. |
| Fail, over | the motor is rated more than the driver gives even with extra cooling (or the maker gives no cooled figure). |
| Fail, supply | the supply's voltage is outside the driver's motor supply range (a 6 V converter on a driver that starts at 8.2 V, or a supply above the range). It fails whatever the cooling is. |
| Pass | both figures hold, with the cooling you stated where the motor needs it (the row says it counted on it). |
| Not checked | the driver is not wired to a motor or to a supply, a figure is missing in the library, or a source gives no output voltage. It is never Pass while a figure is missing. |

Each row shows the two figures with the share used and, under **How it was worked out**, every figure with its label, what it does not cover, and its source with link and the day it was read. A supply with an adjustment range (the Mean Well's 21.6 to 28.8 V) is judged at its stated output and the range is noted.

**What it is not.** A comparison of published figures: not a thermal or electrical simulation. It does not know the current limit you set on the driver (a driver can be set below a motor's rating, which gives the motor less than its rated torque), the enclosure or the air around it, or how long the motor runs, and the library figures are the maker's for a particular board. The library has no TMC2209 driver yet; one with a higher bare-board rating would pass the same motor with no cooling stated.

![The Checks panel: the DRV8825 on the 24 V supply with a heat sink, passing with both figures](screenshots/checks-driver-pass.png)

![A 6 V converter feeding a driver whose motor supply starts at 8.2 V: Fail with the figure over 100%](screenshots/checks-driver-voltage.png)

![Standard parts, Check, for the driver: the cooling choice, and the verdict](screenshots/standard-parts-driver-cooling.png)

## The stop in the power path

`src/checks/stop.ts`, with the working in `src/library/stopCheck.ts`. One advisory row, **Stop in the motor power path (advisory)**, for an assembly that has a stepper driver or a converter that feeds a motor or servo. It reads the wiring drawn in the model and says whether a stop is in it. It never says the arm is safe or certified, and it does not certify that it stops.

For each *Motor supply* pin of a driver, and the input of each converter that feeds a motor, it follows the nets through a fuse, an emergency stop's contact, a relay's contacts and a converter to a power supply (`+V`), as the [driver check](#stepper-drivers) does. A stop counts for a pin when opening its normally closed contact alone leaves no route to a supply: either its contact (`NC-1` to `NC-2`) is in the route, or it is in series with the coil (`Coil 1`, `Coil 2`) of a relay whose normally open contact (`C` to `NO`) is, and the coil's other end reaches the supply's `-V` (a coil that could never pull in is not counted, and the row says so). On the way back the ground pins of one part are one point, as for the common ground, so a coil returned through the controller's or a driver's other ground pin counts. The walk is the one shared rail walk (`src/library/rail.ts`), over the library's pin roles and rail table ([role keys](standard-parts.md#role-keys)). A relay's normally closed contact does not count, and a wire round the stop defeats it.

| State | When |
| --- | --- |
| Fail | some motor supply can be fed from a power supply with no stop to open it. The row reads "No stop in the power path", names the driver or converter, says a stop is in the design but not on that path when one is, and the fix says to add a latching emergency stop with a normally closed contact from Standard parts (Emergency stops) in series with the motor supply or the relay coil. Show me opens the library on that type. |
| Pass | every motor supply is behind a stop. The row is not a bare Pass: its tag reads "Pass - read first", with an amber border and a "!" glyph instead of the green tick (it still counts as a pass), and its first sentence says that releasing the stop can bring motor power back on its own, because the check does not look for a reset. Where the stop circuit is the one Wire the arm made, it adds that the arm's wiring plan has none (the standards ask that one is needed); for a stop wired by hand it does not name the plan. Then it says how a stop is present, for example "in series with the coil of Motor power relay, whose normally open contact is the motor supply", and Show me selects the stop. |
| Not checked | a motor supply pin is not wired to a power supply, so its path cannot be followed. Never Pass. |

![The stop row with no stop in the wiring, at 1440 by 900](screenshots/checks-stop-absent.png)

![The same row with a normally closed stop in series with the relay coil](screenshots/checks-stop-present.png)

Fail here is advice, not a verdict on the machine: it is Fail because a stop is not in the wiring, and a design with no motor power has no row. The working names what it does not look at: whether the stop is wired to the controller, how fast the arm comes to rest, whether releasing the stop restarts motion on its own, which stop category the machine needs, and whether the contacts can break the load. It points to two standards by name, read on 2026-12-17, and does not reproduce them: ISO 13850, *Safety of machinery, Emergency stop function, Principles for design* (https://www.iso.org/standard/59970.html), and IEC 60204-1, *Safety of machinery, Electrical equipment of machines, General requirements* (https://webstore.iec.ch/en/publication/26037).

## Power budget and fuse

`src/checks/power.ts`, with the working in `src/library/powerBudget.ts`. One row for each **rail** (a library supply's `+V` or a DC-DC converter's `VOUT` that is wired to something) and one for each **fuse** that is wired.

**The method is not a sum of rated currents.** The rail is walked from its output pin through any fuse, emergency stop contact or relay contact to every part that takes power from it, and each is counted at what it can draw from *that* rail:

| Load | Counted at | From |
| --- | --- | --- |
| Servo or brushed motor | its running current, and at **stall** as the worst case (a jammed gripper asks for it) | the library's `currentA` ratings |
| Relay coil | its rated coil current | the library |
| Motion sensor | its sensor chip's supply current; the board's regulator and pull-ups draw more, which is not published | the library |
| DC-DC converter | its output power over the **lowest efficiency** the maker gives (the library's "Efficiency" fact), taken at the rail it hangs on | the rail below it, worked out first |
| Stepper driver and its motors | the heat in the two windings, `2 x winding voltage x rated current`, times an allowance of 2, over the rail voltage, and never more than the two phase currents added | the motor's rated current and its **winding voltage** (rated current x the datasheet's resistance per phase: 3.2 V for the NEMA 17) |

A chopper driver switches the supply onto a winding for part of each cycle and holds it at the rated current, so a stepper driver takes far less from its supply than the phase currents added up: for the film's arm 1.07 A each against 4 A. The allowance of 2 covers the driver's own loss and the motor's mechanical output, which the library holds no figure for, and it is **assumed**: the row says so, and the plain sum is shown beside the figure. Both stepper drivers are counted at once, and every load at its worst at once.

The worst case is held to **80 % of the source's rating**, so 20 % is kept free (the published figures are typical or at room temperature); the row shows the margin it leaves, and the power against the supply's rated power as well. The 24 V rail of the film's arm draws 2.94 A of the supply's 6.5 A, the 6 V rail 2.5 A (the servo at stall) of the converter's 5.5 A.

| State | When |
| --- | --- |
| Fail | the loads can draw more than the source's rated current (a servo's stall current above the converter's rating, for example), or leave less than the margin free, or draw more than 80 % of its rated power. The fix names the current to choose and the library parts that give it. |
| Pass | the worst case is inside the rating with the margin. |
| Not checked | a load's figure is missing (the SG92R has no current in the library; a stepper with no winding voltage; a part the library gives no current for on this rail; a part of your own, not in the library, wired to the rail), the source has no rated current or output voltage, or nothing that takes power is wired to it. It is never Pass while a figure is missing, and a fail is still a fail when another load's figure is missing. |

The **fuse** row compares the fuse's rated current with the ampacity of each wire behind it: the nets reached from the blade that does not lead to the supply, through any stop or relay, and the supply's return. The ampacity is from the published table in `data/wire-ratings.seed.json` for the wire's gauge and insulation, less the factor the same page prints for more than three wires carrying current in one cable (a wire with no current entered counts as carrying some). A fuse must open **at or below** what the thinnest wire may carry; otherwise the wire can run hotter than its insulation allows before the fuse opens, and the fix says a fuse rating at most what the wire carries, or the gauge that would do. It also fails when the loads behind it draw more than its rating, since it would open in normal use. The wire from the supply to the fuse is the supply's to protect, and the row says so. It is Not checked while a part of your own, not in the library, is on its load side, or a library part the budget gives no current for and does not pass the rail through (a limit switch wired into the supply, for example), since the wires beyond that part are not known. It does not know how fast a fuse opens (the library does not record the time-current curve).

Every figure has its working under **How it was worked out**, with the source link and the day it was read, and each row says it is an estimate from published ratings and not an electrical simulation. Not covered: the way a supply's rating falls with temperature, start-up inrush, voltage drop in the wires, the controller's own 5 V logic rail, and how long a load stays at its worst. The arm's wiring plan makes the coil wire between the stop and the relay 20 AWG for this reason: a 22 AWG wire (9 A allowed) behind the 10 A fuse fails the fuse row.

![The Checks panel: the 24 V supply against the drivers, converter and relay on it, passing with its margin](screenshots/checks-power-budget.png)

![The fuse against a 22 AWG wire it cannot protect: Fail, with the wire named and what to use](screenshots/checks-fuse-fail.png)

## Adding a check

Checks register in `src/checks/registry.ts`. A provider is a pure function of `CheckInput` (the open document, the units, the library, the stated needs, the study and process-rule results) returning `CheckEntry` rows; give each a stable `id`, the `needs` it bears on, the `components` it concerns (for tree marks) and a `show` target. Register it once with `registerChecks`; the panel, the ribbon count, the tree marks and the report pick it up. A provider that throws shows as a Not checked row, never as Pass. The fit check, the motor check and the bolt check were. A check may also offer `remedies`, fixes that put one review in the queue when pressed; the screw and hole check does.

Every figure goes through `src/units`, so the panel follows the project's unit system.

## Decisions that rest on a check

A [decision](design-rationale.md) can link to any check listed here, a study's included. It then reads Backed by analysis while the check passes, Out of date when the check goes out of date and Contradicted when it fails; see [what a decision rests on](decision-evidence.md). Only checks whose id survives edits to the design can be linked.
