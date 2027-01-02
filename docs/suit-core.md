# The suit core

One harness, worn by the arm assist and the hip assist alike, with every module clipped to it. The code is `src/suit/core.ts`; `src/body/harness.ts` lays its sizes on the lifelike body. Everything is simulated.

## The core

- One pair of **shoulder straps**, one **chest band** (which carries the one monitor), one **hip belt** and one **back panel**.
- The back panel has three zones: a **spine channel** for the leg cords, an **arm mount** above each shoulder blade, and the **battery and controller** low on the panel where its weight is nearest the belt, over the lumbar hollow the panel bridges, so a chair's back and a bed press the panel and not them.
- A **dock** at each shoulder takes an arm module; a dock at each belt side takes a leg module. A design fits only the docks its modules use (`docksFor`).
- Legs and hands work with no power, so a core with leg modules only has no battery, controller, stop button, frame or wiring. With an arm module the back frame carries the arms' weight and load down onto the belt.

## One cord family

HMPE rope rated at ten times its working pull (`ropeFor`, `CORD_FACTOR`), one end link at each dock, every run sheathed where it passes the body, one spare of each kind and one inspection rule (`CORD_FAMILY`). `cordFamilyCheck` fails a module whose rope falls short.

## Every part weighed

`coreParts` weighs each part of the core for the modules worn, with where each figure is from: the controller, the battery and the chest band's and the hip belt's side-release buckles from the library ([standard parts](standard-parts.md)), the stop button an estimate because its maker gives no mass, the rest estimates of parts of their kind from the person's size. The band and the belt are weighed as their webbing alone, beside their buckles' 8.1 g and 79 g: 50 g more than the 12 g and 25 g estimated for the two before the library held them, so the hip assist's suit weighs 1.65, 1.71 and 1.81 kg on its three wearers, inside its 2 kg. The arm assist's weight check (`carriedBy`) and the hip assist's suit mass both use it, so no part is left without a mass.

## Checks

| Check | Limit |
| --- | --- |
| Shoulders, all modules together | at most 376 N: the leg cords at their 180 N break links (360 N for two) and nothing else, as the arms' weight, their load and the core's own weight go down the back frame onto the belt |
| Straps | at most 16 kPa loaded and 4.2 kPa seated upright, shoulder straps widened in 10 mm steps to fit and the belt checked under the arms', the core's and the hip arcs' load |
| Modules clear of each other | in the sixteen poses of `src/body/activities.ts` (the fifteen everyday activities and the arm at rest) and in standing up and sitting down; hardware keeps 5 mm from hardware, a cord only must not be pressed |
| Hands reach the slides and pull-tabs | each by a fingertip within 10 mm, the same side's hand first |
| One cord family | each module's rope at least ten times its working pull |

The [suit standard](suit-standard.md) runs these for any mix of modules, beside each module's own standard and its checks of the whole suit. A design with arm modules only or leg modules only runs the same checks for the modules it has; with one module worn there is nothing to clear, and with no leg there is no slide to reach.

## Limits of the model

The module bars' offsets and radii, the straps' contact length and most part masses are estimates, named as such where they are set. Standing up and sitting down are five leg poses with the hands pushing, not the trunk's lean. The hands-free stop, the shared monitor, roles and alerts, and the whole-suit standing-up check are other parts of the suit plan.
