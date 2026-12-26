# Plant simulation

MechaFlow can simulate a factory that makes what you design. A simulated shift shows four things:

- the stations, machines and robots that make the product;
- how each machine wears and fails, and what it shows before it does;
- the people who run, repair and release the work, each limited to what their role may do;
- the shift's figures.

Everything is simulated. No machine, sensor or person outside the browser is involved.

Open it from the 3D workspace header with **Plant simulation**, or go to `/?workspace=plant`. `&plant=<id>` picks a plant: `car`, the default, or `dish-soap`. **3D workspace** goes back.

## The screen

The screen has an overview strip across the top, the floor map on the left, and the alarms and figures a role watches beside it.

- **Header.** It names the plant, says it is a simulation, and picks who you act as. Each person has one [role](#roles), and the screen shows only that role's panels and controls.
- **Shift toolbar.**
  - Play or pause the clock.
  - Choose a speed: real time, 10 times, 1 minute a second or 5 minutes a second.
  - Turn the simulated crew on or off.
  - Restart the shift.
  - The clock shows the time of day and how far into the shift it is.
- **Plant levels.** A bar under the toolbar names the level on screen. Picking a station on the map adds its shop and the station itself, which open its line and its cell when clicked, and, for a role that sees work orders, the station's work order. The open level is marked, and **Plant** goes back to the whole floor. A level opens at its top, and so does one that a pick on the shift timeline makes show another shop, cell or work order.
  - **Shop**: only that shop's stations, drawn no larger than full size, with the shop's availability for a role that sees figures. Under the line, a list says in words how a stop spreads:
    - which stations before it are blocked or still filling the buffers between;
    - which after it are starved or still working through what is already past it;
    - which wait on another shop;
    - for a stopped repair station, where its rejects queue and which check blocks once that queue is full.

    Clicking a station opens its cell, and the cell stays in view in a narrow window too.
  - **Cell**: the station drawn from above, with the shop's line under it.
    - The drawing shows the conveyor, the robots and people around the line, the machines on it, the unit inside, and the fence or enclosure, interlocked door, light curtain or area scanner. A lettered key names what has failed, a conveyor's drive included, and what is wearing.
    - **Readings**, for a role that sees signals: each wear reading against its normal band, warning level and limit, the most urgent first, with the most urgent one drawn over the shift so far and the time it first passed its warning level.
    - **Alarm response**, for a role that sees alarms: the station's most urgent open alarm, its likely cause, what happens if nobody acts, the response it asks for, and any step of yours there.
  - **Repair** (or **Jam** for a jam), for a team leader, maintenance technician, shift supervisor or plant engineer: the work order that stopped the station, else its oldest open one, else its latest, with the cell under it.
    - **Who takes each step**: the steps from report to restart left to right, each in the lane of the role that took it or usually takes it, the one under way lit, with who took each and when. In a window too narrow for every step it scrolls sideways under its lane names, bringing the step under way into view each time the work moves on. A team leader sends the technician and approves the restart; the technician arrives, locks out, repairs, takes the lock off and tests. A jam is the operator's: guard open, cleared, guard shut, reset and restarted.
    - **Steps**: each step in order with what it means and who took it, and the button for the person whose step it is. A step under way that nobody can take yet, as when another technician's lock is still on the cell, reads as waiting, with whose step it is then, instead of naming whose turn it is now.
    - **Before restart**: what the restart checks, each ticked once true: the repair done, every lock off, the slow-speed test run, the guard closed and no other repair there untested.
    - **Locks on the cell**, whose they are and since when; **Cost of this stop**, the time the station has stood and the cycles that time would have run; and **Record**, every entry on the work order with its time and who made it.
- **Shift timeline**, under every level: the shift so far against its hours, shaded up to a blue line at now.
  - A lane per shop. A box marks each stop of one of its stations, from the status it stopped in to the one it ran again from, coloured as on the map and naming every status it went through. A dashed outline marks each time every station of the shop waited on its neighbours for 2 minutes or more, as the press shop had no room while the body shop was stopped.
  - **Repairs**, for a role that sees work orders: each work order from report to close, in parts shaded by the role that took the step each part leads up to, with the step under way outlined. A key under the lanes names each shade drawn.
  - **Alarms**, for a role that sees alarms: each alarm at its time, with its priority mark.
  - Marks that overlap in time take rows of their own. Picking a stop or an alarm picks its station, as a click on the map does. Picking a work order opens it at the repair level, an earlier one at a station that has had another since included.
- **Overview strip.** Three parts across the top, in view while the map scrolls:
  - **What this view is for**: what the open level shows and how to start. The part is as tall as its sentence, which a narrower window wraps onto more rows, so it shows whole with nothing to scroll.
  - **What is going on**: the time, one headline sentence on the state of the plant, then the details as sentences. Under the headline, the first sentence says how long the station it names has been in that state, and each other stopped station has a sentence of its own that says the same of it, in the same words: **just now** under a minute, then as in **for 4 min**. A stopped station's sentence gives the progress of the work order for the fault named with it. Once that fault is repaired and more than one work order is open there, the sentence starts with the work order it is about, as in **WO-0002:**. The part grows to show every line whole, up to half the window's height, so the map is shorter while several stations are stopped.
  - **Your next step**: the steps your role may take now, with **Run until something needs you**, which plays the shift until a new step appears. A dispatch step offers one button per technician.
- **Floor map.** Its heading names the shops, and its key shows how each station state looks and, for a role that sees alarms, each alarm priority.
  - Each shop is a labelled area, and material flows left to right.
  - The map is at most six stations wide. A plant with more areas than fit sets them out in bands, one under another. A line longer than a band runs on in the next band, named as continued, with a line drawn from the end of one to the start of the other. An area whose stations do not feed one another, such as a tank farm, is set out in rows of four.
  - Each station is a box. It names its state in words with an icon, as well as by colour, and shows its count of good and bad units.
  - A station with an active alarm carries a red diamond.
  - The chip on each flow shows how full the buffer between two stations is. An amount too long for the gap sits above its line. A full queue is marked amber; a tank or a store standing full is not, since that is how it should stand.
  - Only flows between neighbours are lines. What a station takes from elsewhere on the map is a chip of its own, above or beside the station. Several are one chip that counts them, such as "11 feeds", and names each with its level when pointed at; the faceplate lists them too.
  - A tank that no neighbour draws from shows its level under the station that fills it.
  - Click or press Enter on a station to open its faceplate.
- **Waiting for someone else**, beside the map.
  - Steps that wait for another role or person, with who may take each.
  - An **Act as** button switches to that person. With the simulated crew on, the crew takes these steps after a realistic delay.
- **Alarms**, beside the map: the alarms raised in the last 10 minutes, the open count at each priority, then each alarm with its priority mark and word, its acknowledgement and the response it asks for. EEMUA 191 and ISA-18.2 set their alarm rate targets per 10 minutes.
- **Shift so far**, beside the map:
  - OEE in large type, with availability, performance and quality.
  - Units made against plan, units per hour and the mean repair time.
  - Each shop's availability, with how many of its stations are stopped or waiting written under it.
  - Where the time went, as ranked bars.
- **Panels**, under the alarms and figures. Picking a station brings them into view. Tabs your role may see:
  - **Station**: the faceplate. It shows:
    - what the station does, the part it makes, its process, and how many robots it has or, with none, the people or machines that run it;
    - its state and how long it has been in it, in the words the overview uses: **just now** under a minute, then as in **for 4 min**;
    - the parts of the product it makes and fits, with how each is made or joined;
    - its counts and the controls at its cell;
    - its safety cell and quality check;
    - each machine's make and model, linked to its data sheet, with its signals and failure modes.
  - **Work orders**: each repair's stages, from reported to restart approved, a sentence on who or what it waits for, and its history.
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
  - A station may also start only into an empty output (`emptyFirst`), as a vessel that must be emptied before the next batch, or only once its output has room for all it makes (`roomFirst`), as a tanker that unloads only when the tank can take the whole load. While it waits for that with its material ready, it is blocked.
  - A station may send set amounts down other routes each cycle (`also`), such as a sample to the laboratory or rinse water to a drain.
  - A station may pass material on without making anything new of it (`output.moves`), so what it pumped keeps its name and its lot.
- **Units.** A unit is counted, such as a car body, or measured in litres, kilograms or kilowatt-hours. A piece cut from a measured unit keeps its name, so what is made from it names that batch as its lot. A buffer measured in kilograms may give its material's density, so its litres can be shown.
- **Batches in phases.** A station may make its batch in phases in the ISA-88 sense (`phases`): charge, dose, transfer, react, mix, heat, cool, hold, sample, rinse or wash.
  - Each phase has its time and takes its own material when it starts, in equal steps where it doses.
  - A phase whose material is not there waits, taking nothing, with the batch in the vessel, and goes on when it arrives.
  - Each batch is kept as a record (`sim.batches`): when each phase started and ended, how long it waited and what it took.
  - `checkDefinition` refuses phases whose takes do not add up to the station's inputs, or whose times do not add up to its cycle.
- **Material balance.** A plant may name the measure its material is balanced in (`balance`), such as kilograms.
  - A counted unit then carries the material it holds (`content`), such as a bottle's fill, and may hold a number of pieces (`pieces`), such as a case of twelve.
  - `checkDefinition` refuses a station whose inputs and outputs do not balance.
  - `materialBalance` (`src/plant/sim/balance.ts`) gives what came in, what is held in buffers and stations, what left, and what is unaccounted for, which is zero.
  - `consumption` gives what each station took from each buffer, and the electricity each used from its drives' rating (`power`) and its working time.
- **Utilities.** Compressed air, cooling and heat are buffers like any other, in litres or kilowatt-hours: a compressor, chiller or heater fills one and the stations that need it take from it, so a stopped utility starves them once its store is used up.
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

  Two technicians may each have a repair open at one station, but only one repairs at a time: a locked-out work order whose technician waits for the other repair says whose repair that is and when it is done. A repair's test runs under power, so it waits until every lock is off the station: a repaired work order whose own technician's lock is off says whose lock it waits for, and for which work order that lock is on. The restart waits until every repair there is tested and the guard is shut, and one approval closes them all: a tested work order says which other repair's test, or the guard, it still waits for. A technician who has arrived for a planned repair keeps the station stopped through another repair's restart.
- **Safety cells.** Opening an interlocked guard stops the cell, at the stop category its definition gives.
  - The cell does not run again when the guard closes. It needs a reset at the cell, then a restart.
  - A reset never restarts.
- **Quality.**
  - A station makes a share of bad units even when healthy, and more once a wear failure sets in.
  - An inspection finds a bad unit with the probability its definition gives, and sends it to a reject buffer. It may name the defects it can find (`finds`), so a checkweigher finds a light bottle and not a crooked label.
  - A rework station takes the defects off. In the car plant, the reworked body is measured again.
  - A station can hold every unit until a quality inspector tests and releases it, such as a batch waiting on a lab test.
- **Alarms.** Alarms follow ISA-18.2: priority, acknowledgement, and clearing when the cause is gone.

**Figures** (`src/plant/sim/figures.ts`):

- **Availability.** The share of the shift in which the line was not down. The line is down while some station is stopped, by a fault, repair, lockout, safety stop, hold, pause or planned stop, and no station at the end of the line is working. The simulation does not trace which stop holds the end up. Before any time has passed it reads 100%.
- **Performance.** Units made times the ideal cycle, divided by the time the line could run.
- **Quality.** The share of finished units made right the first time, with no defect and no rework.
- **OEE.** Availability times performance times quality.
- **Shop availability.** The same rule for each shop on its own. A shop is down while one of its stations is stopped and none of its exits is working. An exit is a station whose output leaves the shop or the plant. A shop whose stations only wait on another shop is not down. A shop gets availability only, not performance or quality, because its exits make different parts.

### Adding a plant

A plant is a module in `src/plant/plants/` that exports a `PlantDefinition` and adds itself to `plants` in `src/plant/plants/index.ts`. `checkDefinition` names anything that cannot run, such as a flow into a buffer that does not exist.

A plant may give `machines`, a data sheet for each machine: its tag, its place in the plant, its purpose, capacity, materials, drive, instruments, interlocks, failure modes, maintenance tasks and hazards. `checkDefinition` refuses two sheets with one tag, a sheet in an area the plant does not have, a sheet with no place that does not say why, a place naming a station, equipment, buffer or source the plant does not have, and a failure mode with limits that do not say what they rest on. The screen does not show data sheets yet.

A plant may give `parts`, a route for each line of its product's parts list: where a made part's processes run, or which source delivers a bought part to the station that fits it. The engine moves units, not parts, so the routes only say which units carry each part. Each station a made part's route steps through names the `processes` it does, and `checkDefinition` refuses a step at a station that does not do its process, and a route the plant's flow cannot follow.

The layer names no product. A tank is a buffer measured in litres, so a plant that mixes and fills liquids uses the same engine as one that welds bodies.

Each figure in a definition carries its basis: a standard, a source, or a note that it is the model's own estimate.

A plant may carry a data sheet for each of its machines (`machines`): its purpose, capacity, materials of construction, drive, instruments, interlocks, failure modes, maintenance plan and hazards, each fact with its basis, and where the machine sits in the plant. `checkDefinition` refuses a sheet with a part left empty, a sourced fact without a link, or a place the plant does not have.

## Car plant

The car plant builds MechaFlow's MF-1 car (`src/plant/plants/car/`, one file a shop), from steel blanks, aluminium and iron melt and bought parts to a car driven to the yard. It has nine shops, 61 stations and 184 robots, and runs to a 60-second takt: 480 cars planned in an 8-hour shift.

| Shop | Makes | Stations | Robots |
| --- | --- | --- | --- |
| Press shop | Body panels on three servo tandem press lines, and hardened side inners on a hot stamping line | 4 | 18 |
| Body shop | The welded body: underbody, sides, framing, respot, hemmed and hung closures, inline measuring and rework | 7 | 58 |
| Paint shop | Pretreatment and electrocoat, sealing, the paint booth, the oven, a paint scan and a repair loop back to the booth | 6 | 28 |
| Foundry and forge | Die cast block, bedplate, covers and gearbox cases, cast heads and pistons, iron differential cases and knuckles, and forged crankshafts, rods and gear blanks | 9 | 18 |
| Machining shop | Lines of CNC machines that finish the castings and forgings; the crankshaft hardened, ground and balanced; the gears cut, case-hardened and ground | 8 | 5 |
| Engine and gearbox assembly | The head, the engine, a cold test for every engine with a repair bay, and the gearbox | 5 | 24 |
| Module shop | The welded subframe, arms and twist beam, the cockpit, the moulded and painted bumpers, and the powertrain module on a driverless carrier | 7 | 21 |
| General assembly | Trim, cockpit, glass, the marriage of body and powertrain, chassis, wheels, seats, the final line and the fluid fill | 9 | 11 |
| End of line | Software flash and key pairing, alignment and headlamp aim, a roller test, a water test, the final inspection and a repair bay | 6 | 1 |

**Parts.** Each of the 251 lines on the MF-1 parts list (`data/cars/mf1.json`) has a route in `routes.ts`, and the station faceplate lists the parts made and fitted there.

- The 38 parts the plant makes run through the processes the list names, in order, at the stations that do them. The crankshaft, for example, is forged, then machined, hardened, ground and balanced on the crankshaft line before the engine line fits it.
- The 213 bought parts arrive from their suppliers at the station that fits them, in rack sets in build order, and each fluid is pumped to the fill station's tank.
- `checkDefinition` refuses a route whose steps do not lead from one to the next and on to the yard, and a step at a station that does not do its process.
- The masses the paint shop and foundry take, and the fluids the fill station puts in, are the list's own, except fuel: the fill station puts in 6 L, enough to drive the car off the line and onto the trucks, not the list's full 50 L tank.

**Robots and machines.** Each is named by its make and model, with the ratings its maker publishes, and the faceplate links the page they come from. Examples are the FANUC R-2000iC/210F spot welding robots, the ABB IRB 6700 handling and hemming robots, the ABB IRB 5500 and Dürr EcoRP painting robots, the AIDA tandem press lines and the AVL cold test beds.

**Quality.**

- Each check finds only the defects its method can see. Inline measuring finds a body out of shape, a gap out of tolerance, a weak weld and a split panel, but its light cannot tell how hard the steel is. The paint scan finds dirt and runs but passes a weak weld, and the water test finds leaks and unsealed seams.
- A defect no check finds leaves with the car, and the shift's quality figure counts that car as not right first time.
- Fourteen kinds of defect have no check that finds them yet. They are laps in forgings, porosity, shrinkage and sand in the gearbox, head and iron castings, gearbox, differential and knuckle machining out of tolerance, thin electrocoat, porous arc welds and a pillar not fully hardened.
- All but the pillar come only from wear past its warning level. The hot stamping line also leaves about one pillar in 500 soft at random, so a shift can send out a car or two with a soft pillar.
- About seven bodies in a hundred go back to the booth to be painted again over a seeded shift, within the 5 to 10 percent NIST reports for good paint shops.

**Line rates.** The figures below are each published plant's own; where none was found, the definition marks its figure as an estimate.

| Figure | Source |
| --- | --- |
| A 60-second framing station, about 60 jobs an hour | [Comau Open RoboGate](https://www.comau.com/en/our-offer/systems/body-in-white-manufacturing/open-robogate/) |
| 60 to 80 jobs an hour for a roller hemming station | [ABB roller hemming](https://library.e.abb.com/public/a0f56f49c2ad5cd848257c760060048c/AMS_News_201210-1.pdf) |
| 5 to 10 percent of bodies repainted, 90 to 95 percent right first time | [NIST, paint processes from an automotive OEM perspective](https://www.nist.gov/document/nichols-paintmaterialsandprocessesfromanautomotiveoempersppdf) |
| 48-second engine assembly and machining cycles | [Toyota Deeside](https://www.themanufacturer.com/articles/sector-focus-automotive-toyota-deeside/), [Opel Kaiserslautern](https://library.e.abb.com/public/111a4a94a8cf0433c1256ef4004d6b80/24-31%20ENG%209903.pdf) |
| Robots for the cockpit, glass, adhesive, seats and front end in final assembly | [Hyundai Alabama](https://wardsauto.com/hyundai/hyundai-boosts-fortunes-of-alabama-capital) |

**Training failure.** A framing clamp gives out twelve minutes into each shift, so the first thing a new person sees is a repair.

**Wear.**

- The caps of every spot welding robot wear by the weld. Tip dressing every ten bodies lowers the wear, and past the warning level some welds come out weak.
- Cutting tools wear part by part, and past most of their life the bores they cut drift.
- Dies heat and gall, contact tips wear, paint bells foul, electrocoat baths drift and nutrunners drift out of calibration.
- Each raises its warning while the machine still runs.
- The press line's main drive bearing vibration rises toward the ISO 20816-3 zone limits.

## Dish soap plant

The second plant makes hand dishwashing liquid (`src/plant/plants/dish-soap/`). [Dish soap plant](dish-soap-plant.md) is its design: recipe, mass balance, machines, limits and sources.

| Area | Stations | What happens |
| --- | --- | --- |
| Receiving and storage | Four tanker unloading routes, four drum emptying routes, the brine dissolver | 24 t tanker loads and drums go into bulk and day tanks when there is room; salt is dissolved to 25% brine |
| Purified water | The water treatment train, the purified water loop | Mains water is filtered, softened and passed through reverse osmosis, whose reject goes to the sewer |
| Processing | The premix reactor, the main mixer, the transfer to holding, the feed to the filler | A 3,518 kg premix is neutralised under cooling, a 10,000 kg batch is blended in ten phases, pumped through the filter and deaerator into a holding tank, held until quality releases it, and fed to the filler |
| Packaging line L-401 | Thirteen stations from the bottle unscrambler to the pallet labeller, and the rework bench | 0.52 kg into each bottle at 120 a minute, twelve bottles to a case, 108 cases to a pallet |
| Cleaning | The clean-in-place skid | Cleans the mixer after each batch in five steps and hands it back cleaned |
| Wastewater | The wastewater plant | Takes the rinse water and sends it to the sewer |
| Utilities | The air compressor, the glycol chiller, the hot water generator | Supply the air, cooling and heat the stations draw |

Its material is balanced in kilograms from tankers to pallets: every kilogram that came in is in a tank, a bottle, a named loss route or on a pallet. Its 42 machine data sheets are typed data in `sheets/`, each placed on the station, tank or equipment it describes.

The plant runs a 12-hour shift from 06:00 with eight people. Its machines do not fail yet: failure modes, wear signals, safety cells and the plant's own figures come with its next steps.

## Roles

Seventeen people are on the car plant's shift: an operator for each shop or pair of shops, a team leader, four maintenance technicians, two quality inspectors, a shift supervisor, a plant engineer and an administrator. `src/plant/sim/roles.ts` holds what each role may do and see. The People panel shows the same table.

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

The crew takes a step only while it is still open and still the crew's. If you switch to a role that may take a step the crew had already planned, the step waits for you, as it would had you acted as that role from the start. If you switch back before it comes due, the crew takes it as planned only when it was planned for someone whose role you did not take; a step planned for your new role was dropped at the switch, and the crew plans it again. The crew also plans again a step that came due while it waited for you. If you take a step the crew had planned, the crew drops it when it comes due, and the shift's log, which keeps every action and refusal, gets no refusal for it.

## Checks

- Unit tests in `src/plant/sim/*.test.ts` cover the following:
  - the engine;
  - the repair loop and role limits;
  - safety cells;
  - quality, and what each inspection can see;
  - each shop's availability;
  - a plant measured in litres;
  - batches made in phases, a quality hold, utilities and the material balance;
  - unloading into a tank and material passed on with its name;
  - machine data sheets.

  `src/plant/plants/car/plant.test.ts` checks that every MF-1 part has a route and that a seeded shift through all nine shops makes cars near the plan. `src/plant/view/*.test.ts*` cover the floor map's layout and alarm priority marks, one shop's line drawn on its own, the overview's words, which work order its sentence is about at a station with two open, a work order's sentence and stages through one repair, through two at one station and with a tested repair's guard open, and the station panel. `src/plant/view/levels.test.ts` covers the shop and cell levels: how a stop spreads along a line, a cell's groups with the failed or wearing one, its readings the most urgent first, and what an alarm there means, with what a stop costs each hour. `src/plant/view/relay.test.ts` covers the repair level: each step in the lane of whoever took it and when, the sign-offs before a restart, the time a stop cost and none before the station stops, a jam given to the operator through to its restart, and which work order a station shows. `src/plant/view/RepairLevel.test.tsx` covers what the repair level says of the step under way: whose turn it is while someone works on it, and waiting while another technician's lock holds it. `src/plant/view/timeline.test.ts` covers the shift timeline: each stop from when it stopped to when it ran again with every status it went through, one that lasted no time included, a stop and its work order running to now, the waits of a whole shop and none shorter than 2 minutes, each work order in the steps it took, each alarm, and the lanes each role sees. `src/plant/view/ShiftTimeline.test.tsx` covers where each mark is drawn and for how long against the shift's hours, the line at now, marks that overlap in time taking rows of their own, and each stretch of a work order shaded by who took its step, a plant engineer or quality inspector included, with the key naming each shade.
- `src/plant/plants/dish-soap/*.test.ts` run the dish soap plant: its mass balance over a shift, the same seed giving the same run, a batch through its phases, bottles, cases and pallets counted, cleaning and utilities, and every machine's data sheet.
- `src/plant/view/*.test.ts(x)` place both plants on the floor map, read what the map draws and what a station's panel says its inputs hold.

  Run them all with `npx vitest run src/plant`.
- The `plant` journey of the [design acceptance gate](design-acceptance-gate.md) (`e2e/journeys/plant.ts`) runs a shift in the browser. It covers:
  - the overview strip, the map's key, and the alarm, OEE and output staying in view while the map scrolls, with the rest of the figures scrolling in their own column, and the screen keeping to a window 1,000 px wide with the next step whole and nothing to scroll under What this view is for;
  - the framing fault answered with the crew, while the cells before it block and the line after it starves, with its priority on the map and its shop's stopped station written under the shop's bar;
  - a welding robot's wear warning, with its alarm, planned work order and signal;
  - a station from every shop on the floor map;
  - the body shop's line and the framing cell opened from the map, with the spread words, the cell drawing, its readings and the alarm response, as the operator, the plant engineer and the administrator, who sees no readings, alarm, step or availability;
  - a station's faceplate naming the parts it makes and fits, its process, and its robots with their makes and models;
  - a drilled repair played in every role;
  - a drilled repair taken step by step from its repair level by each person in turn, with each step lit in its taker's lane and the step under way kept in view in a narrow window, the sign-offs and the record, and no repair level for the operator or the administrator;
  - the shift timeline's lanes, a stop and an alarm picked from it, two repairs at one station each opened from it at the top of its level, and the lanes the operator and the administrator see;
  - a robot cell's guard;
  - the quality inspector's rejects and the shift figures, with each shop's availability;
  - one station repaired by two technicians in turn, in the list of work orders and on its repair level: the second repair's work order waiting for the first repair under way, then the first waiting for the other technician's lock once its own is off, and for the other repair's test once its own is tested, with the overview giving the progress of the work order for the fault it names, with every line whole beside another station's stop in a 1,440 px and a 1,000 px window and a state under a minute old said as just now there and in the station's panel, then naming its work order once that fault is repaired;
  - what an administrator may not do;
  - a technician who comes to the screen just before the crew sends one, and keeps the job until they hand back.
- The `soap-plant` journey (`e2e/journeys/soap-plant.ts`) runs a dish soap shift in the browser as the quality inspector. It covers:
  - the plant opening at `?workspace=plant&plant=dish-soap` with its stations;
  - the first batch held for quality, with the holding tanks' level and the filler out of soap;
  - the release, and the batch in the holding tanks;
  - the bottles, cases and pallets counted at the next batch's hold;
  - an address that names no plant opening the first plant, with no error reported.
