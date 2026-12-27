# Arm assist standard (AS-1)

The arm assist standard is the one way MechaFlow takes a cable-tension assistive arm, worn on the shoulder, upper arm, elbow and forearm, from a person's sizes to a lift rating, a motor check and its printed parts. It follows the same eight steps every time, and each step says what it decided and why. The same sizes and choices always give the same design, the same design code (`AS1-XXXX-XXXX`) and the same exported files. It is patterned on the [hand assist standard](hand-assist-standard.md), and everything it works out is read off code the app already has: the [simulated arms](sample-arms.md) and [forearm cuff](measuring.md), the [lift readout](motor-torque.md#what-the-arm-can-lift), the [motor check](motor-torque.md), the [cable-side warning](layout.md#tension-cables), the [mass budget](layout.md) and the [lightest wall](layout.md) of a link. No new physics is added.

Everything in it is simulated: a simulated body and arm stand in for the person, and nothing here is built, bought or tried on anyone. It is a design draft, not a medical device. A clinician must check fit, skin and joint movement before anyone wears it.

## Where it starts

1. **New design…**, then **Design for a person**, then pick **Shoulder**, **Upper arm**, **Elbow** and **Forearm** (and the hand, if wanted) on the [body outline](body-outline.md), **Continue**, and the side. The standard is offered when the shoulder, the elbow and the forearm, wrist or hand are all among the parts.
2. **Try a simulated arm** takes one of the 12 simulated arms of that side at its true sizes and opens the standard at once. Or **Measure their arm**, and pick the arm from **Simulated arm** in the first step.

**Arm standard** in the Body group of the Assembly tab, and **Open the arm assist standard** in the person panel, open it again. A design for the whole arm keeps the [layout](layout.md), the motors and their checks; a design for the forearm, wrist or hand alone does not (see [body outline](body-outline.md)).

## The person in the view

A design for the whole arm shows the person it is for in the 3D view: the [lifelike simulated body](lifelike-body.md#in-an-arm-assist-design) standing on the floor at their standing height, on the design's side, with the designed arm as long and as big round as the arm measured or simulated for it. Before the arm is drawn, that arm is held level forward from the shoulder, palm down, the way the standard draws it; once drawn, it lies along the layout from the shoulder point through the elbow toward the palm hook, and turns with a point dragged in the layout. Once the hand's length and breadth are measured, the simulated forearm and hand the hand assist is fitted to are drawn at the body's wrist; the measured sections are drawn over the skin either way. The person gives way during the hand assist's cup grab, and once test rings or the hand assist standard's cuff or pieces are made in the design. From the first sizes on, the person wears the arm assist ([worn on the body](#worn-on-the-body)).

## Worn on the body

From the moment a design for the whole arm has an arm to work from, the person in the view wears the arm assist: every part of it in 3D on the lifelike body, where it would sit on them. Before **Draw the arm** the parts are the ones the standard would draw from the person's sizes; once the arm is drawn they follow the layout's points, so dragging the elbow in the layout moves the worn hinge, cuffs and cables with the arm. The cables are routed again at each pose.

The view opens on the person's front, close enough to tell the parts apart. The parts that face you are named, and a part on the far side of the body is not named through it. A name goes over its part or, where another name is already there, under it; a name with room in neither place is left out. The names are placed in the order they matter: what holds the machine on the person and what stops it first, then what drives it, what is on the arm, and last the cables and the frame between them. So a small part beside larger ones, such as the elbow hinge, can go unnamed from one side, and zooming in gives more names room. **Turn the person** (the card under the view cube: **Front**, **Side**, **Back**) turns them, because half of what is worn is on the back. The front is seen from the free arm's side of straight ahead: from the worn arm's side that arm, held out ahead, would cross the chest strap and the stop button. The view's own buttons (**Iso**, **Front**, fit and the rest) bring the whole person back. The line at the bottom of the window says what the view shows and what to do next.

With the **Layout** panel open the layout's lines, points and names are drawn over the worn person, where the points can be dragged, and the worn parts go unnamed until it closes. Closed, the layout's lines leave the view. The layout mounts each motor on the joint it turns, which is how the [lift](motor-torque.md#lifting-for-a-person) is worked out; worn, each motor is drawn where it would be, at the back, on the drum it winds. So that each motor is seen once, the two motor solids the design keeps at the joints, inside the person's arm, and their motion chips are left out of the view while it shows the arm assist worn. **Explode**, which would have no solid to move, is off until then and says so. They are back with the layout open, where they are the ones moved.

### What is drawn, and where each part's place comes from

| Part | From | Where |
| --- | --- | --- |
| Two shoulder straps, chest strap, waist belt | This drawing | On the trunk's skin: each strap 90 mm from the body's middle, over the shoulder from the back plate to the belt; the chest strap 130 mm below the shoulder joints; the belt 390 mm below them, on the top of the hip bones where a pack's hip belt sits |
| Back plate, 190 mm wide, with a 10 mm pad | This drawing | Flat on the back's skin, from 30 to 350 mm below the shoulder joints |
| Battery: an 8S1P pack of Molicel INR-21700-P45B cells (28.8 V, 130 Wh) | This drawing, from the parts library | On the back plate, low, nearest the belt that carries its weight |
| Controller: an Arduino Uno Rev3 board | This drawing, from the parts library | On the back plate, above the battery |
| Stop button: a 22 mm latching emergency stop (Maple Systems PBS113), and its cable | This drawing, from the parts library | On the worn arm's shoulder strap, 80 mm below the shoulder joints, where the other hand reaches it; its cable runs over the shoulder to the controller |
| Shoulder drum, elbow drum, hinge pulley, guide pulley | The standard's layout | At the layout's own forward and upward places behind the shoulder, each as wide as the layout has it |
| Shoulder motor, elbow motor | The standard's layout | One for each motor the layout mounts, at the drum of the cable it winds |
| Back frame | This drawing | A mast between the two drums, an arm to each pulley and to the shoulder's pivot, and two struts to the back plate that carries it |
| Shoulder pulley, elbow pulley, elbow hinge, cable anchor | The standard's layout | At the layout's shoulder, elbow and anchor points |
| Upper arm bar, forearm bar | The standard's layout | Along the layout's links, as thick as the standard's tubes |
| Upper arm cuff, forearm cuff | The standard's cuffs | At the standard's place along the arm, with its length, 2.4 mm wall and 3 mm liner gap |
| Hand assist | The [hand assist standard](hand-assist-standard.md) | On the back of the hand and fingers, its forearm piece on the back of the forearm; with the powered grip as the hand end, the space the grip is given at the end of the forearm bar instead |
| Palm hook | The standard's layout | Left where it is (below) |
| Elbow cable, shoulder cable | The standard's layout | From each drum over its pulleys to its anchor, along the layout's own route |
| Power cable | This drawing | From the battery to the controller, along the upper strut and the mast to each motor |

The rows marked "this drawing" are this drawing's choices, not the standard's: the standard sizes the arm, and says nothing yet about how the back unit is carried. The harness's and the back plate's sizes are for a person 1750 mm tall and scale with standing height.

The battery, the controller and the stop button are picked from the parts library so that the back unit is drawn at the size of real parts. The standard names no pack, supply, controller or stop, and checks none of them. Each pick is the library's only part of its kind that can be worn:

- **The battery** is the one battery pack the library lists. Its other power source is a mains supply, which is not carried on a back.
- **The controller** is the library's one controller board.
- **The stop button** is the library's one emergency stop. It latches, so a press stays pressed until it is released by hand.

Nothing here checks the pack's voltage, current or run time against the standard's motors, or says what the controller and the stop are wired to.

### The picture agrees with the figures

The standard's layout is flat: every point of it lies in one plane through the arm, and the lift, motor and mass figures are all worked from it. The worn picture only reads it.

- That plane is stood beside the arm, on its outer side, the same distance out all along: the widest half-width of the upper arm's cuff, its liner gap and wall, 8 mm of clearance, and half the upper bar (91 mm for the median simulated arm). Every pulley, drum, anchor and hinge keeps the layout's own forward and upward place, so a point is where the figures have it, moved sideways only.
- Each pulley and drum has the layout's diameter (110, 100, 40 and 40 mm pulleys and 50 mm drums), and each cable's worn length is the layout's routed length.
- The two cables that share the shoulder's and the elbow's pulleys run side by side, 24 and 36 mm out from the bars, so they do not pass through each other. That changes neither cable's length.
- The forearm cuff is the standard's own cuff, placed on the measured forearm. The upper arm's cuff is at the standard's place and length, and follows the body's skin there, since the standard knows the upper arm only as a share of standing height.

### How the parts sit on the body

Unit tests hold each attachment, for simulated arms 01, 12 and 24 on the left and 06 on the right:

- A cuff's inner face stands off the skin by its 3 mm liner, and by up to 2 mm more where its ends flare. The forearm cuff's band is widened where needed so it is nowhere inside the arm, which leaves it up to 1 mm further out in places.
- Webbing pulled snug presses up to 3 mm into the skin; no hard part is inside the skin at all.
- The back plate lies on the back, behind the body's middle, and each shoulder strap passes over the top of its shoulder.
- No part is at a place that is not a number, even with the elbow dragged onto the shoulder.

### The palm hook

The palm hook is left where the layout has it, at the hand's centre, and as it is. Its place is being decided separately, so the worn view lists it as "left where it is", draws it with a dashed name, and no check judges it.

### What the drawing shows that the standard does not settle

- **The upper arm's cuff meets the armpit.** The standard puts the cuff over the middle three fifths of the upper arm, which reaches to within 65 mm of the shoulder joint. On the lifelike body the chest and the arm run into each other there, so the worn cuff is cut back where it would pass through the body. The standard's cuff is unchanged; the picture shows where it would not fit.
- **The back unit's mass is not in the mass budget.** The battery, the controller, the stop button, the harness, the back plate and the back frame are not in the standard's [mass](#the-steps) figure, which counts the motors and gearboxes, the links, the cables, and the cuffs, elbow hardware and hand end as allowances.
- **The back frame stands well clear of the body.** The layout has the drums 200 mm behind the shoulder and the shoulder's drum 300 mm above it. The picture draws them there.
- **The cuffs' closing straps are not drawn.**
- **The free arm** hangs 12° out from the side, so its hand is clear of the belt.

## The steps

The panel shows the eight steps as dots on a line, the step to do next marked, and each step's figures under **Decided** with the reasons under **Why**. Each step that has checks shows them, Pass or Fail, with where the limit comes from.

1. **Body and size.** The body outline, the arm from a simulated arm (or the forearm measured from photos, [measuring](measuring.md)), and the upper arm from standard body proportions. A simulated arm gives its own forearm length and hand length (`forearmLengthMm` and `hand` of the [measured reference](document-schema.md#measured-reference)), which size the forearm and hand links and the [lift](motor-torque.md#lifting-for-a-person)'s lever, so a long arm's rating is worked at its own reach. The upper arm, and a forearm or hand whose length is not in the measurement, are shares of standing height, so a taller person's links and lever are longer.
2. **Forearm and upper-arm cuffs.** The forearm cuff the [forearm cuff tool](measuring.md) makes for the measured forearm. The upper arm is not measured: its cuff is the same tool run on five stand-in readings of the forearm's widest section scaled by 1.1, an average adult's ratio, which a clinician replaces by measuring. Each cuff is weighed as a ceiling (shell and liner as solid bands, the opening taken out) and held as an allowance in the machine's mass.
3. **The hand end.** One choice: **the hand assist standard** (recommended: no motor, springs open the fingers and the wearer grips) or **the powered grip, worked by the wrist control** (the study's). Heavy loads hang from a palm hook on the forearm frame, so the wrist stays free. The hand assist standard's own checks join this standard's, each with its words; its figures (finger stiffness, grip, wrist raise, grasps) are the wearer's, typed here as they are in the hand standard. The hand end is weighed as the study's 135 g allowance either way, since the hand assist's pieces are the cuff's and hang on the forearm.
4. **Motors and cables.** Two motors at the back, from the standard parts library, wind the shoulder and elbow cables, laid out from the person's sizes the way `src/test/lightArm.ts` draws the 5 kg arm study: the arm level at shoulder height, three aluminium tube links, the back frame's drums and pulleys at the study's places, the cable the study's. Each motor is the lightest the library has that holds its joint at its worst pose, and with the elbow bent, at the project's [safety factor](checks.md), using the motor check. **Draw the arm** puts it in the layout. Every point of it is yours to move by dragging in the layout (**Open the layout to move the motors**); the standard reads the layout back, so every check after this step is worked again from where it now stands, and a layout moved by hand is kept as it is. If the person's sizes change afterwards, or a point is deleted from the drawing, the step reads **needs an update**, and **Draw the arm again to these sizes** replaces the drawing. Until then the checks run on the arm the standard would draw now, or, for a layout moved by hand, on that layout as it stands, and the parts are not exported. Choosing another hand end does not change the drawing.
5. **What the arm can lift.** The most the hand can lift with the elbow bent and with the arm stretched out, against the rating of the 5 kg arm study: **25 lb** with the elbow bent and **20 lb** at full reach.
6. **Motor check and cable sides.** Each joint's motor at the worst pose, and the cable-side warning: which side of each pulley a cable passes, drawn on the side that asks less.
7. **Mass and the lightest walls.** The whole machine against **5 kg**, with every link at the thinnest wall that holds its bending at the safety factor (never under 1 mm). The motors and gearboxes, the links as tubes, the cables by the metre, and the cuffs, elbow hardware and hand end as allowances are added up by the layout's mass budget.
8. **Pass or fail, design code and parts.** Every check in one list. For each failure, **To pass** says what would make it pass: a motor and reduction that holds, a wall, the other side of a pulley, a mass to take off, or the hand end's own words. Then the design code, a clinician's tick and **Export the parts**.

### When a check fails

A design that fails is not to the standard until it passes. The summary's **What would make each failure pass** lists each failing check with its remedy. Nothing is exported until every check passes, the arm is drawn and a clinician has been told to check this design's code. A failing hand check is the hand assist standard's own (for example the small simulated arm's skin checks once its wearer's fingers are typed twice as stiff as a relaxed stroke hand's, which no lighter spring fixes); choosing the powered grip, drawing the arm again, removes the hand's checks.

A motor that needs a reduction comes from the library as a bare motor; a bare motor's gearbox is not weighed by the library, so its mass is a floor, and the standard prefers a joint module or a bare motor with no reduction where one holds the joint.

### Exporting

**Export the parts** writes `arm-assist-<code>.zip`: `design-sheet.md`, with every decision, its reason, every check, what would make a failure pass and the code, and one print file in `print/` for each printed part: the forearm cuff, the upper arm cuff, and the hand assist's rings, linings, back-of-hand piece, forearm piece and coil carrier (with the hand assist standard's hand, the forearm piece stands in the forearm cuff's shell's place). Each STL carries the clinician's note in its header and is in millimetres standing the way it is to be printed. The motors, cables, pulleys and tubes are bought or cut to the layout and are in the checks, not the files.

## Same inputs, same design

The design is worked out only from the measured arm (with its forearm and hand lengths where it holds them), the person's side and standing height, the hand end and its figures, and the safety factor. Nothing is random and nothing reads the clock; no layout or part id goes into the code. The code digests every step's decisions, every check's verdict and how every part is drawn. The arm drawn into a design is the arm the standard would draw, so drawing it does not change the code; moving it by hand does.

## The simulated arms

| Arm | Hand end | Result |
| --- | --- | --- |
| Small (sample arm 01) | Hand assist standard | Passes; with fingers twice as stiff (0.06 N·m) it fails the three skin checks of the hand and passes with the powered grip |
| Median (sample arm 12) | Hand assist standard | Passes |
| Large (sample arm 24) | Hand assist standard | Passes |

Every simulated arm of the person's side works: choosing another arm works every step and every check again.

## Saved files

The standard keeps the hand end chosen, how the machine in the layout was drawn and the design code a clinician was told to check in the design's own free-form metadata (`metadata.armStandard`), and the machine itself in the layout and its motors. No field of the document format was added, so the schema version is unchanged.

## Tests

- `src/measure/arm/standard.test.ts`: the same design for the small, median and large arm, the rating and mass, a taller person, the failures and their remedies, the powered grip, the arm drawn into a design and one moved by hand, and a saved file read back.
- `src/measure/arm/ArmStandardPanel.test.tsx` and `standardExport.test.ts`: the panel's steps and the design sheet.
- `src/measure/arm/wearer.test.ts`: the person standing in the view, sized, posed along the layout and joined to the simulated hand ([lifelike body](lifelike-body.md#in-an-arm-assist-design)).
- `src/measure/arm/worn.test.ts`: the arm assist worn on the body for simulated arms 01, 12 and 24 (left) and 06 (right): every part drawn, each attachment (the cuffs' inner faces on the skin within their liner, the back plate on the back, the straps over the shoulders, nothing inside the skin past its padding), the cables from drum to anchor at three poses, the worn picture against the layout, and which parts are named from the person's front, side and back.
- `e2e/journeys/arm-standard.ts`: the gate journeys, three simulated left arms each taken through the whole standard twice to the same design code and the same exported files, the person standing in the view for each wearing every part of the arm assist, and a right arm (sample arm 06) drawn along the standing person, whose elbow and worn parts follow the layout's when it is dragged, and who is turned to their back, side and front. That right arm's worn step also holds each motor drawn once, and a picked motor's card clear of the bar that turns the person.

## Code

`src/measure/arm/`: `standard.ts` (the steps and checks), `machine.ts` and `machineChoice.ts` (the arm drawn from a person's sizes and its motors chosen), `cuffs.ts`, `progress.ts` (where a design stands and the actions on the document), `wearer.ts` (the person standing in the view), `worn.ts` (the arm assist as they wear it), `standardExport.ts` and `ArmStandardPanel.tsx`.
