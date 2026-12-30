# Measuring an arm

A forearm typed in from a tape measure or [read from three photos](#measuring-from-photos), kept as a reference to design around, with printed rings to check it against the person and a padded cuff proposed from it.

**Design draft only, not a medical device.** A clinician must check fit, skin and joint movement before anyone wears something made from these numbers. Stop if it hurts, or if the skin is still red 20 minutes after taking it off. Ask a clinician first if there are numb areas, sores or swelling.

## Starting

**Measure something**, beside the other [starts](workspace.md#starting-a-design) under Standard robotics, opens an empty assembly with five blank readings. **Design for a person** leads here too for the forearm, wrist and hand and fingers: the [body outline](body-outline.md) picks the parts and their side, and the arm measured is that side's. **Measure arm** on the Assembly, Features or Sketch tab opens the measurements of any design, or an empty table if it has none. The design is not changed until something is typed.

**Try with a sample arm**, under the starts, walks through measuring and the cuff on a [simulated arm](sample-arms.md), with its photos drawn by computer and a simulated phone that follows the live guidance.

## The readings

Each row is one cross-section: how far it is from the wrist crease, the way round it by tape, the width across, and how the width was taken. Five rows from just above the wrist to below the elbow are enough for most forearms. Values are typed in the workspace's units and every keystroke is in the document at once; Undo takes back one field.

The arm has the palm down. Also recorded are which arm, the posture, the date, notes and **marked points** (bony points, sore spots, scars), each a distance from the wrist and one of eight places round the arm. Thumb and little-finger sides need the arm to be chosen.

## Measuring from photos

**Measure from photos…**, under the table, fills the same table from three photos. Everything runs on this computer. A [stand](photo-stand.md) you can build holds the phone in the three places; it is not needed.

1. **Print the marker sheet** at 100% and type what its 100 mm bar measures with a ruler. A sheet that printed a little off size is allowed for; one more than 20% off is refused. It needs [white well out to both sides](#white-round-the-arm): print it on A3 or Tabloid, or print it on A4 or US Letter and lay a sheet of white paper along each long side, edge to edge, without covering the squares.
2. **Set up the arm**: bare, palm down, resting along the middle of the sheet, with a pen dot or small sticker on the back of the wrist at the crease and a second one a hand's length or more toward the elbow.
3. **Take three photos** with one phone at one zoom: from above, and from each side, straight across the forearm, about **30° up from the table**, with the arm and the squares from the wrist end to the elbow end in view. A small drawing on the first step shows the three places. The arm must not move between them. Either let the app take them [with the computer's camera](#taking-the-photos-with-the-camera), or choose photo files already taken. The app reads the printed squares, works out where the phone was and says what is wrong with a photo it cannot use and which way to move the phone ([accepted angles](#accepted-angles)).
4. **Mark the photos**: click the two dots in each. The app then guesses the arm's two edges at every line in every photo; drag each mark onto the edge, or select it and use the arrow keys (Shift for ten steps). An edge the app could not find, or whose colours it cannot tell apart ([darker skin](#darker-skin)), starts as a square mark with a "?", and counts for nothing until you move it. A magnifier follows the mark in hand, and the fitted ovals are drawn on the photo.
5. **Compare and fill**: the photos' sizes are shown beside the table's before anything is filled.

The lines are the rows' distances; a row without one gets the suggested distance. Each size in the table is marked **tape** (typed) or **photo**. A typed size is never replaced by a photo: where the two are more than 8 mm apart, the row says to take that reading again. Clear a typed size first to have the photos fill it.

**Movement check.** The three lines of sight to each dot meet at one point only if the arm stayed still. If they miss by more than 2.5 mm, nothing is filled.

**What a line needs to be filled.** Both its edges, found by the app or placed by you, in all three photos, and all six agreeing with one oval to 4 mm. Two photos are not enough: an oval can bend to fit wrong marks in two without showing it. A line that is out of a photo is not filled; the app says which photo to take again.

### Accepted angles

| Photo | Looking down | Along the arm |
| --- | --- | --- |
| From above | 60° or more | any |
| Each side, from opposite sides | 18° to 50° (30° is asked for) | no more than 25° from straight across |

[With the camera](#taking-the-photos-with-the-camera) the limits for taking a photo are a few degrees inside these.

The app asks for 30° because a side photo from there says more about how deep the arm is than one from 45°: one mark a little off changes the way round by about 40% less (table below). In simulations with marks about 1 mm off, side angles of 20° to 35° measured best and 50° clearly worse, but narrowing the range would refuse more hand-held photos; aiming at 30°, about 1 set in 11 was refused for its angle already. Toward 18° expect to mark more edges yourself, especially with a dark table showing.

The sides are checked against the sheet when the photos are added, and against the arm's own direction once both dots are marked. Steeper, or further along the arm, the photos say too little about how deep the arm is.

**What the checks cannot see.** One edge marked a few millimetres off changes the way round by about a centimetre, and the lines of sight still agree to 4 mm. Worst case of one wrong mark that was filled without a warning, on the rendered forearm's five lines:

| One mark off by | Sides at 30°, straight across | Sides at 45°, straight across | Every photo near its limit |
| --- | --- | --- | --- |
| 3 mm | 3 mm around | 5 mm around | 11 mm around |
| 5 mm | 6 mm around | 9 mm around | 17 mm around |
| 8 mm | 9 mm around | 15 mm around | 28 mm around |

This holds for the app's own guesses too: something the colour of the sheet's paper against the arm, such as a white sleeve, can be taken for its edge. So check every mark with the magnifier, and check a few lines by tape.

**Photos are used, then discarded.** Only pixels are read from each file: its name, date, camera and location are never read. Nothing of a photo is saved, and closing the panel lets them go; the table keeps the distance, the width, the way round and which of them the photos gave.

### Taking the photos with the camera

**Start the camera**, on the second step, uses a camera of this computer: a webcam, or an iPhone the Mac offers as one, picked under **Camera**. The browser asks before the camera is used. Turn off Center Stage and other video effects, which reframe the picture, and keep one zoom for all three.

The picture shows the sheet's outline and the squares it has read. One instruction at a time says what to do, such as **Lower the phone** or **Move toward the wrist**. The second side photo is asked for from across the table. When the angle is right, the forearm's part of the sheet is in the picture and nothing has moved for half a second, the photo takes itself and the next one is asked for. After the third the camera is let go and the photos are where chosen files would be, to be checked the same way; **Retake with the camera** takes again only those the checks refuse. When none is refused by itself, or the three come from different cameras or from both files and the camera, **Retake all three with the camera** takes the whole set again. Use it too when the arm moved or a photo is blurred or badly lit. **Upload photos instead** stops the camera at any time.

The three photos should come from one camera. The app warns when they come from different cameras, or from both files and the camera, because the sizes can then come out wrong. It keeps them all and lets you go on.

The angle is read from one frame and can be a few degrees out, so a photo takes itself only from inside the [accepted angles](#accepted-angles): 68° or more down from above, and 23° to 44° down and within 18° of straight across for a side. Frames are read in memory and dropped; the only ones kept are the three photos, as long as the panel is open.

Tried only with a **simulated camera** showing rendered pictures. No real camera, phone or hand has been tried, including an iPhone as a Mac's camera in the browser or the desktop app. A camera's picture has fewer pixels than a phone's photo, so expect more marks to need placing by hand than with [photo files](#accuracy) (in the investigation's renders, pictures 1280 pixels wide left many more lines unfilled than 1920).

### Accuracy

Tested only on **rendered** photos of objects of known size, with oval cross-sections, which the method assumes. No real photo has been tested.

The edges are as the app guessed them, none corrected. Each forearm was read at 16 distances from 0 to 195 mm and the can at 11 from 5 to 143 mm, some of them beside a pen dot. Side photos are at about 45° down unless the row says otherwise, and the sheet is on A4 on a blue-grey table.

| Object | Width, worst filled | Around, worst filled | Lines not filled |
| --- | --- | --- | --- |
| 66 mm can, 3 MP, bar typed as 100 mm or 97 mm | 0.4 mm | 1.1 mm | none |
| Forearm, 3 MP and 12 MP | 0.6 mm | 1.2 mm | none |
| Forearm, arm moved about 3 mm before one side photo | 0.4 mm | 2.7 mm | none |
| Forearm, side photos at 30° down | 0.6 mm | 0.8 mm | none |
| Forearm, side photos at 25° down | 0.6 mm | 1.3 mm | none |
| Forearm, side photos at 50° down | 0.6 mm | 1.9 mm | none |
| Forearm, side photos at 50° down and 25° from straight across the sheet | 0.7 mm | 5.7 mm | none |
| Forearm, dark skin | 0.4 mm | 0.7 mm | 8 of 16 |

In the steep, slanted photos the sizes over 4 mm out were not flagged: the marks were on the edges, and it is the angle that says too little.

#### White round the arm

The app finds an edge by colour: skin on one side, the sheet's paper or ink on the other. Where skin is nearly as close in colour to what is beside it as paper is, the edge counts as not found, and the line is not filled until you drag the marks onto the edge. A side photo sees the arm's far edge against whatever lies well beyond it, so the lower the phone, the more white it takes.

With side photos 28° and 32° down, on rendered forearms read at 9 distances, light skin on a wood-coloured table and dark skin (RGB 92, 62, 48) on a dark wood one:

| Sheet | Lines filled, light skin | Lines filled, dark skin |
| --- | --- | --- |
| A4 or US Letter with nothing round it | none | none |
| A3 or Tabloid (white 210 mm each side of the middle, or a little more) | 8 or 9 of 9 | 6 or 7 of 9 |

The lines filled were within 1 mm across and around. The dark arm's missing lines were mostly on its thickest part in the 28° photo, where the far edge is seen at the very edge of the sheet, and one where it is seen against a printed square. A3 and Tabloid are wide enough for a photo at 30°; a few degrees lower the table shows behind the thickest part, and more white paper, or a slightly higher photo, covers it.

#### Darker skin

Dark skin is close in colour to a dark table and to the ink of the printed squares, so it has more lines marked "not found" than light skin does. A plain white table, or [white well out to both sides](#white-round-the-arm), leaves fewer. Drag those marks onto the edge with the magnifier.

Real photos will be worse: shadows, sleeves, hair and a table the colour of skin upset the edge guess, and an arm is not a perfect oval. Before relying on it, try it on a can or bottle and compare with a tape, then check a few lines of the arm by tape. The [test rings](#test-rings) are the final check.

## What is drawn

Each complete reading fixes an oval of four tangent arcs with exactly that width and that way round, which stays within half a millimetre of an ellipse for forearm proportions. The ovals are blended smoothly along the arm, without overshooting between readings.

Nothing is drawn before the first reading or past the last, and a point out there is listed but not drawn: guessing past a reading was 18 to 61 mm out in tests. A row whose numbers cannot belong to one section (the tape shorter than twice the width, say) is marked and not drawn.

The arm is shown see-through. It is a reference, not a part: it has no weight, is never printed or listed to buy, and cannot be picked or mated. **Show the arm in the view** hides it in the open design only. In a design for a person's whole arm the measured sections are instead drawn at the wrist of the [standing person](lifelike-body.md#in-an-arm-assist-design), over their skin with no see-through skin of their own, and the same box hides the person with them.

## Test rings

**Make test rings** puts one ring at each complete reading: the inside is the reading's oval with no padding, the wall 2.4 mm, 10 mm long, open on top over 70% of the width so it can be slipped on. Each is an ordinary part (a sketch and an extrusion, PETG, FDM, standing on its end), so it can be opened, edited and exported as [3MF or STL](3d-printing.md). From a part document the rings go into a new assembly that holds a copy of the measurements.

Print them, slip them on, and correct the table where one is tight or loose. **Update test rings** remakes the rings whose readings changed, adds rings for new readings and removes those of removed ones. A ring edited by hand is replaced or removed only if you say so: a change to its name, shape, material, print setup or drawing counts, and so does one made in the ring's own document that the assembly has not been updated to.

## Forearm cuff

**Propose forearm cuff**, under the rings, first asks whether the arm or hand has **numb areas, swelling, sores or stiff joints**. Any yes sends you to a clinician, and nothing is proposed until you tick that a clinician has reviewed it and said to go ahead. The answers are asked every time, including for **Draw it again**, and are not saved or exported.

The cuff then joins the [proposal queue](frontend.md#proposals), drawn in dashed blue round the arm before anything is built. It needs two complete readings. From a part document it goes into a new assembly that holds a copy of the measurements. It arrives as two parts, each accepted or turned down on its own:

- **The shell**, a stiff trough printed in PETG, or in PLA or carbon-fiber reinforced nylon where chosen: a loft through rounded bands at both ends, at readings between and no more than about 50 mm apart on most arms, open along the top, with vent holes in its sides and floor and a slot for each strap end.
- **The liner**, soft TPU that fills the gap between the arm and the shell, printed standing on its end so it can be washed. **Foam** instead is a part to cut by hand, with nothing to print. A cuff is always padded: there is no choice of none.

Both **flare** out by 2 mm over the last 24 mm at each end, and their end edges are rounded, by up to 3 mm, as the edges of the opening are.

Accepted, they are ordinary parts (sketches, planes, a loft, cuts, patterns and fillets) to open, edit and export like any other. Because of the rounded ends a full cuff takes some seconds to build.

The inside is the arm's oval pushed out by the gap, each section drawn as four arcs that join at the diagonals, just wide enough to go round the arm as measured there. It is checked against the measured surface all along its length, between readings as well as at them, and is widened where it would come inside. On an arm that tapers evenly it stands off by the gap and no more than about 1 mm over it, besides the flare. Where readings jump up and down it can be up to 6 mm over, and the proposal's reasons say how much. Where it would be further off than that, no cuff is drawn and the app says the readings change too sharply. It never reaches past the first or last reading.

A cuff has at most eight sections. A reading less than 29 mm from an end of the cuff, or one more than the sections can take, gets none of its own. Nor may one close to others: sections crowded together make the blend swing away from the arm further on, so the most crowded readings give theirs up until it keeps close. The cuff is widened where needed, so it is never drawn inside the arm as measured there, but it may stand further off. The proposal's reasons, and the cuff's numbers once it is accepted, say which readings these are.

| Number | Starts as | Means |
| --- | --- | --- |
| Gap for the liner | 3 mm | From the skin to the inside of the shell, 1 to 15 mm |
| Shell wall | 2.4 mm | 1.2 to 8 mm. See [shell strength](#shell-strength) |
| Shell material | Generic PETG | PETG, PLA or carbon-fiber reinforced nylon. The liner's material is set by its type |
| Starts from wrist, Ends from wrist | the first and last reading | At least 60 mm apart, inside the readings |
| Opening (% of width) | 70 | How much of the arm's width is left open, measured at the nearest edge of the liner or the shell |
| Open | Along the back | Which side of the arm the opening runs along: the back (the top, palm down) or the palm side. A [hand assist](hand-assist.md) needs it along the palm side, so its springs go on the shell's back |
| Liner | Soft TPU | Soft TPU or foam |
| Vent size, Vent spacing | 12 mm, 32 mm | 0 for no vents |
| Straps, Strap width | 2, 25 mm | One to start with where two do not fit, or would cost a relief opening that one keeps. A new cuff always has at least one |

Numbers can be changed in the proposal while it waits, or under **Forearm cuff** in **Measure arm** afterwards. A number that cannot work is refused in words and nothing changes. **Update cuff** remakes the accepted parts in place after the table or a number changes, and adds back a part that was turned down or removed. A part edited by hand, in the assembly or in its own document, is replaced only if you say so.

### Shell strength

Under the numbers, **Shell strength** says whether the shell wall holds, and **Lightest wall** finds the thinnest wall that does, to a tenth of a millimetre and no thinner than 1.2 mm, a cuff's own least. **Use** puts it in the Shell wall number, to apply with **Update cuff**. Beside it, for a cuff that has been built and while the numbers are still the ones it was built with, it says what that saves, taking the shell's weight as in proportion to its wall; otherwise it gives the saving as a share of the shell. A shell of carbon-fiber reinforced nylon at 1.6 mm weighs about 60 g, against about 200 g for the default shell and liner.

What the cuff holds is chosen: **the wearer's arm, with the load on a hook**, where the machine lifts the arm and the load hangs from the machine, or **the arm and the 25 lb load, held by the hand**, where the hand takes the load as well, which is the more demanding. Either is the moment at the elbow of the [lifting case](motor-torque.md#lifting-for-a-person) with the wearer's measured forearm: the arm's own segments, and the load at the middle of the hand. The cuff is taken as holding it with a pair of forces at its two ends, a half length apart, and the shell as a thin ring closed by its straps and loaded across its diameter (peak bending 0.318 x force x radius, per Roark), the length less the vents. The stress in the wall is held to the material's yield strength, or its tensile strength where the table has no yield figure, at the project's safety factor.

This is a screening estimate to choose a wall by. The straps and their slots, the opening, fatigue and being dropped are not worked out, and the table's figure is for the plain material, which is above what printed layers give, so test a thin cuff before anyone wears it.

### Relief over marked points

A **bony point** marked in the table and under the cuff gets a round opening 22 mm across through the liner and the shell, cut square to the skin over that place only, with its edges rounded by up to 1 mm. It is closed all the way round and well inside the cuff: no relief is ever cut through an end or the edge of the opening. Round the arm it opens a little more where the arm curves, never over 27.5 mm. Each is a sketch and a cut on a plane of its own, which two guide lines place. A strap slot moves along to stay clear of it, and a vent that would run into it is left out. Now and then an edge of one has no wall the kernel could be told to round it from. It is cut all the same with that edge left square, and the panel and the proposal's reasons say to **smooth it by hand before wear**. The panel says on screen what became of each marked point. The proposal's reasons also say how many places got none for one of the first three reasons below, naming none. Pad around such a spot or have a clinician check it.

- A place where an opening would leave less than 8 mm of the cuff to the wrist end, the elbow end or the edge of the opening gets none, so the cuff is left whole there.
- A place where the straps asked for would then have no clear slot gets none: the straps are kept. Fewer or narrower straps may give it one.
- Where the arm curves too tightly for an opening that size, none is cut.
- Sore spots, scars and other points under the cuff get no opening; have a clinician check them.
- A point outside the cuff, inside the opening, or on the thumb or little-finger side of an arm that has not been said to be left or right gets no opening, and the panel says which and why.
- A point in or within 3 mm of the opening over one higher in the table gets none of its own, so a bump marked twice is cut once and the openings never join up.
- There is never relief at the **base of the thumb**: it lies past the wrist crease, where nothing is measured.

The design keeps where the openings are, as it keeps the other sizes, but no point's name or kind.

What it does not work out:

- **Skin pressure is not checked.** Nothing here works out how hard the cuff or its straps press, and no pressure is known to be safe. The [Checks panel](checks.md) says so on a row of its own.
- **The fit of the straps.** The length given for each is half the way round the arm at its slots plus 120 mm to fasten it, rounded up to 10 mm. It is a starting length to trim.

The shell prints lying down with the opening up, which is much stronger than standing on end; its curved underside then needs support, and the [printing check](3d-printing.md) reads Fail for the overhang rather than hiding it. It reads Fail for the liner too, for the tops of its vent holes as it stands on end. TPU is not rated for skin contact here, and foam's stiffness is a placeholder that makes an analysis of it mean little.

## Hand assist

With the cuff accepted, opening along the palm side, the **Hand assist** section sizes a hand assist from the hand's length and breadth: finger rings with soft linings, a back-of-hand piece, and tension cables over the back of the hand and wrist to constant-force springs on the back of the forearm piece, which the cuff's shell becomes. The springs hold stuck-closed fingers open and the wearer grips to close them. Nothing is powered. It shows each figure with a plain pass or fail and plays a cup grab on a simulated person. See [hand assist](hand-assist.md). A design for a person's hand or wrist is taken through it step by step by the [hand assist standard](hand-assist-standard.md), which the measured forearm leads on to.

## Before anyone wears it

A design that holds a measured arm is worn, once a reading, a marked point, a hand size, the posture or a note is in it: the part itself or, for an assembly, every part of your own in it, wherever else in the project that part is used. Standard parts and screws are not. A test ring and a cuff are worn too, and so is any assembly with a worn part in it. **Remove measurements** ends it for the design they were taken in, but not for a ring or a cuff, nor for a copy or library part already marked as worn (below): that mark stays. The note above shows under the document tabs while a worn design is open.

No file of a worn part is made until **A clinician will check this before anyone wears it** is ticked, under the note. The tick is asked wherever one can leave as something to make:

| Export | The file carries |
| --- | --- |
| [3MF and STL](3d-printing.md), and the slicer | The note in the 3MF description, a short one in the STL header and the first line of text G-code. Binary G-code has no room for it, and the panel says so |
| [2D drawing](drawings.md): PDF, DXF, SVG | The note on the sheet |
| [Assembly STEP](assembly-fit.md) | The note as a comment. With only bought parts in the assembly the file still carries it, but the tick is not asked for |
| [Quote packet](sourcing.md) | The note on the drawing, in the part's notes and in the STEP file |

Lists of what to buy and wire do not make anything worn, so they carry the note without asking for the tick:

| Export | The file carries |
| --- | --- |
| Materials CSV, from **Standard parts** | The note as the last row, under Name |
| Harness materials CSV, from the [wiring panel](wiring-electronics.md) | The note as the last row |
| WireViz harness YAML | The note as a comment |

The [rationale report](design-rationale.md), on screen, printed and as Markdown, opens with the note and the worn designs it covers. It is not something to make, so it does not ask for the tick.

The tick is saved with the design it was given in (the part, or the assembly for STEP and a quote packet) for the shapes ticked, so a changed or new part is asked about again. It records that the user was told, not that a clinician has signed anything. Downloading the design itself, or a project bundle, does not ask and puts no note in the file: the note shows when the design is opened. So that it still does, a copy that leaves its measurements behind is marked as worn, and so are the parts of your own that a worn assembly uses, in every copy that leaves the project. The mark is not a change to the part: a marked and an unmarked copy of one version count as the same, and the one kept takes the mark. A mark on the copy inside any assembly of the project makes the part itself worn too.

## Privacy

Body measurements are health information. They are saved in the document, in this project, like the rest of the design. A copy that leaves the project carries them only if the user ticks **Include body measurements**, which is unticked each time:

- **Download** (browser) and **Export…** (desktop) ask when the document holds measurements.
- **Export bundle** asks when any saved document in the project holds them.

The one exception is the [hand assist standard](hand-assist-standard.md)'s **Export the parts**: its ZIP is the maker's and clinician's record of the design, so its design sheet states the hand's length and breadth, the wrist's width and depth, the forearm girth nearest the wrist, the span of the readings and the wearer's figures (finger pull, wrist lift, wrist raise and grasps a day), with no tick. The step asks for the clinician's tick before it exports.

The readable [folder copies](part-libraries.md) and parts saved to your own library never carry them. Parts shaped from the measurements, such as test rings and cuffs, are part of the design and still show those sizes. The project's own folder and recovery copies hold the measurements: whoever can read the folder can read them.

## Code

`src/measure/`: `armShape.ts` (the ovals and the surface between them), `testRings.ts`, `cuff.ts` (the cuff, its proposal and updating it), `handEdits.ts` (whether a made part was edited by hand), `worn.ts` (what is worn, the clinician tick and the note in files), `share.ts` (what leaves the project), `photoValues.ts` (photo and tape in the table), `MeasurePanel.tsx`, `CuffSection.tsx` and `MeasureLayer.ts` (the view). The saved field is `measuredReference` in the [document schema](document-schema.md#measured-reference).

`src/measure/photo/`: `layout.ts` and `sheet.ts` (the marker sheet, its papers and its PDF), `PhotoPlaces.tsx` (the drawing of where the phone goes), `feed.ts` (the computer's camera), `guide.ts` (what to tell the person holding the phone, and whether the picture is still), `LiveCapture.tsx` (the live screen), `vision.ts` (finding the squares and solving the camera with OpenCV, in `vision.worker.ts`), `fit.ts` (the dots, the movement check and the ovals), `viewpoint.ts` (the accepted angles), `outline.ts` (the first guess at the edges), `reading.ts` (the steps from marked photos to sizes) and `PhotoDialog.tsx`. `scene.ts` renders the photos of the tests and the sample arms and shares none of the camera or fitting code.

`src/measure/sample/`: the [sample arms](sample-arms.md), their chooser, the worker that draws their photos and the simulated phone (`phone.ts`).

OpenCV comes from `@techstark/opencv-js` 4.12.0 (both Apache-2.0; notices in `public/licenses/opencv.txt`, linked from Help). It is a separate file of about 11 MB, loaded only when a photo is added or the camera is started. The marker patterns are the first ten of its `DICT_4X4_50` dictionary.
