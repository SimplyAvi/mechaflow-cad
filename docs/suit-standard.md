# The suit standard (SU-1)

One suit for whichever limbs need help: one arm, two arms, one leg, two legs, or any mix up to the whole body. The suit is the [core](suit-core.md), an arm module for each arm picked (the [arm assist standard](arm-assist-standard.md)'s design, AS-1, with the [hand assist](hand-assist-standard.md), HS-5, as its hand end) and a leg module for each leg picked (the [hip assist standard](hips-assist-standard.md)'s cord, HU-2). The suit standard runs each module's own standard, then checks the suit as one thing. Everything is simulated: nothing is made, bought or worn.

The code is in `src/suit/`: `standard.ts` decides everything, `progress.ts` reads a design's limbs and wearer from the document, `worn.ts` draws the suit on the lifelike body, `export.ts` writes what leaves.

## Starting a suit

A new design has a third way to start, **Suit for a person**. Its picker asks which limbs need help: click an arm or a leg on the figure, tick it in the list, or pick one of five sets (one arm, two arms, one leg, two legs, whole body). Beside the figure it lists what will be worn, with the motors (two for each arm module, none for legs or hands), the weight and the wearer's stop. The weights there are the middling wearer's, said to be so. Continue then asks which of the three lifelike simulated wearers the suit is sized on (small, middling or large, each with 70% of a healthy older adult's leg strength); each arm module takes the simulated arm nearest that build.

The design that opens is an ordinary design for a person with those arms and legs picked, so each arm's own standard and the hip standard open from the ribbon as before. **Suit standard** in the ribbon's Body group opens the panel for any design with an arm or a leg module.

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
| 7 | A stop within reach | The wearer can stop the suit themselves in this configuration. |

A check is one of four things: pass, fail, not run yet, or not part of this suit. A suit is to the standard only when every module passes its own standard, the core passes its own checks (the one cord family among them) and every check that is part of the suit passes.

### A suit too heavy to stand up in

The arm modules cannot be made lighter by the suit: AS-1 already picks, for each joint, the lightest machine that passes its own checks. So a suit still too heavy fails check 1, and the failure says what would pass: how much mass could be added to the leg suit, how much this suit adds and how that splits between the arm modules and the back unit, and the leg strength at which the same suit would pass. The whole-body suit fails this way on all three simulated wearers (the middling wearer's weighs 6.6 kg), and its leg modules then fail HU-2's own standing check as well.

### The wearer's stop

- **Legs or hands only:** nothing is powered. The pull-tabs let the cords go.
- **One arm, with or without leg modules:** the belt button, placed toward the free hand. The core's `needsHandsFreeStop` also names an arm with a leg; the suit standard goes by whether a hand is free, which it is with one arm module.
- **Two arms or the whole body:** no hand is free, so the wearer's stop is a chin pad at the collar, which needs no hand, voice or working arm. The standard places it and draws it, and marks check 7 **not run yet**: the chin pad has not been tried in use in simulation. Until it is, a suit with two arm modules cannot be to the standard.

### Putting it on with no hand free

A suit with two arm modules leaves no hand free for its buckles and straps either, so a helper puts it on and takes it off. That is read in each arm module's own standard, not among the seven checks here: the arm assist standard fails each arm's one-hand check and lists the steps ([both arms](arm-assist-standard.md#no-hand-is-free-putting-it-on-and-taking-it-off)).

## What leaves

**Export the suit sheet** saves one ZIP named for the limbs and the suit code, such as `both-legs-suit-SU1-XXXX-XXXX.zip`, holding `suit-sheet.md` (every step, each module's own code and verdict, every whole-suit check and what would make a failure pass), `parts.csv` (one parts list: core, arm modules, leg modules) and `suit.json`. The suit code is worked from the limbs, the wearer and each arm's sizes, so the same suit always has the same code and the same files. Each module's print files leave from its own standard.

## Limits of the model

- Standing up is worked in the hip standard's side view, which lumps the arms with the trunk: what rides on the arms is taken at the elbows' height.
- What would pass on mass is a straight line between the leg suit alone and this suit; the share climbs a little faster than that, so the figure errs low.
- The suit on the body is drawn in the hip standard's standing pose; the back view turns the same drawing.
- Choosing another wearer sizes each simulated arm again for that wearer; an arm that was measured keeps its measurements.
- The picker's weights are the middling wearer's. The panel's are worked for the wearer chosen.

## Tests

- `src/suit/standard.test.ts`, `progress.test.ts`, `rows.test.ts`, `worn.test.ts`, `export.test.ts`: the engine, from the five sets and mixes on three wearers to the export.
- `src/suit/SuitStart.test.tsx`, `SuitStandardPanel.test.tsx`: the picker and the panel.
- `e2e/journeys/suit-standard.ts` (the `suit-standard` journey of the [design acceptance gate](design-acceptance-gate.md)): a whole-body suit designed from the picker to its export, then one suit changed between one arm, two legs and a mix.
