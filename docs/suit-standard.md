# The suit standard (SU-1)

One suit for whichever limbs need help: one arm, two arms, one leg, two legs, or any mix up to the whole body. The suit is the [core](suit-core.md), an arm module for each arm picked (the [arm assist standard](arm-assist-standard.md)'s design, AS-1, with the [hand assist](hand-assist-standard.md), HS-5, as its hand end) and a leg module for each leg picked (the [hip assist standard](hips-assist-standard.md)'s cord, HU-2). The suit standard runs each module's own standard, then checks the suit as one thing. Everything is simulated: nothing is made, bought or worn.

The code is in `src/suit/`: `standard.ts` decides everything, `progress.ts` reads a design's limbs and wearer from the document, `worn.ts` draws the suit on the lifelike body, `export.ts` writes what leaves, `chinPad.ts` tries the chin pad on the body, `monitor.ts` is the suit in use (one monitor, alert list, role list, log and battery, and the stops), and `SuitInUseBar.tsx` with `wornInUse.ts` shows it.

## Starting a suit

A new design has a third way to start, **Suit for a person**. Its picker asks which limbs need help: click an arm or a leg on the figure, tick it in the list, or pick one of five sets (one arm, two arms, one leg, two legs, whole body). Beside the figure it lists what will be worn, with the motors (two for each arm module, none for legs or hands), the weight and the wearer's stop. The weights there are the middling wearer's, said to be so. Continue then asks which of the three lifelike simulated wearers the suit is sized on (small, middling or large, each with 70% of a healthy older adult's leg strength); each arm module takes the simulated arm nearest that build.

The design that opens is an ordinary design for a person with those arms and legs picked, so each arm's own standard and the hip standard open from the ribbon as before. **Suit standard** in the ribbon's Body group opens the panel for any design with an arm or a leg module, and **Suit in use** beside it opens the suit in use on the same wearer.

## The eight steps

1. **Wearer.** The simulated wearer; choosing another works everything again.
2. **Limbs.** The same figure, list and sets as the picker, with every part weighed for this wearer. The last limb cannot be dropped.
3. **Core.** The harness sized for these modules, its docks, the cord family and the core's own checks.
4. **Arms.** AS-1 for each arm module, with its design code and mass, and which of its checks fail.
5. **Legs.** HU-2 for the leg modules, worked with everything else the wearer carries: the arm modules and the back unit ride on the simulated body as the hip standard stands it up (`Wearer.carried` in `src/measure/hips/design.ts`).
6. **Together.** The seven checks of the whole suit, below.
7. **Stops.** Where the wearer's stop is for this suit.
8. **Result.** The verdict, what would make each failure pass, one parts list and the export.

The lifelike body wears the suit in the view throughout, turned to the front or the back from the bar above it. At step 6 each check's number is marked on the body where it acts; picking a row rings its mark.

## The checks of the whole suit

| # | Check | Passes when |
| --- | --- | --- |
| 1 | Standing up and sitting down | Standing up, sitting down and going back to the seat part way up stay within the wearer's own strength today, with every module's mass where it is worn. With no leg module the wearer's legs are taken as a healthy older adult's. |
| 2 | Total mass | Every part is weighed, the back unit included, and each module is within its own standard's mass. |
| 3 | Shoulders | What pulls on the shoulder straps stays at or under 376 N, the core's limit: the leg cords at their break links. The arms' weight and load and the core's own weight go down the back frame onto the belt. |
| 4 | Straps | Every strap is at or under 16 kPa, and 4.2 kPa seated, the core's limits. |
| 5 | Modules clear of each other | No module meets another in the everyday activities or standing up. Not part of a suit with one module. |
| 6 | Hands reach the slides and pull-tabs | Not part of a suit with no leg module. |
| 7 | A stop within reach | The wearer can stop the suit themselves in this configuration. With both arms in modules: the chin pad is reached by a dip of the chin in every posture tried, and nothing tried presses it by accident. |

A check is one of four things: pass, fail, not run yet, or not part of this suit. A suit is to the standard only when every module passes its own standard, the core passes its own checks (the one cord family among them) and every check that is part of the suit passes.

### A suit too heavy to stand up in

The arm modules cannot be made lighter by the suit: AS-1 already picks, for each joint, the lightest machine that passes its own checks. So a suit still too heavy fails check 1, and the failure says what would pass: how much mass could be added to the leg suit, how much this suit adds and how that splits between the arm modules and the back unit, and the leg strength at which the same suit would pass. The whole-body suit fails this way on all three simulated wearers (the middling wearer's weighs 6.6 kg), and its leg modules then fail HU-2's own standing check as well. It also fails check 7, below.

### The wearer's stop

- **Legs or hands only:** nothing is powered. The pull-tabs let the cords go.
- **One arm, with or without leg modules:** the belt button, placed toward the free hand. The core's `needsHandsFreeStop` also names an arm with a leg; the suit standard goes by whether a hand is free, which it is with one arm module.
- **Two arms or the whole body:** no hand is free, so the wearer's stop is a chin pad at the collar, which needs no hand, voice or working arm. It is beside the belt button (a helper's here), the Stop in the helper's app and pushing against an arm for 2 s. Check 7 is worked from the chin pad tried on the simulated body, and **fails**: see below. Until a hands-free stop passes, a suit with two arm modules is not to the standard.

Every stop of a powered suit acts the same way: the arms are held for 2 s, then lowered to the side at 10° a second or slower, and restarting takes two steps, Reset stop then Restart.

### The chin pad, tried on the simulated body

`chinPadTrial` (`src/suit/chinPad.ts`) places a pad 60 mm wide on a stand at the collar, where the chin arrives with the neck bent 25° forward, and tries it on each of the three lifelike wearers. The body's chin and the back of its head are landmarks of the mesh (`chin` and `occiput` in `src/body/lifelike/body.json`); the bend is shared evenly between the body's two neck joints, which is an estimate.

| Tried | How | Result on all three wearers |
| --- | --- | --- |
| Reach: standing, seated, in a car seat, and lying on the back | The bend that presses the pad against the 25.7° an older adult can be counted on to bend forward (mean less one standard deviation, ages 66 to 75) | Passes in all four |
| A press by a hand or an arm module | Each of the fifteen everyday activities standing, and the arms at rest seated: the nearest the hands, forearms and modules come to the pad, against a 10 mm margin | Passes in all sixteen, 79 mm to 234 mm clear |
| A press by looking down | The bend daily tasks use (13°, 20° and 32° for the least, the middle and the most of fifteen tasks; 42.9° washing hair; 66.7° tying shoes) against the 25° that presses | **Fails** for the most of the daily tasks, washing hair and tying shoes |
| A press by a pillow, lying on the back | The height a pillow must hold the head to bend the neck 25° (105 mm to 128 mm by wearer) against pillows of 110 mm to 170 mm | **Fails**: a pillow of ordinary height cannot be shown to stay under it |

So 4 of the 26 trials press the pad by accident, and the check fails. No other place on the chin's forward path passes: a pad must be reached within 25.7° and must stay clear of 32° and more, and no angle does both. What would pass is a hands-free stop worked by a movement daily life does not make, or a chin pad that stops only on a deliberate second signal; that is a choice for the person the suit is for and is not made here.

Not tried, because the simulated body cannot show them: a car's seat belt across the collar, a coat's collar or a scarf over the pad, the jaw opening to yawn, chew or speak, lying on the side or the front or being helped up by arms round the shoulders, and a wearer with a weak or painful neck. The panel lists these at step 7 and the export's sheet carries the check's result. The sources of every figure are in `NECK_SOURCES`.

## The suit in use

**Suit in use** opens one card for whatever is worn, on the same simulated wearer, in place of the standard's panel. It is the arm assist's in-use model and the hip assist's monitor made one (`src/suit/monitor.ts`); the arm standard's own in-use bar and the hip standard's own tablet are unchanged and still serve a design with that module alone.

- **One monitor and one battery.** The monitor is on the chest band. With an arm module it runs from the battery pack low on the back panel, the suit's one battery; with none, nothing is powered but the monitor, on its coin cell.
- **One alert list on one scale.** `alertsOf` lists every alert the suit can raise as stop, warning or service: each arm module's twelve own faults with their side, the four the arms share listed once (battery low, battery empty, the harness loose, the signal lost), the eight the leg cords' monitor raises, and the app's link. A fall stops the powered arms and calls the helper; a knee giving way and two failed tries to stand call the helper; a cord that carries nothing, an opened breakaway link and a slipped strap are warnings; a wearing cord and a cord let go are for service. The hip monitor's low cell is the pack's low battery in a powered suit, and a service alert of its own otherwise. `raisedAs` gives the suit's alert for each fault or alert of either standard, and a test reads every one of them through it.
- **One list of roles.** Wearer, helper, clinician and technician; the hip assist's overseer is the helper, and the overseer's tablet is the helper's app. They are roles in the simulation, not a sign-in. Each is refused what is not its own and told who may do it: only a clinician sets the joint limits (once, for every arm) and signs off, only a technician records a repair, a helper or a technician frees the cables and takes a powered suit off. With both arms in modules the wearer has no hand for the reset, so a helper or a technician resets the stop and restarts.
- **The stops, by what is worn.** Nothing powered: the pull-tabs let the cords go and the card has no stop button. One arm: the belt button by the free hand, pushing against the arm, and the app. Two arms or the whole body: the chin pad first, then the belt button, pushing against an arm, and the app. The card lists them in that order with a number, and the body carries the same number between motion previews; the app's Stop has no place on the body. Each can be tried from the list. The app's Stop is refused while the app has lost touch with the monitor.
- **One log.** Every action, done or refused, by whom and when; the clinician's overview counts hours, lifts, stand-up previews, alerts, repairs and sign-offs from it.
- **Motion preview.** The wearer starts seated in every configuration. Select **Stand up** to see the trunk lean, the hips leave the chair and the knees straighten, with the selected modules, cables and stops moving with the wearer. Select **Sit down** to return to the chair and repeat. With reduced motion, each control goes directly to its end pose. The preview plays prescribed poses, not the outcome of a strength check. If the standing check fails, the card says so before, during and after the movement. A failed chin-pad check remains visible too.

The arms in modules are drawn where the session has them, all lifted and lowered together relative to the trunk. The arm stops still control only arm motion. The monitor's light on the chest band shows its colour. Nothing is saved.

## What leaves

**Export the suit sheet** saves one ZIP named for the limbs and the suit code, such as `both-legs-suit-SU1-XXXX-XXXX.zip`, holding `suit-sheet.md` (every step, each module's own code and verdict, every whole-suit check and what would make a failure pass), `parts.csv` (one parts list: core, arm modules, leg modules) and `suit.json`. The suit code is worked from the limbs, the wearer and each arm's sizes, so the same suit always has the same code and the same files. Each module's print files leave from its own standard.

## Limits of the model

- Standing up is worked in the hip standard's side view, which lumps the arms with the trunk: what rides on the arms is taken at the elbows' height.
- What would pass on mass is a straight line between the leg suit alone and this suit; the share climbs a little faster than that, so the figure errs low.
- The standard's panel draws the hip model's standing pose. The in-use preview draws the hip model's seated, rise and sit poses on the same wearer, with cords drawn along their routes. It does not prove that the wearer can complete the motion or that the modules clear each other.
- The chin pad's trial bends the neck forward only, shares the bend evenly between two joints and takes a pillow's height as the height it holds the head at; it has no jaw, clothing or seat belt.
- In use, an alert is made to happen by hand; nothing senses it from the wearer's movement.
- Choosing another wearer sizes each simulated arm again for that wearer; an arm that was measured keeps its measurements.
- The picker's weights are the middling wearer's. The panel's are worked for the wearer chosen.

## Tests

- `src/suit/standard.test.ts`, `progress.test.ts`, `rows.test.ts`, `worn.test.ts`, `export.test.ts`: the engine, from the five sets and mixes on three wearers to the export.
- `src/suit/chinPad.test.ts`: the chin pad's place, reach and presses by accident on the three wearers, and the mesh's chin and occiput.
- `src/suit/monitor.test.ts`: the alert list, roles, stops by configuration, the 2 s hold and the lowering, the two-step restart, the log and the battery.
- `src/suit/wornInUse.test.ts`, `SuitInUseBar.test.tsx`: the suit in use as drawn and its card.
- `src/suit/SuitStart.test.tsx`, `SuitStandardPanel.test.tsx`: the picker and the panel.
- `e2e/journeys/suit-standard.ts` (the `suit-standard` journey of the [design acceptance gate](design-acceptance-gate.md)): a whole-body suit designed from the picker to its export, then one suit changed between one arm, two legs and a mix.
- `e2e/journeys/suit-in-use.ts` (the `suit-in-use` journey): a visible rise in the whole-body suit with the standing and chin-pad failures still shown, then a chin-pad stop, a 2 s hold and lowering no faster than 10° a second, a helper's restart, a fall and repair; previewing standing with one arm and trying its stops; and rising and returning to the chair with two unpowered leg modules.
