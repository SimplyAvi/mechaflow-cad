# Plant simulation

MechaFlow can simulate a factory that makes what you design. A simulated shift shows four things:

- the stations, machines and robots that make the product;
- how each machine wears and fails, and what it shows before it does;
- the people who run, repair and release the work, each limited to what their role may do;
- the shift's figures.

Everything is simulated. No machine, sensor or person outside the browser is involved.

Open it from the 3D workspace header with **Plant simulation**, or go to `/?workspace=plant`. `&plant=<id>` picks a plant; the car plant is the default. **3D workspace** goes back.

## The screen

- **Header.** Pick who you act as. Each person has one [role](#roles), and the screen shows only that role's panels and controls.
- **Shift toolbar.**
  - Play or pause the clock.
  - Choose a speed: real time, 10 times, 1 minute a second or 5 minutes a second.
  - Turn the simulated crew on or off.
  - Restart the shift.
  - The clock shows the time of day and how far into the 8-hour shift it is.
- **How this works.** Three numbered steps on what to do next. Its close button hides them.
- **Floor map.**
  - Each shop is a labelled area, and material flows left to right.
  - Each station is a box. It names its state in words with an icon, as well as by colour, and shows its count of good and bad units.
  - A station with an active alarm carries a red diamond.
  - The chip on each flow shows how full the buffer between two stations is.
  - Click or press Enter on a station to open its faceplate.
- **Shift figures.**
  - OEE in large type.
  - Availability, performance, quality, units made against plan, units per hour and the mean repair time.
  - Where the time went, as ranked bars.
- **What is going on.** One headline sentence on the state of the plant, then the details as sentences.
- **Your next step.**
  - The steps your role may take now. A dispatch step offers one button per technician.
  - **Run until something needs you** plays the shift until a new step appears.
- **Waiting for someone else.**
  - Steps that wait for another role or person, with who may take each.
  - An **Act as** button switches to that person. With the simulated crew on, the crew takes these steps after a realistic delay.
- **Panels.** Tabs your role may see:
  - **Station**: the faceplate. It shows what the station does, the part it makes, its process and how many robots it has, its counts and the controls at its cell, its safety cell and quality check, and each machine's signals and failure modes.
  - **Alarms**: priority by shape and word, acknowledgement and the response each alarm asks for.
  - **Work orders**: each repair's stages, from reported to restart approved, with its history.
  - **Quality**: held stations, with test and release, and the latest rejects.
  - **People**: who is on the shift, and who may do what.
  - **Drills**: make a machine fail on purpose.

The layout follows ISA-101 high-performance HMI practice:

- grey by default;
- colour kept for abnormal states;
- every state named in words and shapes, so colour is never the only signal.

## How a plant runs

The simulation is a discrete-event model in `src/plant/sim/`. It is seeded: one seed gives the same shift every time, and the plant view uses seed 7.

- **Plant layout.** A plant is areas, buffers, sources, stations and sinks.
  - A station takes units from its input buffers, works for its cycle time and puts the unit in its output buffer.
  - It is starved when an input is empty and blocked when its output is full.
- **Units.** A unit is counted, such as a car body, or measured in litres or kilograms. A piece cut from a measured unit keeps its name, so what is made from it names that batch as its lot.
- **Wear signals.**
  - Each machine has signals that rise every cycle with noise, such as a bearing's vibration or a weld cap's face diameter.
  - Crossing the warning level raises a low-priority alarm and a predictive work order.
  - Reaching the limit sets off that signal's failure: a stop, or defects.
  - Routines lower a signal, such as tip dressing every ten cycles. A routine stops with its station and finishes once the station runs again.
- **Random failures and jams.** These come at random with an exponential spread around each failure mode's mean time between failures.
  - A jam is cleared at the cell: open the guard, clear it, close the guard, reset, restart.
  - A failure needs a repair.
- **The repair loop.** Each step waits for someone whose role may take it:
  1. Report.
  2. Send a technician.
  3. The technician arrives.
  4. Lock out.
  5. Repair.
  6. Take the lock off.
  7. Test.
  8. Approve the restart.

  A lock belongs to the person who put it on, and only they may take it off (OSHA 29 CFR 1910.147).

  Two technicians may each have a repair open at one station, but only one repairs at a time. The restart waits until every repair there is tested, and one approval closes them all. A technician who has arrived for a planned repair keeps the station stopped through another repair's restart.
- **Safety cells.** Opening an interlocked guard stops the cell, at the stop category its definition gives.
  - The cell does not run again when the guard closes. It needs a reset at the cell, then a restart.
  - A reset never restarts.
- **Quality.**
  - A station makes a share of bad units even when healthy, and more once a wear failure sets in.
  - An inspection finds a bad unit with the probability its definition gives, and sends it to a reject buffer.
  - A rework station takes the defects off. In the car plant, the reworked body is measured again.
  - A station can hold every unit until a quality inspector tests and releases it, such as a batch waiting on a lab test.
- **Alarms.** Alarms follow ISA-18.2: priority, acknowledgement, and clearing when the cause is gone.

**Figures** (`src/plant/sim/figures.ts`):

- **Availability.** The share of the shift in which the line was not down. The line is down while some station is stopped, by a fault, repair, lockout, safety stop, hold, pause or planned stop, and no station at the end of the line is working. The simulation does not trace which stop holds the end up.
- **Performance.** Units made times the ideal cycle, divided by the time the line could run.
- **Quality.** The share of finished units made right the first time, with no defect and no rework.
- **OEE.** Availability times performance times quality.

### Adding a plant

A plant is a module in `src/plant/plants/` that exports a `PlantDefinition` and adds itself to `plants` in `src/plant/plants/index.ts`. `checkDefinition` names anything that cannot run, such as a flow into a buffer that does not exist.

The layer names no product. A tank is a buffer measured in litres, so a plant that mixes and fills liquids uses the same engine as one that welds bodies.

Each figure in a definition carries its basis: a standard, a source, or a note that it is the model's own estimate.

## Car plant

The first plant builds the steel body of MechaFlow's car (`src/plant/plants/car/`). It has two shops so far.

**Press shop**

| Station | Work | Cycle |
| --- | --- | --- |
| Press line A | Five presses in a row, with six crossbar transfer robots between them, press the body sides, roof and door skins | 50 s |
| Press line B | Four presses form the floor pans, rails and wheel arches | 45 s |

**Body shop**

| Station | Work | Cycle |
| --- | --- | --- |
| Underbody cell | Spot welding robots in a guarded cell weld the front floor, rear floor and engine bay into one underbody | 54 s |
| Body side cell | Spot welding robots in a guarded cell weld the left and right body sides | 54 s |
| Framing station | Clamps the underbody, both sides and the roof in one gate and welds them to the body's final shape | 56 s |
| Respot line | Robots in three stations add the rest of the welds | 55 s |
| Closures cell | Four roller hemming robots hem the door, hood and tailgate skins, and four handling robots hang them | 57 s |
| Inline measuring | Four robots with laser sensors measure 120 points on every body, and a camera checks every weld | 50 s |
| Rework booth | A welder repairs what the measuring found, and the body is measured again | 300 s |

The line runs to a 60-second takt. Bodies leave for the paint shop.

The car plant's own definitions:

- **Training failure.** A framing clamp gives out twelve minutes into each shift, so the first thing a new person sees is a repair.
- **Welding robots.**
  - The caps of every spot welding robot wear by the weld.
  - Tip dressing lowers the wear every ten bodies.
  - Past the warning level, the plant asks for a cap change, and some welds come out weak, more as the caps near their limit.
  - Inline measuring rejects most bodies with a weak weld.
- **Presses.**
  - The main drive bearing's vibration rises toward the ISO 20816-3 zone limits.
  - The draw die galls over time, and a quick die change lowers the galling.

The paint shop, the engine and drivetrain line and final assembly join as the car's parts list lands.

## Roles

Nine people are on the car plant's shift. `src/plant/sim/roles.ts` holds what each role may do and see. The People panel shows the same table.

| Role | Does | Sees |
| --- | --- | --- |
| Operator | Answers alarms, clears jams, pauses, resets and restarts stations | Floor, alarms, quality, figures |
| Team leader | Answers alarms, clears jams, sends a technician, approves a restart after a repair | Floor, alarms, work orders, quality, figures |
| Maintenance technician | Takes work orders, locks out, repairs, tests, takes their own lock off and resets | Floor, alarms, signals, work orders |
| Quality inspector | Releases work held for a test | Floor, alarms, quality, figures |
| Shift supervisor | Sends technicians, approves restarts | Every panel except drills |
| Plant engineer | Sets up drills | Every panel except people |
| Administrator | Manages people and settings, and runs no machine | Floor and people |

Anyone on the floor may open or close a guard, since anyone can open a door. The guard stops the cell.

An operator may act at any station. The areas a plant gives its operators only decide which simulated operator the crew sends to a step first.

A refusal names who to ask, such as "an operator may not approve a restart; ask a team leader or shift supervisor."

When the simulated crew is on, it plays every role except the one you act as. When it is off, nothing happens until someone at the screen takes the step.

## Checks

- Unit tests in `src/plant/sim/*.test.ts` cover the following:
  - the engine;
  - the repair loop and role limits;
  - safety cells;
  - quality;
  - a plant measured in litres.

  Run them with `npx vitest run src/plant`.
- The `plant` journey of the [design acceptance gate](design-acceptance-gate.md) (`e2e/journeys/plant.ts`) runs a shift in the browser. It covers:
  - the framing fault answered with the crew, while the cells before it block and the line after it starves;
  - a welding robot's wear warning, with its alarm, planned work order and signal;
  - a station's faceplate naming the part it makes, its process and its robots;
  - a drilled repair played in every role;
  - a robot cell's guard;
  - the quality inspector's rejects and the shift figures;
  - what an administrator may not do.
