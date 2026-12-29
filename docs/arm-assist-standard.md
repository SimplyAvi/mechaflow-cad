# Arm assist standard (AS-1)

The arm assist standard is the one way MechaFlow takes a cable-tension assistive arm, worn on the shoulder, upper arm, elbow and forearm, from a person's sizes to a lift rating, a motor check and its printed parts. It follows the same nine steps every time, and each step says what it decided and why. The same sizes and choices always give the same design, the same design code (`AS1-XXXX-XXXX`) and the same exported files. It is patterned on the [hand assist standard](hand-assist-standard.md), and everything it works out is read off code the app already has: the [simulated arms](sample-arms.md) and [forearm cuff](measuring.md), the [lift readout](motor-torque.md#what-the-arm-can-lift), the [motor check](motor-torque.md), the [cable-side warning](layout.md#tension-cables), the [mass budget](layout.md) and the [lightest wall](layout.md) of a link. No new physics is added.

Everything in it is simulated: a simulated body and arm stand in for the person, and nothing here is built, bought or tried on anyone. It is a design draft, not a medical device. A clinician must check fit, skin and joint movement before anyone wears it.

## Where it starts

1. **New design…**, then **Design for a person**, then pick **Shoulder**, **Upper arm**, **Elbow** and **Forearm** (and the hand, if wanted) on the [body outline](body-outline.md), **Continue**, and the side. The standard is offered when the shoulder, the elbow and the forearm, wrist or hand are all among the parts.
2. **Try a simulated arm** takes one of the 12 simulated arms of that side at its true sizes and opens the standard at once. Or **Measure their arm**, and pick the arm from **Simulated arm** in the first step.

**Arm standard** in the Body group of the Assembly tab, and **Open the arm assist standard** in the person panel, open it again. A design for the whole arm keeps the [layout](layout.md), the motors and their checks; a design for the forearm, wrist or hand alone does not (see [body outline](body-outline.md)).

## The person in the view

A design for the whole arm shows the person it is for in the 3D view: the [lifelike simulated body](lifelike-body.md#in-an-arm-assist-design) standing on the floor at their standing height, on the design's side, with the designed arm as long and as big round as the arm measured or simulated for it. Before the arm is drawn, that arm is held level forward from the shoulder, palm down, the way the standard draws it; once drawn, it lies along the layout from the shoulder point through the elbow toward the palm hook, and turns with a point dragged in the layout. Once the hand's length and breadth are measured, the simulated forearm and hand the hand assist is fitted to are drawn at the body's wrist; the measured sections are drawn over the skin either way. The person gives way during the hand assist's cup grab, and once test rings or the hand assist standard's cuff or pieces are made in the design. From the first sizes on, the person wears the arm assist ([worn on the body](#worn-on-the-body)).

## Worn on the body

From the moment a design for the whole arm has an arm to work from, the person in the view wears the arm assist: every part of it in 3D on the lifelike body, where it would sit on them. Before **Draw the arm** the parts are the ones the standard would draw from the person's sizes; once the arm is drawn they follow the layout's points, so dragging the elbow in the layout moves the worn hinge, cuffs and cables with the arm. The cables are routed again at each pose.

The view opens on the person's front, close enough to tell the parts apart. The parts that face you are named, and a part on the far side of the body is not named through it. A name goes over its part or, where another name is already there, under it; a name with room in neither place is left out. The names are placed in the order they matter: what holds the machine on the person and what stops it first, then what drives it, what is on the arm, and last the cables and the frame between them. So a small part beside larger ones, such as the elbow hinge, can go unnamed from one side, and zooming in gives more names room. **Turn the person** (the card under the view cube: **Front**, **Side**, **Back**) turns them, because half of what is worn is on the back. The front is seen from the free arm's side of straight ahead: from the worn arm's side that arm, held out ahead, would cross the chest strap. The view's own buttons (**Iso**, **Front**, fit and the rest) bring the whole person back. The line at the bottom of the window says what the view shows and what to do next.

With the **Layout** panel open the layout's lines, points and names are drawn over the worn person, where the points can be dragged, and the worn parts go unnamed until it closes. Closed, the layout's lines leave the view. The layout mounts each motor on the joint it turns, which is how the [lift](motor-torque.md#lifting-for-a-person) is worked out; worn, each motor is drawn where it would be, at the back, on the drum it winds. So that each motor is seen once, the two motor solids the design keeps at the joints, inside the person's arm, and their motion chips are left out of the view while it shows the arm assist worn. **Explode**, which would have no solid to move, is off until then and says so. They are back with the layout open, where they are the ones moved.

### What is drawn, and where each part's place comes from

| Part | From | Where |
| --- | --- | --- |
| Two shoulder straps, chest strap, waist belt | This drawing | On the trunk's skin: each strap 90 mm from the body's middle, over the shoulder from the back plate to the belt; the chest strap 130 mm below the shoulder joints; the belt 390 mm below them, on the top of the hip bones where a pack's hip belt sits |
| Back plate, 190 mm wide, with a 10 mm pad | This drawing | Flat on the back's skin, from 30 to 350 mm below the shoulder joints |
| Battery: an 8S1P pack of Molicel INR-21700-P45B cells (28.8 V, 130 Wh) | This drawing, from the parts library | On the back plate, low, nearest the belt that carries its weight |
| Controller: an Arduino Uno Rev3 board | This drawing, from the parts library | On the back plate, above the battery |
| Stop button: a 22 mm latching emergency stop (Maple Systems PBS113), and its cable | This drawing, from the parts library | On the front of the waist belt, 45 mm from the body's middle toward the free arm, where that hand reaches it ([decision 1](#design-decisions)); its cable runs along the belt round the free arm's side to the middle of the back and up to the controller |
| Shoulder drum, elbow drum, hinge pulley, guide pulley | The standard's layout | At the layout's own forward and upward places behind the shoulder, each as wide as the layout has it |
| Shoulder motor, elbow motor | The standard's layout | One for each motor the layout mounts, at the drum of the cable it winds |
| Back frame | This drawing | A mast between the two drums, an arm to each pulley and to the shoulder's pivot, and two struts from the top edge of the back plate that carries it, one from its corner and one from over the spine, above a chair's backrest |
| Shoulder pulley, elbow pulley, elbow hinge, cable anchor | The standard's layout | At the layout's shoulder, elbow and anchor points |
| Upper arm bar, forearm bar | The standard's layout | Along the layout's links, as thick as the standard's tubes |
| Upper arm cuff, forearm cuff | The standard's cuffs | At the standard's place along the arm, with its length, 2.4 mm wall and 3 mm liner gap, the hard shell on the outer side only ([decision 6](#design-decisions)) |
| Forearm ring bearing | The standard's layout, as an allowance at the cable anchor | Two printed races, 12 mm wide and 5 mm thick, in a groove 1 mm off the forearm cuff's shell at a quarter and three quarters of its length, on its outer side only, 30° either way of the middle of the outer side, which is the side away from the body whichever way the hand is turned. The forearm bar's two brackets take hold of them ([decision 2](#design-decisions)) |
| Hand assist | The [hand assist standard](hand-assist-standard.md) | On the back of the hand and fingers, its forearm piece on the back of the forearm; with the powered grip as the hand end, the space the grip is given at the end of the forearm bar instead |
| Palm hook | The standard's layout | Left where it is (below) |
| Elbow cable, shoulder cable | The standard's layout | From each drum over its pulleys to its anchor, along the layout's own route |
| Power cable | This drawing | From the battery to the controller, up the back plate to its top corner, along the strut from there and the mast to each motor |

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
- **The back unit's mass is not in the mass budget.** The battery, the controller, the stop button, the harness, the back plate and the back frame are not in the standard's [mass](#the-steps) figure, which counts the motors and gearboxes, the links, the cables, and the cuffs and their straps, the forearm ring bearing, elbow hardware and hand end as allowances.
- **The back frame stands behind the shoulder and above the shoulder blade.** The layout has the elbow's drum 80 mm behind the shoulder and 130 mm above it, and the shoulder's 60 mm behind it and 300 mm above it ([decisions 4 and 5](#design-decisions)). The picture draws them there.
- **The free arm** hangs 12° out from the side, so its hand is clear of the belt.

## The steps

The panel shows the nine steps as dots on a line, the step to do next marked, and each step's figures under **Decided** with the reasons under **Why**. Each step that has checks shows them, Pass or Fail, with where the limit comes from.

1. **Body and size.** The body outline, the arm from a simulated arm (or the forearm measured from photos, [measuring](measuring.md)), and the upper arm from standard body proportions. A simulated arm gives its own forearm length and hand length (`forearmLengthMm` and `hand` of the [measured reference](document-schema.md#measured-reference)), which size the forearm and hand links and the [lift](motor-torque.md#lifting-for-a-person)'s lever, so a long arm's rating is worked at its own reach. The upper arm, and a forearm or hand whose length is not in the measurement, are shares of standing height, so a taller person's links and lever are longer.
2. **Forearm and upper-arm cuffs.** The forearm cuff the [forearm cuff tool](measuring.md) makes for the measured forearm. The upper arm is not measured: its cuff is the same tool run on five stand-in readings of the forearm's widest section scaled by 1.1, an average adult's ratio, which a clinician replaces by measuring. Each cuff is weighed as a ceiling (shell and liner as solid bands, the opening taken out) and held as an allowance in the machine's mass.
3. **The hand end.** One choice: **the hand assist standard** (recommended: no motor, springs open the fingers and the wearer grips) or **the powered grip, worked by the wrist control** (the study's). Heavy loads hang from a palm hook on the forearm frame, so the wrist stays free. The hand assist standard's own checks join this standard's, each with its words; its figures (finger stiffness, grip, wrist raise, grasps) are the wearer's, typed here as they are in the hand standard. The hand end is weighed as the study's 135 g allowance either way, since the hand assist's pieces are the cuff's and hang on the forearm.
4. **Motors and cables.** Two motors at the back, from the standard parts library, wind the shoulder and elbow cables, laid out from the person's sizes the way `src/test/lightArm.ts` draws the 5 kg arm study: the arm level at shoulder height, three aluminium tube links, the back frame's drums and pulleys 60 to 90 mm behind the shoulder, the elbow's drum above it out of the arm's way ([decisions 4 and 5](#design-decisions)), the cable the study's. Each motor is the lightest the library has that holds its joint at its worst pose, and with the elbow bent, at the project's [safety factor](checks.md), using the motor check. **Draw the arm** puts it in the layout. Every point of it is yours to move by dragging in the layout (**Open the layout to move the motors**); the standard reads the layout back, so every check after this step is worked again from where it now stands, and a layout moved by hand is kept as it is. If the person's sizes change afterwards, a point is deleted from the drawing, or the standard now draws its machine differently than when the arm was drawn (each drawing keeps which of the standard's drawings made it), the step reads **needs an update** and says which, and **Draw the arm again to these sizes** replaces the drawing. Until then the checks run on the arm the standard would draw now, or, for a layout moved by hand, on that layout as it stands, and the parts are not exported. Choosing another hand end does not change the drawing.
5. **What the arm can lift.** The most the hand can lift with the elbow bent and with the arm stretched out, against the rating of the 5 kg arm study: **25 lb** with the elbow bent and **20 lb** at full reach.
6. **Motor check and cable sides.** Each joint's motor at the worst pose, and the cable-side warning: which side of each pulley a cable passes, drawn on the side that asks less.
7. **Mass and the lightest walls.** The whole machine against **5 kg**, with every link at the thinnest wall that holds its bending at the safety factor (never under 1 mm). The motors and gearboxes, the links as tubes, the cables by the metre, and the cuffs, the forearm ring bearing's races, elbow hardware and hand end as allowances are added up by the layout's mass budget.
8. **Out of the wearer's way.** The arm assist worn through fifteen everyday activities on the person in the view, from eating to lying in bed, with a chair, a table, a doorway and a bed round them: where a part presses into the skin, a cable crosses it, the cuffs meet or the device catches on what is round the person ([out of the wearer's way](#out-of-the-wearers-way)). Its checks are read beside the result, not yet part of it.
9. **Pass or fail, design code and parts.** Every check in one list. For each failure, **To pass** says what would make it pass: a motor and reduction that holds, a wall, the other side of a pulley, a mass to take off, or the hand end's own words. Then the design code, a clinician's tick and **Export the parts**. Under them, the checks of step 8, under their own heading.

### When a check fails

A design that fails is not to the standard until it passes. The summary's **What would make each failure pass** lists each failing check with its remedy. Nothing is exported until every check passes, the arm is drawn and a clinician has been told to check this design's code. A failing hand check is the hand assist standard's own (for example the small simulated arm's skin checks once its wearer's fingers are typed twice as stiff as a relaxed stroke hand's, which no lighter spring fixes); choosing the powered grip, drawing the arm again, removes the hand's checks.

A motor that needs a reduction comes from the library as a bare motor; a bare motor's gearbox is not weighed by the library, so its mass is a floor, and the standard prefers a joint module or a bare motor with no reduction where one holds the joint.

### Exporting

**Export the parts** writes `arm-assist-<code>.zip`: `design-sheet.md`, with every decision, its reason, every check, what would make a failure pass and the code, and one print file in `print/` for each printed part but the ring bearing's races (below): the forearm cuff, the upper arm cuff, and the hand assist's rings, linings, back-of-hand piece, forearm piece and coil carrier (with the hand assist standard's hand, the forearm piece stands in the forearm cuff's shell's place). Each STL carries the clinician's note in its header and is in millimetres standing the way it is to be printed. The motors, cables, pulleys and tubes are bought or cut to the layout and are in the checks, not the files. The forearm ring bearing's two races, and the groove in the cuff they run in, are drawn on the person and weighed in the mass budget, but are in no print file yet.

## Out of the wearer's way

Step 8 wears the arm assist through everyday activities on the person in the view, the [lifelike body](lifelike-body.md) wearing every part of it ([worn on the body](#worn-on-the-body)), and says where it would be in their way. Each check reads Pass or Fail with the part, the activity, the arm's angles there, the depth or the gap in millimetres, its limit, where the limit and the activity's angles come from (under **Where the limit comes from**), and for a failure what would make it pass (**To pass**).

**Play the activities** opens the activity bar over the view's left side. Pick an activity: the person wearing the arm assist goes through it once, with the chair, the table, the doorway or the bed it needs drawn round them, and stops at its end; **Play again** plays it again, and the slider shows any moment of it. Each activity is seen from where its motion is in sight: the doorway from in front, the bed from above, a hand reaching behind the person from behind them, the others from the worn side and a little in front; the bar that turns the person and the notes about them over the view's top left are put away until the activity bar closes. The part nearest the skin is drawn in orange, named in the view with how far it is from the skin, and named on the bar. The bar says what the activity is for, the worn arm's angles at that moment, which of the step's checks fail in it, and where its angles come from. With reduced motion set, nothing plays: an activity picked is shown at its furthest moment, and the slider moves it. Closed, the person stands as the design has them again. The bar changes nothing in the design and saves nothing, so it has no [role](access.md) limit.

### Why a step of its own, beside the result

The step's checks need the worn body: the lifelike body's skin, which the app loads in the browser, and the arm assist placed on it. The standard's other checks are worked out from the person's sizes alone, the same anywhere, and go into the design code and the design sheet. So these are a step of their own, worked out in the app while the standard's panel is open and the person is in the view wearing the arm assist, one activity at a time while the panel counts them, and read in step 8, on the activity bar and in step 9 under **Out of the wearer's way**. They are not yet part of the standard's pass or fail, the design code or the export: today's design fails several of them by how it is built ([below](#what-todays-design-fails)), and holding the export on them would stop every design until the design changes. Step 8's dot reads passes or fails from its own checks.

### The activities

Each activity is a motion of the whole body by its joint angles ([posed by joint angles](lifelike-body.md#posed-by-joint-angles)): from the arm at rest to the activity's published peak and back, or along it. The worn arm takes the activity's angles and the other arm hangs 12° out from the side, unless the activity needs it. Where a study gives the shoulder by the International Society of Biomechanics' "globe" (the plane the arm is raised in, 0° out to the side and 90° forward; how far it is raised; its turn about its own length), the angles are turned into this body's. The arm assist is checked at set moments of each motion, three at most.

| Activity | The person, and what is round them | The worn arm at its furthest | Angles from |
| --- | --- | --- | --- |
| Arm at rest | Standing | A little out from the side, elbow bent 12° | The lifelike body's relaxed arm |
| Walk | Walking, the arm swinging | Shoulder from 7.7° back to 16.7° forward, elbow to 27.4° | Kahn et al. 2019 |
| Hand to mouth | Sitting at a table, on a chair | Drinking from a cup: raised 71° in a plane 81° forward, turned 53° out, elbow 121°, forearm 22° palm up | Gates et al. 2016 |
| Comb the hair | Standing | Raised 125°, elbow 144°, the fingers to the back of the head | Oosterwijk et al. 2018; Morrey et al. 1981 |
| Wash under the arm | Standing, the other arm raised 107° | Raised 55° in a plane 100° forward and across, elbow 104°, forearm 28° palm up | Gates et al. 2016 |
| Reach forward | Sitting at a table, on a chair | Raised 80° forward, elbow 15°, forearm 50° palm down | Oosterwijk et al. 2018; Morrey et al. 1981 |
| Reach across | Sitting at a table, on a chair | As reaching forward, in a plane 135° from out to the side | Oosterwijk et al. 2018 |
| Reach up | Standing | Raised 142° forward, elbow 18° | Oosterwijk et al. 2018 |
| Behind the back | Standing | Hand to a back pocket: in a plane 65° back, raised 70°, turned 102° in, elbow 101°, forearm 32° palm up | Gates et al. 2016; Oosterwijk et al. 2018; Namdari et al. 2012 |
| Sit back | Sitting back on a chair, against its backrest, the forearms on its armrests | Upper arm hanging, elbow bent 90° | The standard's lift with the elbow bent |
| Doorway | Walking through a door 32 in (812.8 mm) clear | As walking | Kahn et al. 2019; 2010 ADA Standards |
| Lie in bed | Lying on the back on a mattress | Relaxed at the side | The lifelike body's relaxed arm |
| Put on a coat | Standing | Reaching back and out to 46° back, elbow 15° | Namdari et al. 2012 (no study found measures putting on a coat) |
| Bend fully | Standing | Elbow bent 150° | Soucie et al. 2011; Oosterwijk et al. 2018 |
| Assisted lift | Standing | Elbow bent 90° with the forearm level, then the arm stretched out level | The standard's two lift ratings |

What is round the person is placed against the body in the activity's first pose, against the skin and what lies flat on it (the webbing, the back plate, the cuffs and the hand assist), as a person sits back, rests their forearms or lies down; the doorway is placed where the person is in it, halfway through the walk, which is the moment it is shown still and checked at. The chair has a seat under the thighs and a backrest from the seat to 30% of standing height above it, an office chair's; its armrests are under the forearms; the table top is under the worn forearm, its near edge at the elbow, within the 28 to 34 in an accessible table may be; the doorway's jambs stand 32 in apart either side of the body's middle, in a 4.5 in wall across the way the person walks; the mattress is under the body lying on its back.

### How the arm assist moves with the person

Each part is strapped to one piece of the person and goes with it: the harness, the back plate and what rides on it, the stop button, the motors and their drums and the frame with the chest; the upper arm's cuff, bar, hinge and pulley with the upper arm; the forearm's bar, its cable anchor, the ring bearing's races and the powered grip hung on the bar's end with the forearm bent at the elbow, not turned about its length; the forearm's cuff and the hand assist with the forearm turned as the hand is. Each cable keeps the places where it wraps a drum or a pulley and runs straight between them, pulled tight. The device's own shoulder and elbow turn about one axis each, square to the plane the layout is drawn in, and the forearm cuff turns in the ring bearing about the cuff's own middle line; where the person's arm turns another way, the two halves of a device joint come apart, which is a check of its own.

### The checks

| Check | What is measured, at every checked moment | Limit | Where the limit comes from |
| --- | --- | --- | --- |
| Presses only where it is worn | How far each hard part reaches into the skin past its padding, except into the skin it is worn on: the harness, the stop button and the back plate on the trunk and the shoulders, the upper arm cuff on the upper arm, the forearm cuff and the hand assist on the forearm and the hand. The webbing and the stop button's cable lie on the skin and go with it, so they are not judged. | Its padding (0 mm for a hard part) | The worn drawing's own limits |
| Cables clear of the inside of the elbow, the armpit, the neck and the face (four checks) | How near the surface of each tight cable, 4 mm across, comes to that skin: the inside of the worn arm's elbow within 55 mm of its joint, the armpit within 70 mm of the top of its fold (both for a person 1750 mm tall), the neck, and the front of the head. Skin more than 40 mm from a cable is clear of it. | 0 mm: near, not touching | A tight cable on the skin presses across it |
| Cuffs clear of each other at full bend | With the elbow bent 150°, the arm hanging, how far the forearm cuff reaches into the upper arm cuff, and the bend at which they first meet, every 5° from 90° | 0 mm | Soucie et al. 2011: 150.0° for women and 144.6° for men aged 20 to 44 |
| The device's joints follow the arm's | How far the two halves of the device's shoulder joint (the frame's pivot and the upper arm bar's top), of its elbow joint (the hinge and the forearm bar's end) and of the forearm ring bearing (its races' axis and the forearm cuff's middle line) come apart | The cuffs' liner (3 mm by default), the only give between the device and the arm | The device strapped to the arm |
| Clear of the chair, of the armrests, of the table, of the door frame, of the bed (five checks) | How far a part, other than what lies flat on the skin, reaches into the seat or the backrest, an armrest, the table top, a door jamb or its head, or the mattress, in the activities that have them | 0 mm | 2010 ADA Standards for the table's height and the door's width |
| Narrower than an accessible doorway | The person with the device, across at the widest, walking through | 812.8 mm, 32 in | 2010 ADA Standards, 404.2.3 (the printed 815 mm is wider; the narrower is held) |
| Fits under a coat sleeve | Putting on a coat: round the upper arm and round the forearm, the length of a taut line round the arm and what is on it, less the length round the arm alone, at each cuff | 58.6 mm | Kim, Nam and Han 2019: the largest preferred ease round a jacket's upper arm, 5.86 cm, held at the forearm too, for which no figure was found |

A check that fails names its worst case and lists the other activities it fails in. **The palm hook** is left where it is and judged by none of these checks; the step says so under its button.

### What today's design fails

On simulated arms 01, 12 and 24 (left) and 03, 06 and 22 (right, the smallest, the median and the largest), each drawn by the standard at the starting figures with the hand assist standard's hand, today's design, after the [decisions below](#design-decisions), fails 3 of the 14 checks and passes the other eleven: the cuffs, clear of each other at the elbow's full 150° bend, the four cable checks (the nearest a cable comes is 34 mm, to the armpit reaching behind the back; none comes within 40 mm of the inside of the elbow, the neck or the face), the chair (4.4 to 4.8 mm clear, the battery on the back plate), the armrests (85 to 89 mm clear), the table (8.4 to 28 mm clear), the door frame (52 to 76 mm clear, the elbow hinge walking through), the doorway's width (93 to 156 mm narrower than 812.8 mm) and the bed (7.1 to 9.2 mm clear, the power cable on the back plate). It fails:

| Check | Worst, by arm (01, 12, 24, 03, 06, 22) | Why |
| --- | --- | --- |
| Presses only where it is worn | The hand assist 19, 30, 6.5, 10, 7.0 and 7.5 mm into the chest, the trunk or the hips, washing under the other arm, bending fully or reaching behind the back; the shoulder pulley 1.1 to 4.2 mm into the upper arm combing the hair | The hand assist's thumb ring and strap float 16 to 52 mm off the thumb they are fitted to, so they land in the trunk where the forearm crosses the chest; the shoulder pulley stands on the bar's end against the upper arm |
| The device's joints follow the arm's | The shoulder's halves 110, 135, 145, 114, 122 and 144 mm apart washing under the other arm, and some way apart in every activity, the arm at rest too | The device's shoulder turns about one axis, and the upper arm cuff turns with the upper arm about its length, so the upper arm bar's top goes round with it and out of the frame's pivot. The elbow and the ring bearing now follow the arm ([decision 2](#design-decisions)) |
| Fits under a coat sleeve | 221, 211, 206, 221, 212 and 210 mm added round the upper arm, 148 to 162 mm past the sleeve's 58.6 mm | The shoulder cable, the bars and the hinge run beside the arm on its outer side |

### Design decisions

Each decision below changed the design one way, and the checks above decided it: what failed, and by how much, before the change, and what reads after it. They are numbered in the order they were made.

1. **The stop button is on the front of the waist belt, 45 mm from the body's middle toward the free arm.** On the worn arm's shoulder strap, 80 mm below the shoulders, the worn arm pressed it 25 to 45 mm into the upper arm reaching across the body and washing under the other arm. On the belt the free hand still reaches it, and the worn arm crossing the chest passes above it. At 90 mm from the middle the thigh, sitting down, came 1.3 mm up into its block; at 45 mm nothing presses it in any activity on any of the six simulated arms.

2. **The forearm bar holds the forearm cuff through a ring bearing, so the cuff turns with the forearm and the bar does not.** The bar was fixed to the cuff, and the cuff turns about the forearm's length with the hand, palm down as the design is drawn and thumb up or palm up in most activities. The bar's end at the elbow went round with it, 128 to 171 mm from the hinge it hangs from. With two races on the cuff's outer side, at a quarter and three quarters of its length, the hinge's halves stay within 1.0 mm and the races within 0.1 mm of the cuff's middle line in every activity on the six arms, inside the 3 mm liner. The races are only on the outer side, 30° either way of its middle, so they turn with the cuff and stay on its band: drawn right round it, they reached 5.8 mm into the hips with the arm hanging and 7.4 mm into the chest washing under the other arm. Their 12 to 15 g in the cuff's PETG is held in the mass budget at the cable anchor.

3. **The back frame takes hold of the back plate along its top edge, above a chair's backrest.** Its two struts left the plate's edge on the worn side at 85% and 20% of its height, and sitting back, eating or reaching at a table they came 10 to 19 mm into the backrest, which reaches the shoulder blades (30% of standing height above the seat). Now both leave the plate's top edge, one from its corner and one from over the spine, and meet the mast at that height; the power cable runs up the plate's face to the corner first. The struts then stayed 24 mm clear of the backrest, and what lies on the plate's face, the battery, the controller and the power cable, 3.9 to 5.5 mm, on any of the six arms; since decision 4 the nearest is the battery, 4.4 to 4.8 mm clear. Reaching behind the back, the upper arm now meets the struts where it met the lower one before: the back frame presses into it 12 to 42 mm, against 19 to 44 mm before. Where the back unit stands is a decision of its own.

4. **The elbow's drum and motor stand 100 mm above the shoulder, beside the shoulder's, not 250 mm below it.** The study put the elbow's drum low on the back, where the elbow and the forearm go reaching behind the back to a pocket: there the elbow motor pressed 18 to 43 mm, its drum 8 to 17 mm, the back frame 12 to 42 mm, the power cable 12 to 42 mm and the elbow cable 3 to 9 mm into the forearm or the upper arm. Above the shoulder blade the arm meets nothing the back carries in any activity on the six arms. The cable now comes down from the drum and under the hinge pulley on its way to the shoulder's pulley: its run on the frame is shorter, so the machine is 1.4 g lighter, and its pull on each joint is the same, so the lift ratings and the motors chosen are unchanged. The frame's mast is the 200 mm between the two drums, and the struts climb to its foot from the plate's top edge.

5. **The back unit stands 60 to 90 mm behind the shoulder, not 120 to 200 mm.** Lying on the back in bed, the mattress is 121 mm behind the shoulder's middle on all six arms. With the drums 200 mm behind it, the shoulder motor reached 131 mm into the mattress on arms 01 and 03, where the standard chooses a joint module 106 mm across for the shoulder, and the elbow drum 108 mm on the other four. Now the elbow's drum stands 80 mm behind the shoulder and 130 mm above it, the hinge pulley 90 mm behind and 30 mm above, the shoulder's drum 60 mm behind and 300 mm above, and the guide pulley 90 mm behind and 250 mm above. Nothing reaches the mattress on any of the six arms: the nearest part is the power cable, 7.1 to 9.2 mm clear. The shoulder's drum stands 20 mm further forward than the elbow's because on the small arms its motor is the larger: with both drums 80 mm behind, the joint module still reached 11 mm into the mattress on arms 01 and 03. The guide pulley stays 250 mm above the shoulder: lower, at 190 mm with the drums 65 mm behind, it changed the line the shoulder cable pulls along, and on the small arms the motor the standard chose and the lift ratings with it. The cables now go further round the hinge pulley (141°, from 75°) and the guide pulley (112°, from 12°), well short of the 270° past which the app takes a cable to lift off a pulley. On all six arms the lift ratings and the motors chosen read the same, and the machine is 0.3 g lighter, its cables shorter. The mast between the two drums is now 171 mm, and the back frame presses into nothing in any activity. The shoulder cable now comes down from a guide pulley further forward, so under a coat sleeve it adds 13 to 15 mm less round the upper arm; the sleeve check still fails, by 148 to 162 mm, and the nearest a cable comes to the armpit, reaching behind the back, is 34 mm, from 32.

6. **The cuffs' hard shells cover only the side of the arm away from the body, and soft straps hold them on round the rest.** The shells ran round to the inside of the elbow and the inner side of the upper arm, where the arm folds and rests against the body: at 150° the forearm cuff reached 38, 86, 64, 43, 45 and 75 mm into the upper arm cuff, and the cuffs pressed up to 17 mm into the arm, the chest and each other. The upper arm's shell now covers 80° of the turn, centred on the outer side. The forearm's covers 110°, turned 45° from the back toward the outer side, so its back edge reaches the hand assist's spring housing and the rest is on the outer side where the ring bearing's races are; the cuff tool's `shellSpanDeg` and `shellTurnDeg` build it. Two soft straps of 1.5 mm webbing go round the rest of each arm from one edge of the shell to the other, on the skin, and stop where the arm runs into the chest. The cuffs now clear each other at the full 150° bend on all six arms, and neither presses into the arm, the chest or the other cuff. The upper cuff's five stand-in readings now lie at 30% to 85% of the upper arm, which keeps its end off the forearm at the elbow. The races are on the outer side, 30° either way of the middle of the outer side. The straps are in the mass budget and drawn on the person, but are in no print file yet.

### Sources

- Gates DH, Walters LS, Cowley J, Wilken JM, Resnik L. Range of motion requirements for upper-limb activities of daily living. *American Journal of Occupational Therapy* 70(1), 2016. <https://doi.org/10.5014/ajot.2016.015487>
- Oosterwijk AM, Nieuwenhuis MK, van der Schans CP, Mouton LJ. Shoulder and elbow range of motion for the performance of activities of daily living: a systematic review. *Physiotherapy Theory and Practice* 34(7), 2018. <https://doi.org/10.1080/09593985.2017.1422206>
- Morrey BF, Askew LJ, Chao EY. A biomechanical study of normal functional elbow motion. *Journal of Bone and Joint Surgery (American)* 63(6), 1981. <https://pubmed.ncbi.nlm.nih.gov/7240327/>
- Kahn MB, Clark RA, Williams G, Bower KJ, Banky M, Olver J, Mentiplay BF. The nature and extent of upper limb associated reactions during walking in people with acquired brain injury. *Journal of NeuroEngineering and Rehabilitation* 16, 160, 2019. <https://doi.org/10.1186/s12984-019-0637-2>
- Soucie JM, Wang C, Forsyth A, et al. Range of motion measurements: reference values and a database for comparison studies. *Haemophilia* 17(3), 2011. <https://doi.org/10.1111/j.1365-2516.2010.02399.x>
- Namdari S, Yagnik G, Ebaugh DD, et al. Defining functional shoulder range of motion for activities of daily living. *Journal of Shoulder and Elbow Surgery* 21(9), 2012. <https://doi.org/10.1016/j.jse.2011.07.032>
- Kim IH, Nam YJ, Han H. A quantification of the preferred ease allowance for the men's formal jacket patterns. *Fashion and Textiles* 6, 5, 2019. <https://doi.org/10.1186/s40691-018-0165-x>
- US Department of Justice. 2010 ADA Standards for Accessible Design: 404.2.3 (door clear width) and 902.3 (table height). <https://www.ada.gov/law-and-regs/design-standards/2010-stds/>

The figures are typed from these publications, each with its source in the code; no data file is added.

## Same inputs, same design

The design is worked out only from the measured arm (with its forearm and hand lengths where it holds them), the person's side and standing height, the hand end and its figures, and the safety factor. Nothing is random and nothing reads the clock; no layout or part id goes into the code. The code digests every step's decisions, every check's verdict and how every part is drawn. The checks of step 8 are not in it: they are worked out on the lifelike body in the app. The arm drawn into a design is the arm the standard would draw, so drawing it does not change the code; moving it by hand does.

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
- `src/body/activities.test.ts`: each activity's published angles, read from the globe where a study gives them, each cited; every motion starts and ends at rest; and the person sitting, lying and walking through the doorway.
- `src/measure/arm/everyday.test.ts`: each check of step 8 failing by the depth a part is placed at where it presses, crosses or hits, and passing when it is clear; the palm hook not judged; and for simulated arms 01, 12 and 24 (left) and 03, 06 and 22 (right) every check read with its figures, its source and, failing, its fix, and the ten checks the design decisions made pass passing on each.
- `src/measure/arm/wearer.test.ts`: the person standing in the view, sized, posed along the layout and joined to the simulated hand ([lifelike body](lifelike-body.md#in-an-arm-assist-design)).
- `src/measure/arm/worn.test.ts`: the arm assist worn on the body for simulated arms 01, 12 and 24 (left) and 06 (right): every part drawn, each attachment (the cuffs' inner faces on the skin within their liner, the back plate on the back, the straps over the shoulders, nothing inside the skin past its padding), the cables from drum to anchor at three poses, the worn picture against the layout, and which parts are named from the person's front, side and back.
- `e2e/journeys/arm-standard.ts`: the gate journeys, three simulated left arms each taken through the whole standard twice to the same design code and the same exported files, the person standing in the view for each wearing every part of the arm assist, and a right arm (sample arm 06) drawn along the standing person, whose elbow and worn parts follow the layout's when it is dragged, and who is turned to their back, side and front. That right arm's worn step also holds each motor drawn once, and a picked motor's card clear of the bar that turns the person. `arm-everyday` reads step 8 for simulated arms 01, 12, 24 and 06, and plays each activity on the person wearing the arm assist with what is round them and the part nearest the skin marked. `arm-everyday-right` reads it for the small and the large right arms, 03 and 22. Both hold the ten checks the design passes on every arm at Pass.

## Code

`src/measure/arm/`: `standard.ts` (the steps and checks), `machine.ts` and `machineChoice.ts` (the arm drawn from a person's sizes and its motors chosen), `cuffs.ts`, `progress.ts` (where a design stands and the actions on the document), `wearer.ts` (the person standing in the view), `worn.ts` (the arm assist as they wear it), `everyday.ts` and `useEveryday.ts` (step 8's checks, worked out in the app), `ActivityBar.tsx` (the activity bar), `standardExport.ts` and `ArmStandardPanel.tsx`. The activities and what is round the person are the body's own: `src/body/activities.ts`, `surroundings.ts`, `skinRegions.ts` and `SurroundingsLayer.ts`.
