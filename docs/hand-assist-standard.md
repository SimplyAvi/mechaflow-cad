# Hand assist standard (HS-5)

The hand assist standard is the one way MechaFlow takes a tension-driven [hand assist](hand-assist.md) from a person's measurements to its parts. It covers the forearm, the wrist, the hand and the fingers only. It follows the same seven steps every time, and each step says what it decided and why. The same measurements and figures always give the same design, the same design code and the same exported files.

A hand assist made to it is passive. A constant-force spring on the back of the forearm pulls a tension cable for each finger back toward the elbow, which holds stuck-closed fingers open. The wearer closes the hand by gripping against the springs, and letting go lets the springs open it again. The cables run over the back of the fingers, the hand and the wrist, so the palm stays clear to grip with. There is no motor, no battery and no sensor.

It is a design draft, not a medical device. A clinician must check fit, skin and joint movement before anyone wears it.

## Where it starts

1. **New design…**, then **Design for a person**, then **Hand and fingers** or **Wrist** on the [body outline](body-outline.md) (with the forearm too, if wanted, or **Forearm, wrist and fingers** for all three), **Continue**, and the side.
2. **Measure their arm** (photos on a sheet of paper, or a tape) or **Try a simulated arm** (the [simulated arms](sample-arms.md) of that side).
3. Once the forearm is measured, **Continue the hand assist standard** in Measurements opens it.

**Hand standard** in the Body group of the Assembly tab, and **Open the hand assist standard** in the person panel, open it again. Both are there only for a design whose parts of the body include the hand and fingers or the wrist.

## Both arms

A design for both arms has a **Which arm** choice in the hand standard's panel: each arm keeps its own hand assist settings and record (`handAssistSettings`, and `handAssistSettingsOther` for the second arm measured), as [the arm assist standard](arm-assist-standard.md#both-arms) keeps its own.

## The steps

The panel shows the seven steps as a line of dots: done, to do next, not yet, needs an update, passes or fails. Each step opens on what it is for, then its one action, then **Decided** (each figure in the units on screen) and **Why**. The steps go in order: a piece waits for the one it hangs from. The line at the panel's foot says how far an export has got and, while the cup grab is open, whether it is playing, paused, waiting at its start or at its end.

| Step | What it decides | The rule |
| --- | --- | --- |
| 1. Measure the hand and forearm | The hand's length (wrist crease to middle fingertip) and breadth (across the knuckles), the forearm's readings, and the wearer's figures: a finger's stiffness at its knuckle, the wearer's grip at a middle ring (in N·m and N, or lbf·in and lbf in US customary), how far the wrist is raised in use, and grasps a day. | The bones, finger widths and thumb are worked out from the two sizes by average adult proportions. The wrist's width and depth come from the reading nearest the crease. The figures start at 0.03 N·m, a relaxed stroke hand's ([Binder-Markey 2021](https://doi.org/10.3389/fneur.2021.687624)), 3 N, 20° and 100 until a clinician measures the wearer's: the stiffness as the torque that holds the knuckle straight with the wrist level, and the grip with a spring scale hooked under a middle ring. |
| 2. Fit the forearm cuff | The [forearm cuff](measuring.md#forearm-cuff): its span, shell wall, liner, opening and straps. It opens along the palm side. | Asked first: numb areas, swelling, sores, stiff joints. It is made to the readings only, nothing guessed past them. Its shell becomes the forearm piece, with the springs on its back. |
| 3. Size the finger rings and linings | Five rings, a middle ring on each finger, three quarters of the bone long, and a thumb ring, each round a removable soft TPU lining. | A ring's bore is the smallest circle about the bone that holds the lifelike skin where the ring sits (cut across the finger there, [fitted](hand-assist.md#fitted-to-the-lifelike-skin)) plus a lining and its ease on each side; the ring is that plus a 2 mm wall. The linings snap in and out to be washed or reprinted. |
| 4. Route the cables | Each finger's cable path and cut length, its lever over the knuckle, the back-of-hand piece with a tine over each finger, the bridge at its wrist end, and a small pulley at each tine's tip and in the bridge. | Tied to the middle ring, up over a small pulley at the tip of its tine, 13 mm above the tie and nine tenths of the way out from the knuckle, back under the tine into the back-of-hand piece's channel, up through the bridge under a second small pulley and over the back of the wrist to its spring. Each small pulley is a 683ZZ ball bearing on a pin through the printed cheeks either side. Nothing sits in the palm or under the wrist. Held up at the tine's tip, the cable turns the knuckle with a lever of about 50 mm or more with the finger straight. As the finger closes the cable bends round the middle knuckle at the skin's height over the joint plus the lining's tongue. The back-of-hand piece and its hook-and-loop lining are formed over the skin of the back of the hand. The cables cross the bridge at the lowest height, up to 24 mm, that keeps every cable 2 mm above the back of the wrist bent down 30°; a fork on the bridge over each cable stands about 5.6 mm taller than that to hold its small pulley. |
| 5. Choose the springs | One of three constant-force springs (0.89, 1.78 or 3.56 N) on each cable, the pulley on its carrier that the cable runs round, the forearm piece that holds them, and how long they last. | The lightest that opens the hand from the wrist bent down 30° to raised as far as given: at every pose its pull, halved by the pulley and less what the small pulleys and the bends take, turns each joint straight over the cable's lever there against the finger's stiffness and the relaxed wrist's own pull. When none does, the strongest is used and the checks say what follows. One can be picked instead. The forearm piece is the cuff's shell and the spring housing printed as one part. |
| 6. Check the springs, the grip and the skin | Every check of the hand assist, the springs opening the hand, the effort to close it and the pull on a finger first, each a plain pass or fail with where its limit comes from. | See [the checks](hand-assist.md#checks). |
| 7. Try the cup grab and export the parts | The parts list, the springs, the pulleys' bearings, the small pulleys and their pins, and the cable to buy, and the cable to cut. | Only a design whose pieces are all made and whose checks all pass is exported. |

### When a check fails

The checks step says how many fail and, for each, what would make it pass. The wearer's figures are right there to change: change only what the wearer can really do, measured with a clinician. A figure that changes a piece already made marks that step **needs an update**; **Update to these measurements** makes every piece again in one Undo step. A piece edited by hand is kept as it is.

The springs pull all the time, so a spring strong enough for a stiff hand can press the skin or pull a finger past the all-day limits. When no spring in the library fits the hand within every limit, the checks step says so and shows each figure plainly, for a clinician to judge what follows. Nothing powered is offered in its place: the standard never adds a motor, a sensor or wrist control.

### Exporting

The export waits for the clinician check: **A clinician will check this before anyone wears it**. **Export the parts** then saves one ZIP, `hand-assist-<code>.zip`, holding:

- `print/<part>.stl` for each printed part, once, in millimetres, each with the clinician note in its header. The forearm piece, the cuff's shell with the spring housing on its back, is one file, `print/Forearm piece.stl`.
- `design-sheet.md`: the design code, every step's decisions and reasons, every check with its figure and its source, the files with how many of each are worn, and how to wash and replace the linings.

The sheet is in millimetres whatever the units on screen and holds nothing but the design and the figures it was made from, so the same design writes the same sheet. Those figures are body measurements: the hand's length and breadth, the wrist's width and depth, the forearm girth nearest the wrist, the span of the readings and the wearer's figures. The sheet carries them without an **Include body measurements** tick, as [Privacy](measuring.md#privacy) says. The ZIP's dates are fixed, so the same design exports the same bytes.

## Same inputs, same design

The design is a function of these inputs only, all saved with the design:

| Input | Where it is saved |
| --- | --- |
| The forearm's readings and the hand's two sizes | the measured reference (`readings`, `hand`) |
| The cuff's settings | the cuff's own parts, or the starting settings for the forearm |
| The wearer's figures and a picked spring | the assembly's `handAssistSettings` metadata |

Nothing random, no date and no file name goes into it. The **design code**, `HS5-XXXX-XXXX`, is a digest of everything the steps decided and every piece drawn. It shows at the top of the panel and heads the design sheet. Two designs with the same code are the same design; any change to an input that changes a decision changes the code. The Measure step's rows give the code the wearer's stiffness and grip to 0.001 N·m and 0.01 N, as they always have. Where that rounding drops part of a typed figure, the panel and the design sheet show the six figures its field holds instead, so a figure typed in lbf·in or lbf reads back as it was typed.

## Earlier standards

HS-4, the standard before this one, turned each cable in an eyelet bored through its tine's tip, 10 mm above the tie, and in a hole through the bridge, and made the middle rings three fifths of the bone long. Sliding round those sharp turns took so much of the spring's pull that the small sample hand's fingers needed the 3.56 N spring, which pressed its skin past the limits. HS-5 runs each cable round a small pulley in both places and makes the middle rings longer, so it is a new standard.

A design made to HS-4 opens as before and is never an error. Its pieces are marked **needs an update**, and **Update to these measurements** makes them again to HS-5: the middle rings and their linings are made longer, the cover's tines and the bridge get pockets for the small pulleys, and a small pulley and its pin are added at each tine and in the bridge. Its figures are the same in both, so a design keeps them.

HS-3, the standard before HS-4, ran each cable through an eyelet on a ring on the finger's first bone and over the knuckle, 12 to 26 mm above it, and asked for the pull that straightens a finger at its middle ring. HS-4 lifts the cable on a tine instead, takes the first rings away, runs each cable round a pulley at its spring and asks for the finger's stiffness at its knuckle, so it is a new standard.

A design made to HS-3 opens as before and is never an error. Its pieces are marked **needs an update**, and **Update to these measurements** makes them again to HS-5: the cover gets its tines, the first rings and their linings are taken out, and each coil's axle gives way to a carrier and a pulley bearing, with the small pulleys HS-5 adds. A pull typed for the wearer becomes the stiffness it stood for, over the 15 mm HS-3 ran its cable above the median hand's knuckle: 0.8 N is 0.012 N·m. HS-3 saved its starting figures as if they had been typed, and its starting 2 N is the starting 0.03 N·m of HS-4 and HS-5, so a design that kept every one of them (2 N, 3 N, 20° and 100) starts from HS-5's.

HS-2, the standard before HS-3, ran the cables round the little-finger edge of the hand and across the palm side of the wrist, so raising the wrist opened the hand, and bonded a spring housing to the cuff's shell. HS-3 gave the same inputs other parts, so it was a new standard, not a new version of the same design.

A design made to HS-2 opens as before and is never an error. Its cuff and pieces are marked **needs an update**, and **Update to these measurements** makes them again to HS-5: the cuff opens along the palm side, its shell becomes the forearm piece, and the old spring housing and end cap are taken out. HS-2 saved its starting figures as if they had been typed, so a design that kept every one of them (1.2 N, 1 N·m, 35° and 100) starts from HS-5's; a design with a figure of the wearer's keeps it, its pull read as a stiffness as HS-3's is. A part edited by hand is kept as it is.

HS-1, the standard before HS-2, sized each ring from an assumed oval about the finger and the back-of-hand piece from an assumed section. A part made to HS-1 opens and is updated the same way.

## The simulated hands

The standard is tested end to end on three [simulated arms](sample-arms.md), all left arms:

| Hand | Size | At the starting figures | What follows |
| --- | --- | --- | --- |
| `arm-01`, 160 by 69.8 mm | small | Every check passes. | None. |
| `arm-12`, 193 by 88 mm | median | Every check passes. | None. |
| `arm-24`, 218 by 99 mm | large | Every check passes. With a grip of only 0.5 N at a middle ring, it fails: effort to close the hand. | A 3 N grip. No piece changes, so nothing has to be made again. |

It is also tested on one right arm, `arm-14`, whose spring housing ends a fraction of a degree short of where two of the cuff's arcs meet. Every check passes on it at the starting figures.

## Tests

- `src/measure/hand/fit.test.ts`: on the three hands and a right hand, the lifelike skin posed through the cup grab's wrist and finger poses stays out of every ring's lining and the back-of-hand lining on those hands. It counts every vertex a ring's bone moves most when the finger is straight, and only vertices it moves by 90% or more where the finger bends. Skin beside a ring's joint end can press up to 1.2 mm into the lining from a quarter closed; that is a known gap. The middle rings overlap their neighbours by about 7 mm from half closed to closed, a known gap left to a later change.
- `src/measure/hand/standard.test.ts`: the three hands give the same design and code on every run; the starting stiffness says where it comes from; a part made before there were two still opens; a design made to HS-2 or HS-3 at its starting figures starts from the current standard's, and a pull typed in HS-3 becomes a stiffness; any input that changes a decision changes the code; every step decides and says why; the steps go in order as the pieces are made, the right hand's included, and an update follows a changed figure.
- `src/measure/hand/standardExport.test.ts`: each printed part once with its count, and the same sheet every time.
- `src/measure/hand/typedInUs.test.ts`: a grip or stiffness typed in lbf or lbf·in reads back as typed in the checks, in what the Measure step decided and in the springs step's limits, and the design sheet gives the grip alike in both; the design code is the one the grip rounded to a hundredth of a newton has; and on an arm assist whose hand a typed grip fails, step 9 reads the grip back as typed under the arm's code it had before.
- `src/measure/hand/StandardPanel.test.tsx`: the panel on each step, the cuff's questions, a failing check and its fix, the wearer's stiffness and grip shown and typed in US customary with the saved figures and the design code kept, the saved figures shown after Undo then Redo in place of a figure typed outside its limits, a hand too stiff for any spring with nothing powered offered, and the export behind the clinician check.
- The `hand-standard` [gate journey](design-acceptance-gate.md) takes the small and median hands, and the `hand-standard-large` journey the large hand, through the whole standard in the app twice from a fresh design, and requires the same design code both times: the one the standard shows as soon as the hand is measured with its figure typed. Each goes from its photos to its exported ZIP (the large hand with a 0.5 N grip first, which fails, then 0.75 lbf typed in US customary, which passes and reads back as typed in its check and in what the Measure step decided; the median hand's pieces updated to a 0.06 N·m finger, which fails three skin checks that offer nothing powered, and back) and must export the same ZIP, byte for byte, both times. The large hand's journey then measures the small and median hands again and requires three different design codes, so that check runs in one job.
- The `hand-standard-right` gate journey takes the right hand through the whole standard in the app once, from its photos to its exported ZIP. On the Measure step it types a grip, then one outside the limits, and requires Undo then Redo to show the grip saved, not the one typed last.

## Code

| What | Where |
| --- | --- |
| The steps, the rules, the design code and where a design is on the way | `src/measure/hand/standard.ts` |
| The ZIP and the design sheet | `src/measure/hand/standardExport.ts` |
| The panel | `src/measure/hand/StandardPanel.tsx`, `src/measure/hand/standard.css` |
| The hand assist it makes | [hand assist](hand-assist.md) |
