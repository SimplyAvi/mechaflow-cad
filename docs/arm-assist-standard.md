# Arm assist standard (AS-1)

The arm assist standard is the one way MechaFlow takes a cable-tension assistive arm, worn on the shoulder, upper arm, elbow and forearm, from a person's sizes to a lift rating, a motor check and its printed parts. It follows the same eight steps every time, and each step says what it decided and why. The same sizes and choices always give the same design, the same design code (`AS1-XXXX-XXXX`) and the same exported files. It is patterned on the [hand assist standard](hand-assist-standard.md), and everything it works out is read off code the app already has: the [simulated arms](sample-arms.md) and [forearm cuff](measuring.md), the [lift readout](motor-torque.md#what-the-arm-can-lift), the [motor check](motor-torque.md), the [cable-side warning](layout.md#tension-cables), the [mass budget](layout.md) and the [lightest wall](layout.md) of a link. No new physics is added.

Everything in it is simulated: a simulated body and arm stand in for the person, and nothing here is built, bought or tried on anyone. It is a design draft, not a medical device. A clinician must check fit, skin and joint movement before anyone wears it.

## Where it starts

1. **New design…**, then **Design for a person**, then pick **Shoulder**, **Upper arm**, **Elbow** and **Forearm** (and the hand, if wanted) on the [body outline](body-outline.md), **Continue**, and the side. The standard is offered when the shoulder, the elbow and the forearm, wrist or hand are all among the parts.
2. **Try a simulated arm** takes one of the 12 simulated arms of that side at its true sizes and opens the standard at once. Or **Measure their arm**, and pick the arm from **Simulated arm** in the first step.

**Arm standard** in the Body group of the Assembly tab, and **Open the arm assist standard** in the person panel, open it again. A design for the whole arm keeps the [layout](layout.md), the motors and their checks; a design for the forearm, wrist or hand alone does not (see [body outline](body-outline.md)).

## The person in the view

A design for the whole arm shows the person it is for in the 3D view: the [lifelike simulated body](lifelike-body.md#in-an-arm-assist-design) standing on the floor at their standing height, on the design's side, with the designed arm as long and as big round as the arm measured or simulated for it. Before the arm is drawn, that arm is held level forward from the shoulder, palm down, the way the standard draws it; once drawn, it lies along the layout from the shoulder point through the elbow toward the palm hook, and turns with a point dragged in the layout. Once the hand's length and breadth are measured, the simulated forearm and hand the hand assist is fitted to are drawn at the body's wrist; the measured sections are drawn over the skin either way. The person gives way during the hand assist's cup grab, and once test rings or the hand assist standard's cuff or pieces are made in the design. The person is not drawn wearing the finished arm: there is no harness, no cables along the body and no battery.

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
- `e2e/journeys/arm-standard.ts`: the gate journeys, three simulated left arms each taken through the whole standard twice to the same design code and the same exported files, the person standing in the view for each, and a right arm (sample arm 06) drawn along the standing person, whose elbow follows the layout's when it is dragged.

## Code

`src/measure/arm/`: `standard.ts` (the steps and checks), `machine.ts` and `machineChoice.ts` (the arm drawn from a person's sizes and its motors chosen), `cuffs.ts`, `progress.ts` (where a design stands and the actions on the document), `wearer.ts` (the person standing in the view), `standardExport.ts` and `ArmStandardPanel.tsx`.
