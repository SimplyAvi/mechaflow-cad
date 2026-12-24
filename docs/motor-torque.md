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

1. **Weight beyond the joint, at its worst pose.** Each component's mass (the weight it shows, with its basis: solid, printed estimate, published or measured; see [weights](weights.md)) times its centre's distance from the axis, added as vectors, times g. The lever is taken to be level, the worst pose of the joint turning. A joint drawn with a vertical axis, where weight turns nothing in that pose, is still worked out level, in case it is mounted another way, and the result says so. The other turning joints beyond are taken at their saved pose, and every slide beyond at the [worst place of its travel](#slides-the-worst-of-their-travel).
2. **The payload at its reach.** The brief's payload times g times its distance from the axis, across the axis. Where the design has a [grasp point](gripper.md) (set on the gripper body), the payload hangs from it: the distance is the grasp point's, measured from each joint, so the shoulder and the elbow each read their own lever. At the base of the chain, where the reach is measured from, the stated reach is held as well and the longer of the two is the lever, as in the [grip check](grip-check.md), so a design modeled shorter than its brief is not let off the brief; the joints beyond the base read only their own grasp point distance. A grasp point on a component that is not beyond the joint (on the base, say) puts no payload on it, and the result says so. With no grasp point the distance is the farthest corner of what is beyond the joint or, at the base of the chain, the stated reach where that is longer. The result says which: *read from the grasp point*, *the stated reach, longer than the N mm to the grasp point* (when the brief's reach is the longer), *the stated reach*, or neither.
3. **An allowance to speed the move up.** The moment of inertia of what is beyond the joint (point masses, and the payload at its reach) times an angular acceleration worked out from the cycle time: one move takes half of the cycle, speeding up for half of it and slowing down for the other half, `α = 16 × span / cycle²`. The span is the drive's angle range on the joint, else its limits, else a quarter turn, said as assumed. The cycle time is the stated one, else 5 s, said as assumed. The speed the joint must reach is the drive's turning speed where one is set, else the peak of that move.

The design's own case is the sum, on a joint of a layout with the pull of any [tension cable](layout.md#tension-cables) across it taken off or added. The required torque is that or, where it is larger, the case of [a person lifting](#lifting-for-a-person), multiplied by the project's required safety factor (default 2, kept in the project charter and set in the Checks panel; a higher factor stated on the motor is used instead). The Drive of a mate (Angle range and Turning speed, in its panel) is what the check reads.

### Slides: the worst of their travel

A slider or planar mate (and the slide of a cylindrical mate) is dragged to test a design, so where it happens to stand says nothing about what a joint's motor must hold. No torque figure or verdict of a joint motor is read from there: the slides beyond the joint, that of the mate the motor turns where it also slides (a planar mate) and, where a tension cable crosses the joint, those that move the joint or an end or pulley of the cable on their own (an arm on a rail, strung to a fixed post), are tried over their whole travel and the largest torque on that motor is kept (`src/library/travel.ts`). The [grip check](grip-check.md) is not worked out this way: it still reads how far the grasp point is from the joint where the slides have been dragged to, so its result can change with a drag.

- **With no tension cable across the joint**, every combination of the ends of the travels is tried. A slide moves things in a straight line and every term of the torque is convex in that movement, so the largest is at an end and this is exact. Where it was made is used only for a slide that changes nothing.
- **With a tension cable across the joint**, the cable's ends and pulleys move with the slide and its pull can be worst between the ends. The ends, three places evenly between them and where the slide was made are tried in every combination. The result is the worst of those places, and says so; a place between them can be a little worse.
- **Sliders on one pinion** move together, so they are tried as one travel: the pinion's turn, with each slider stopping at its own limits.
- **With more than 4,096 combinations** (13 or more slides that move on their own, or about 5 with a cable; a planar mate counts as two), the joint is said to be not worked out, and its motor is Not checked, never Pass. Setting the slides that stay put to Static brings the number down.

A slide, made by hand or by the layout, takes along everything it carries: the parts mated to what slides, their stand-ins and the masses stated for them, and the joints, envelopes and cable ends drawn there, the first joint of an arm that slides as a whole included. Each thing goes with the one part it stands on, so where a sliding joint moves several parts, each takes only its own. What a slide carries is measured from where its mates put it, not from where it is drawn or has been dragged to. A turning mate made by hand is worked out about its own place on the part it turns on, so a motor that slides takes its joint with it.

Each joint can have its worst at a different place, and the result says where: `Slider 1 at 100 mm (at the end of its travel limit)`, as the mate's own Travel value.

The travel of a slide is, in this order:

1. The mate's travel limits. A planar mate's limits bound both of its directions.
2. The travel stated in its Drive.
3. With neither, as far as the middle of what slides stays on the part it slides on, and where it was made. The result says no travel limit is set.

A slider on a rack goes where its pinion's turning limits (or Drive range) take it, within the slider's own limits. A pinion with neither turns as far as the travel stated for its sliders or, with none stated, as far as all of them stay on their parts. A pinion held Static holds its sliders.

A mate held Static does not slide, and is taken where it is held. A sliding joint of a layout with no limits and no Drive travel stays where it is drawn.

### Lifting for a person

Every arm is also worked out with a person lifting with it: one briefed as an industrial or a human or prosthetic arm, one drawn or mated by hand with no brief, and any design with a [measured arm](measuring.md). Only a design briefed as a hand or a car, with no measured arm, is not. The case is: **a load in the hand, and the person's own arm**. The load is 25 lb (11.3 kg) unless the Layout panel's *Load in the hand* sets another (`src/library/lifting.ts`). Each motor is judged on the larger of this and the design's own payload case, with the same safety factor, and the figure for a fifth less (20 lb at the default) is shown beside it. The load is kept in the file as the assembly's `liftLoadKg`, and left out while it is the default.

The load hangs where the payload does (the grasp point, stated reach or farthest point, as above), at distance `L` from the joint's axis. The person's arm is laid back from the hand along that lever, so each joint carries what is farther out than itself:

| Segment | Share of body mass | Centre of mass, from the end nearer the body | Length, share of stature | Lever at the joint |
| --- | --- | --- | --- | --- |
| Hand | 0.6% | 0.506 | 0.108 | `L` |
| Forearm | 1.6% | 0.430 | 0.146 | `L − grip − 0.570 × forearm` |
| Upper arm | 2.8% | 0.436 | 0.186 | `L − grip − forearm − 0.564 × upper arm` |

`grip` is the hand's centre of mass from the wrist (0.506 × hand length), where the load is taken to sit. A segment whose lever is not above zero is nearer the body than the joint and puts nothing on it. The figures are D. A. Winter, *Biomechanics and Motor Control of Human Movement*, 4th edition (Wiley, 2009), table 4.1 (after Dempster, 1955) for mass shares, centres of mass and the forearm's density (1.13 kg/L), and figure 4.1 (after Drillis and Contini, 1966) for segment lengths.

Without a measured arm the person is a 70 kg adult at 1.7 m, or at the person's own height in a design for a person, and the result says so. With one (at least two complete readings), the forearm is weighed from its measured sections, taking the first and last to carry on to the wrist and elbow, and the other segments keep their published share of the body that forearm implies. A measured arm records no elbow, so, unless it holds the forearm's own length (`forearmLengthMm`, which a simulated arm does) and the hand's (`hand.lengthMm`), which are then used as they are, segment lengths are shares of the person's standing height, which is the default adult's 1.7 m outside a design for a person and the person's own height inside one (the result says which), except that the forearm is as long as the farthest reading where that is longer.

There is no switch for it. A shared or exported file leaves the measured arm out unless it is included ([measuring](measuring.md)), and then the default adult is used there.

At a joint of an arm that the payload does not hang from (a grasp point that is not beyond it) the lifting case cannot be applied, and the Layout panel and the motor's check say so, so that a Pass there is not read as covering lifting.

Where it applies, the Layout panel and the motor's check write the sum out: the load and its lever, each segment's mass and lever, the design's own parts, any cable, the allowance to speed it up, the total, the total for a fifth less, and the safety factor against the motor.

### What the arm can lift

The check above takes a load and asks whether the motors hold it. The Layout panel's **What this arm can lift** asks the other way: for each motor, the most load in the hand it holds at the project's safety factor, with the person's arm, the machine's own weight and the stage of any [motor-wound cable](layout.md#winding-a-cable) counted (`src/layout/liftReadout.ts`). The arm lifts what its weakest motor does, and the card names that motor. The solve is the same judgement as the check, tried at different loads until a motor has nothing to spare, so it cannot disagree with the Pass or Fail beside each joint. It is given for two poses:

- **Arm straight out**, as drawn, with the hand at its distance from the shoulder.
- **Elbow bent**: the upper arm hanging and the forearm level in front, the pose the rating is for. The wearer's segments are laid along those two links, so a hanging upper arm adds no horizontal lever at the shoulder. The elbow is the second lifting joint along the chain; a joint that only turns about the upright is not it. With no elbow to bend, the card says so. A cable that pulls a joint the wrong way only because of the bend (the elbow cable lifting the upper arm more than it weighs) is not counted against that joint's motor, and the card says so instead.

Against the figures sits the rating the design is held to: **25 lb with the elbow bent, and 20 lb at full reach for short holds only**, with the margin or the shortfall. A note says that the wearer's back, not the motors, limits full reach: the revised NIOSH lifting equation allows 23 kg at 25 cm from the body, falling in proportion to the distance to 20 lb at 63 cm, and nothing beyond (Waters et al., *Ergonomics* 36(7), 1993). It is a limit for two-handed lifts and is shown as a warning, not an approval. The figures follow the drawing a moment after it stops changing. The load the motors are checked with does not change them.

For the study's 5 kg arm, with its two geared motors and cable stages, the card reads about 26 lb straight out, limited by the shoulder, and about 14.5 lb with the elbow bent, limited by the shoulder: short of the 25 lb rating. The study's 27 lb counted the elbow cable round the 100 mm elbow pulley (2:1). With the upper arm hanging and the forearm level the cable cannot wrap it, and runs straight from the shoulder pulley to its anchor, 117 mm from the elbow axis. At 25 lb it then holds the forearm with about 365 N, not 861 N, and takes only about 18 N·m off the shoulder instead of 43. The elbow motor alone would hold about 66 lb; the shoulder motor is the limit. A pulley's side is kept as drawn when the arm is posed, so the cable stays on the same face of the elbow.

### The gripper, and the motors, in the weight

Everything fastened beyond a joint is counted: the tool flange, the gripper body, its servo, the pinion and the jaws weigh on the shoulder and on the elbow at their own lever, so a gripper fastened to the forearm raises both figures by exactly its mass times g times its lever (a unit test holds that to the hand arithmetic). A **motor placed beyond a joint is counted too**: it is a part of the chain, so the elbow motor mounted on the upper arm is carried by the shoulder, and the result names it (`counting the weight of Elbow motor`). **The motor that drives the joint is never added to that joint**, wherever it is mated, and the result says that too. Give each joint its own motor to have each judged: every motor has its own row in the Checks panel, under its own name, worked out about its own joint.

![The Checks panel with a row for the shoulder motor and one for the elbow motor, the shoulder judged on lifting 25 lb, with its own payload held at the stated reach, longer than its distance to the grasp point](screenshots/motor-gripper-1440x900.png)

## What the motor gives

Its published torque rating (holding, continuous, stall: the rating's own label is quoted) times the gear ratio times the gearbox efficiency, against the required torque. Where the motor [winds a cable](layout.md#winding-a-cable) the rating also goes through the stage from drum to joint (its ratio times the share its pulleys pass on), and the joint's torque is worked out without that cable. Where the library rates a speed, the output speed (rated speed over ratio) must also reach the speed the move needs. Steppers publish none, so their speed is not checked, and the result says so.

Where a motor lists a peak torque as well (the [joint modules](standard-parts.md#parts-of-a-light-wearable-arm)), the check reads the continuous one, never the peak, and the result gives the peak through the same gearing as "for a short time only". Where the library records the supply a speed is rated at, the check judges it at the nominal voltage of the battery pack in the design (the lowest, with more than one): on a straight line between two rated figures, or a single figure scaled in proportion where the pack is below its supply, each an estimate, and never above the higher figure; with no pack, it judges the lower. The higher is only named. A joint module's speed given with no load, or as the most it reaches (the RS03's), is marked as not one it keeps under load, so it is not checked; the older motors' no-load and maximum speeds are still read as rated. A pack placed or removed puts a recorded check out of date. A joint module's gearbox is inside it: its ratings are at the output, and the gear ratio asked for is only the stage after it, such as a cable.

A part beyond the joint with no mass yet is named and left out. A total with parts left out is only a floor, so a motor that would hold is then Not checked, never Pass; a motor that fails with them left out fails.

## What it answers

The result in the panel, and the row in the Checks panel, say Pass, Fail, Not checked or Out of date, with the figures: each of the three parts, what tension cables take off or add, the [lifting case](#lifting-for-a-person) where it applies, where the slides stand at their worst, the safety factor, the motor's torque through the ratio and how much is to spare or short. A fail names the smallest reduction that would carry it. Under it, **Library motors that carry it** lists every library motor with the smallest ratio of 1, 3, 5, 10, 15, 20, 30, 50 or 100 that carries both torque and speed, with the torque and speed it then gives, those with a rated speed first. Each row also says what the motor weighs: a joint module with its gearbox and driver inside it, a bare motor driven direct as itself, and a bare motor geared down as its own mass "without the reduction", because the library has no mass for a reducer. The Layout panel's list says it too.

The Checks row bears on the payload, the cycle time and the safety factor, so those needs read Pass or Fail from it. It does not bear on reach, which only sets the lever.

**Out of date.** The check is recorded when you press the button. A fingerprint of the figures it rests on (the three torques, what tension cables take off or add, the lifting total, the speed, the motor, the joint, the ratio and efficiency) is kept with it. When the mass of a part, the payload, the reach, the grasp point, the cycle time, the joint's range or speed, the travel of a slide, the measured arm, the geometry, the gearing or the pull of a tension cable change these figures, they no longer match and the row reads Out of date until you check again. A change to the required safety factor only changes the verdict, so it does not.

## Not done here

- Full dynamics: friction, backlash, damping, the torque-speed curve of the motor (a stepper's torque falls as it speeds up), and gearbox inertia.
- The weight of a reduction fitted to a bare motor (a joint module's is in its mass), and the weight of the motor on the joint it drives.
- Sliding joints, and joints in a closed loop of mates.
- A reducer library. Gear ratios are the user's, from a fixed ladder when listing what passes.
- Choosing the motor's joint from where it sits; the user says it. Only a motor mounted on a [layout](layout.md#motors-and-parts) joint has its recorded drive follow the joint it is on or, with no joint recorded, shows that joint's figures as Not checked.
