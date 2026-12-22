# Hand assist standard (HS-2)

The hand assist standard is the one way MechaFlow takes a tension-driven [hand assist](hand-assist.md) from a person's measurements to its parts. It covers the forearm, the wrist, the hand and the fingers only. It follows the same seven steps every time, and each step says what it decided and why. The same measurements and figures always give the same design, the same design code and the same exported files.

A hand assist made to it is passive. The wearer's wrist opens the hand: raising it pulls tension cables that straighten stuck-closed fingers, and lowering it gives the cables back so the fingers close. A constant-force spring on each cable keeps it taut. There is no motor, no battery and no sensor.

It is a design draft, not a medical device. A clinician must check fit, skin and joint movement before anyone wears it.

## Where it starts

1. **New design…**, then **Design for a person**, then **Hand and fingers** or **Wrist** on the [body outline](body-outline.md) (with the forearm too, if wanted, or **Forearm, wrist and fingers** for all three), **Continue**, and the side.
2. **Measure their arm** (photos on a sheet of paper, or a tape) or **Try a simulated arm** (the [simulated arms](sample-arms.md) of that side).
3. Once the forearm is measured, **Continue the hand assist standard** in Measurements opens it.

**Hand standard** in the Body group of the Assembly tab, and **Open the hand assist standard** in the person panel, open it again. Both are there only for a design whose parts of the body include the hand and fingers or the wrist.

## The steps

The panel shows the seven steps as a line of dots: done, to do next, not yet, needs an update, passes or fails. Each step opens on what it is for, then its one action, then **Decided** (each figure in the units on screen) and **Why**. The steps go in order: a piece waits for the one it hangs from.

| Step | What it decides | The rule |
| --- | --- | --- |
| 1. Measure the hand and forearm | The hand's length (wrist crease to middle fingertip) and breadth (across the knuckles), the forearm's readings, and the wearer's figures: the pull that straightens a finger, the wrist lift and raise they manage comfortably, and grasps a day. | The bones, finger widths and thumb are worked out from the two sizes by average adult proportions. The wrist's width and depth come from the reading nearest the crease. The figures start at 1.2 N, 1 N·m, 35° and 100 until a clinician measures the wearer's. |
| 2. Fit the forearm cuff | The [forearm cuff](measuring.md#forearm-cuff): its span, shell wall, liner, opening and straps. | Asked first: numb areas, swelling, sores, stiff joints. It is made to the readings only, nothing guessed past them. The springs ride on its shell. |
| 3. Size the finger rings and linings | Nine rings, a first and a middle ring on each finger and a thumb ring, each round a removable soft TPU lining. | A ring's bore is the smallest circle about the bone that holds the lifelike skin where the ring sits (cut across the finger there, [fitted](hand-assist.md#fitted-to-the-lifelike-skin)) plus a lining and its ease on each side; the ring is that plus a 2 mm wall. The linings snap in and out to be washed or reprinted. |
| 4. Route the cables | Each finger's cable path, its cut length, the cable per degree of wrist, and the keel under the heel of the hand. | Tied to the middle ring, through the first ring's eyelet, over the knuckles on the linings' tongues, through the back-of-hand piece's channel and keel, across the palm side of the wrist to its spring. The cable bends round each knuckle at the skin's height over the joint plus the tongue. The back-of-hand piece and its hook-and-loop lining are formed over the skin of the back of the hand. The keel is the shallowest, 0 to 30 mm, that opens every finger by the wrist raise given. |
| 5. Choose the springs | One of three constant-force springs (0.89, 1.78 or 3.56 N) on each cable, its housing on the cuff, and how long it lasts. | The strongest whose pull at rest is at most 1.96 N on a finger, at most half the pull that starts to open it, and at most 33 mmHg on the skin. When none is, the lightest is used and the checks say what follows. One can be picked instead. |
| 6. Check wrist effort and finger force | Every check of the hand assist, wrist effort and finger force first, each a plain pass or fail with where its limit comes from. | See [the checks](hand-assist.md#checks). |
| 7. Try the cup grab and export the parts | The parts list, the springs and cable to buy, and the cable to cut. | Only a design whose pieces are all made and whose checks all pass is exported. |

### When a check fails

The checks step says how many fail and, for each, what would make it pass. The wearer's figures are right there to change: change only what the wearer can really do, measured with a clinician. A figure that changes a piece already made marks that step **needs an update**; **Update to these measurements** makes every piece again in one Undo step. A piece edited by hand is kept as it is.

If the wrist cannot open the hand without strain, the standard says so and offers **Open Wrist control**, which reads the wrist with motion sensors and drives a gripper instead. That is powered and is a separate design: the standard never adds a motor by itself.

### Exporting

The export waits for the clinician check: **A clinician will check this before anyone wears it**. **Export the parts** then saves one ZIP, `hand-assist-<code>.zip`, holding:

- `print/<part>.stl` for each printed part, once, in millimetres, each with the clinician note in its header.
- `design-sheet.md`: the design code, every step's decisions and reasons, every check with its figure and its source, the files with how many of each are worn, and how to wash and replace the linings.

The sheet is in millimetres whatever the units on screen and holds nothing but the design and the figures it was made from, so the same design writes the same sheet. Those figures are body measurements: the hand's length and breadth, the wrist's width and depth, the forearm girth nearest the wrist, the span of the readings and the wearer's figures. The sheet carries them without an **Include body measurements** tick, as [Privacy](measuring.md#privacy) says. The ZIP's dates are fixed, so the same design exports the same bytes.

## Same inputs, same design

The design is a function of these inputs only, all saved with the design:

| Input | Where it is saved |
| --- | --- |
| The forearm's readings and the hand's two sizes | the measured reference (`readings`, `hand`) |
| The cuff's settings | the cuff's own parts, or the starting settings for the forearm |
| The wearer's figures and a picked spring | the assembly's `handAssistSettings` metadata |

Nothing random, no date and no file name goes into it. The **design code**, `HS2-XXXX-XXXX`, is a digest of everything the steps decided and every piece drawn. It shows at the top of the panel and heads the design sheet. Two designs with the same code are the same design; any change to an input that changes a decision changes the code.

## HS-1

HS-1, the standard before this one, sized each ring from an assumed oval about the finger and the back-of-hand piece from an assumed section, so the same inputs gave other parts: HS-2 is a new standard, not a new version of the same design. A hand assist part made to HS-1 opens as before and is never an error; one whose shape HS-2 changes is marked **needs an update** until **Update to these measurements** makes it again to HS-2. A part edited by hand is kept as it is.

## The simulated hands

The standard is tested end to end on three [simulated arms](sample-arms.md), all left arms:

| Hand | Size | At the starting figures | The wearer's figure that makes it pass |
| --- | --- | --- | --- |
| `arm-01`, 160 by 69.8 mm | small | Fails: skin under the middle rings, under the first rings and under the middle knuckles' tongues. | A 0.8 N pull straightens a finger. Nothing has to be made again. |
| `arm-12`, 193 by 88 mm | median | Every check passes. | None. |
| `arm-24`, 218 by 99 mm | large | Every check passes. With a wrist that raises only 25°, it fails: wrist up opens the hand, open only past the 25° given. | A 40° comfortable raise. The keel deepens, so the cables and the springs are made again. |

It is also tested on one right arm, `arm-14`, whose spring housing ends a fraction of a degree short of where two of the cuff's arcs meet. Every check passes on it at the starting figures.

## Tests

- `src/measure/hand/fit.test.ts`: on the three hands and a right hand, the lifelike skin posed through the cup grab's wrist and finger poses stays out of every ring's lining and the back-of-hand lining on those hands. It counts every vertex a ring's bone moves most when the finger is straight, and only vertices it moves by 90% or more where the finger bends. Skin beside a ring's joint end can press up to 1.2 mm into the lining from a quarter closed; that is a known gap. It also holds neighbouring first rings at least 0.2 mm apart through the cup grab; the middle rings overlap their neighbours by about 7 mm from half closed to closed, a known gap left to a later change.
- `src/measure/hand/standard.test.ts`: the three hands give the same design and code on every run; a part made before there were two still opens; any input that changes a decision changes the code; every step decides and says why; the steps go in order as the pieces are made, the right hand's included, and an update follows a changed figure.
- `src/measure/hand/standardExport.test.ts`: each printed part once with its count, and the same sheet every time.
- `src/measure/hand/StandardPanel.test.tsx`: the panel on each step, the cuff's questions, a failing check and its fix, and the export behind the clinician check.
- The `hand-standard` [gate journey](design-acceptance-gate.md) takes each of the three hands through the whole standard in the app, from its photos to its exported ZIP (the large hand with a 25° wrist raise first, which fails), twice from a fresh design, and requires the same design code and the same ZIP, byte for byte, both times.
- The `hand-standard-right` gate journey takes the right hand through the whole standard in the app once, from its photos to its exported ZIP.

## Code

| What | Where |
| --- | --- |
| The steps, the rules, the design code and where a design is on the way | `src/measure/hand/standard.ts` |
| The ZIP and the design sheet | `src/measure/hand/standardExport.ts` |
| The panel | `src/measure/hand/StandardPanel.tsx`, `src/measure/hand/standard.css` |
| The hand assist it makes | [hand assist](hand-assist.md) |
