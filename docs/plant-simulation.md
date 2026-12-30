# Plant simulation

MechaFlow can simulate a factory that makes what you design. A simulated shift shows four things:

- the stations, machines and robots that make the product;
- how each machine wears and fails, and what it shows before it does;
- the people who run, repair and release the work, each limited to what their role may do;
- the shift's figures.

Everything is simulated. No machine, sensor or person outside the browser is involved.

Open it from the 3D workspace header with **Plant simulation**, or go to `/?workspace=plant`. `&plant=<id>` picks a plant: `car`, the default, or `dish-soap`. The **Plants** list in the plant screen's header opens each plant, and **3D workspace** goes back.

## The screen

The screen has a guide strip across the top, the plant's drawing on the left, and the alarms and figures a role watches beside it.

- **Header.** It names the plant with what it makes, lists the plants with the open one marked, says it is a simulation, and picks who you act as. Each person has one [role](#roles), and the screen shows only that role's panels and controls.
- **Shift toolbar.**
  - Play or pause the clock.
  - Choose a speed: real time, 10 times, 1 minute a second or 5 minutes a second.
  - Turn the simulated crew on or off.
  - Restart the shift, from the same seed or from another one: a whole number from 1 to 999,999. Anything else is refused in words, and the shift keeps its seed. The button that restarts from a typed seed, and the refusal, hang under the seed field, so the toolbar keeps its row while a person types.
  - The clock shows the time of day and how far into the shift it is.
- **Plant levels.** On the station map, a bar under the toolbar names the level on screen. Picking a station on the map adds its shop and the station itself, which open its line and its cell when clicked, and, for a role that sees work orders, the station's work order. The open level is marked, and **Plant** goes back to the whole floor. A level opens at its top, and so does one that a pick on the shift timeline makes show another shop, cell or work order.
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
    - **Who takes each step**: the steps from report to restart left to right, each in the lane of the role that took it or usually takes it, the one under way lit, with who took each and when. In a window too narrow for every step it scrolls sideways under its lane names, bringing the step under way into view each time the work moves on. A team leader sends the technician and approves the restart; the technician arrives, locks out, repairs, takes the lock off and tests. A plant whose repairs ask for more checks adds the technician's proof of zero energy and the cause found after the lockout, and the operator's sign-off before the approval. A jam is the operator's: guard open, cleared, guard shut, reset and restarted.
    - **Steps**: each step in order with what it means and who took it, and the button for the person whose step it is. A step under way that nobody can take yet, as when another technician's lock is still on the cell, reads as waiting, with whose step it is then, instead of naming whose turn it is now.
    - **Before restart**: what the restart checks, each ticked once true: the repair done, every lock off, the slow-speed test run, the operator's sign-off where the plant asks for one, the guard closed, every work permit there closed where the plant has permits, and no other repair there untested.
    - **Locks on the cell**, whose they are and since when; **Cost of this stop**, the time the station has stood and the cycles that time would have run; and **Record**, every entry on the work order with its time and who made it.
- **Shift timeline**, under every drawing and level: the shift so far against its hours, shaded up to a blue line at now.
  - A lane per shop. A box marks each stop of one of its stations, from the status it stopped in to the one it ran again from, coloured as on the map and naming every status it went through. A dashed outline marks each time every station of the shop waited on its neighbours for 2 minutes or more, as the press shop had no room while the body shop was stopped.
  - **Repairs**, for a role that sees work orders: each work order from report to close, in parts shaded by the role that took the step each part leads up to, with the step under way outlined. A key under the lanes names each shade drawn.
  - **Alarms**, for a role that sees alarms: each alarm at its time, with its priority mark.
  - Marks that overlap in time take rows of their own. Picking a stop or an alarm picks its station, as a click on the map does. Picking a work order opens it at the repair level, an earlier one at a station that has had another since included.
- **Guide strip.** Three parts across the top, in view while the drawing scrolls:
  - **What this view is for**: what the open level shows and how to start. A plant with a process flow drawing is told how to read a machine's lamp; a plant with a station map alone, how to read a station. The part is as tall as its sentence, which a narrower window wraps onto more rows, so it shows whole with nothing to scroll.
  - **What is going on**: the time, one headline sentence on the state of the plant, then the details as sentences. Under the headline, the first sentence says how long the station it names has been in that state, and each other stopped station has a sentence of its own that says the same of it, in the same words: **just now** under a minute, then as in **for 4 min**. A stopped station's sentence gives the progress of the work order for the fault named with it. Once that fault is repaired and more than one work order is open there, the sentence starts with the work order it is about, as in **WO-0002:**. The part grows to show every line whole, up to half the window's height, so the drawing or map is shorter while several stations are stopped.
  - **Your next step**: the steps your role may take now, with **Run until something needs you**, which plays the shift until a new step appears; while steps already wait it reads **Run until something new needs you**, since it leaves them. A run is computed in parts of about 40 ms, and the screen answers clicks between them and redraws a few times a second, so a run over hours of the shift moves the clock and the drawing as it goes. While it runs, the button and the sentence above it give way to the time it started from and the time it has reached, a bar from the press to the shift's end, where it stops, and **Stop**, which ends it there. Taking a step, Play, restarting, or changing who you act as or the crew also stops a run first, so what you do happens at the moment the run reached. A run taken in parts stops at the same moment, with the same shift, as one taken in one go. A dispatch step offers one button per technician. A technician who is on a job sees the offer to take another greyed out, with the job that holds them. Last is the outcome of the last thing you did, or why it was refused. The part grows to show its steps, the run button and the outcome whole, up to half the window's height, so the drawing or map is shorter while several steps wait. Past that only the list of steps scrolls, so the heading, which counts the steps when there are two or more, the run button and the outcome stay in view; a step cut at either end of the list fades out rather than showing a sliver.
- **Process flow.** A plant that gives a process flow drawing opens on it. **Station map** beside it shows the floor map instead, and **Overview**, for the roles that see it, the plant overview described below.
  - Every machine with a data sheet is a symbol where the plant put it, drawn as the machine it is: a tank, a vessel, a pump, a filter, a conveyor, a robot, a label roll, a scale, a camera, a case and so on.
  - Each symbol carries a stack light with one lamp lit: red for stopped or faulted, blue for needs a person, amber for needs attention, green for running. A machine the simulation does not run has none lit. The symbol's name says the state in words, to a screen reader and on hover.
  - A machine keeps its green lamp in the gap between two units: three of its cycles, and a minute at most, counted from the end of a cycle.
  - A symbol is grey. Its outline takes colour only for red and blue, each with a badge, and for a maintenance warning, and is dashed while the machine waits for material or room.
  - A tank, a vessel or a utility's store fills in grey with its percentage. What is pumped in and not yet released shows lighter and dashed above it.
  - A line is dashed and darker while a station moves material along it, and runs while the clock plays. A station with phases moves a line only in the phase that takes from it.
  - A vessel making a batch names the batch and its phase by its tag.
  - The count where the line ends is the units that have left the plant.
  - Click or press Enter on a machine to open its data sheet.
  - The legend under the drawing says what the four lamps, a dashed outline, the two fills and a dashed line mean.
- **Batches.** Under the drawing, one card for each vessel the plant follows: the phase it has reached of how many, how far the batch is, and what it waits for. Between batches the card says why the vessel stands and which batch it made last.
- **Floor map.** Its heading names the shops or areas, and its key shows how each station state looks and, for a role that sees alarms, each alarm priority.
  - Each shop is a labelled area, and material flows left to right.
  - The map is at most six stations wide. Each area or shop is a block, and a plant with more than fit sets them out in bands, one under another. A line longer than a band runs on in the next band, named as continued, with a line drawn from the end of one to the start of the other. An area whose stations do not feed one another, such as a tank farm, is set out in rows of four.
  - Each station is a box. It names its state in words with an icon, as well as by colour, and shows its count of good and bad units.
  - A station with an active alarm carries its most urgent alarm's priority: 1 critical in a square, 2 high in a triangle, 3 medium in a diamond, 4 low in a circle.
  - The chip on each flow shows how full the buffer between two stations is. An amount too long for the gap sits above its line. A full queue is marked amber; a tank or a store standing full is not, since that is how it should stand.
  - Only flows between neighbours are lines. What a station takes from elsewhere on the map is a chip of its own, above or beside the station. Several are one chip that counts them, such as "11 feeds", and names each with its level when pointed at; the faceplate lists them too.
  - A tank that no neighbour draws from shows its level under the station that fills it.
  - Click or press Enter on a station to open its faceplate.
- **Waiting for someone else**, beside the drawing.
  - Steps that wait for another role or person, with who may take each.
  - An **Act as** button switches to that person. With the simulated crew on, the crew takes these steps after a realistic delay.
- **Alarms**, beside the drawing: the alarms raised in the last 10 minutes, the open count at each priority, then the list, highest priority first, each alarm with its priority mark and word, its state in words (unacknowledged, acknowledged, returned to normal and not acknowledged, shelved) and the response it asks for. An alarm is acknowledged here, or shelved with a reason and a number of minutes; while its shelve form is open, the alarm's priority, tag and message stay pinned at the top of the list as the list scrolls to the form. Shelved alarms are listed apart with who shelved them and until when. In a flood the list says so and folds away the alarms it holds back. EEMUA 191 and ISA-18.2 set their alarm rate targets per 10 minutes.
- **Shift so far**, beside the drawing, and hidden while the overview is open:
  - OEE in large type, with availability, performance and quality.
  - Units made against plan, units per hour and the mean repair time, over failures only: planned work and work done on a warning are no repairs.
  - Each shop's availability (each area's, in a plant drawn as a process flow), with how many of its stations are stopped or waiting written under it.
  - Where the time went, as ranked bars.
  - Downtime by cause, each cause with the station that lost most to it. Time spent starved or blocked is said in a sentence apart, since nothing is wrong at a station that waits.
- **Overview.** The shift on one page, for the shift supervisor and the plant engineer, in place of the drawing, with the shift figures beside it put away. It opens with one sentence on what it is for and one line on what needs attention, then a card for each thing a shift is run by:
  - **Output against plan**: the pieces the plant sells made against the plan by now, the units shipped, the product shipped by weight, and the batches held, released, reworked and rejected.
  - **Quality**, under it, for a plant that sells the units it finishes, such as cars: how many units left with a defect no check caught, the units made split in one bar into right first time, put right after a check caught a defect, and left with a defect, and the latest five that left with a defect, newest first, with their time and defects. The shift log keeps only its latest entries in view, so the card can name a unit that left with a defect after the log has stopped showing it, as long as it is among the latest five. A plant that ships pieces packed counts its quality in pieces in **OEE** instead, so it has no such card. Any unit that left with a defect is also counted in the line on what needs attention and in the handover.
  - **OEE**: the figure with its availability, performance and quality, each with what it was counted from, and the mean repair time.
  - **Downtime by cause** and **Downtime by machine**: every station's stopped time under its reason, and the stations stopped longest for reasons of their own, each a button that opens the station. Starved and blocked time is said apart.
  - **Open alarms**, **Open work orders** and **Spare parts**: the counts by priority and state, the orders with no technician or waiting for a part, and the parts nearest their reorder level with what is on order. Each has a button that brings its list or panel into view.
  - **Energy and water**: every meter the plant names, and electricity, since the shift began and for each tonne shipped.
  - **Handover**: what is left open for the next shift (locks, bypasses, holds, permits, pressed emergency stops, spills), then the latest of the shift log. The shift supervisor hands the shift over here with an optional note: `handOver` writes the output against plan, the OEE, any units that left with a defect no check caught, the open work orders and alarms and each thing left open into the shift log as a `handover` entry, and the card says when and by whom.

  A plant with no process flow drawing shows the overview beside its floor map for the same roles.
- **Panels**, under the alarms and figures. Picking a machine or a station brings them into view. Tabs your role may see:
  - **Machine**: the data sheet of the machine picked on the process flow. It has a drawing of the machine, its light, state and level now, the stations that run it, each with a button that opens it, and the sheet's nine parts, each fact with its source or the word estimate. A sheet that covers several machines opens as the one it was picked from.
  - **Station**: the faceplate. It shows:
    - what the station does, the part it makes, its process, and how many robots it has or, with none, the people or machines that run it;
    - its state and how long it has been in it, in the words the overview uses: **just now** under a minute, then as in **for 4 min**;
    - the parts of the product it makes and fits, with how each is made or joined;
    - its counts and the controls at its cell;
    - its safety cell and quality check;
    - each machine's make and model, linked to its data sheet, with its signals and failure modes. A signal's meter marks its warning, alarm and limit levels, names them in words, says when the reading falls toward trouble, and draws its last readings as a trend;
    - **Ask for help**, which lets a role that may do so call maintenance to a machine with what they saw, or hold the station's work for quality with a reason.
  - **Work orders**: each order's kind, or who called for it, its spare part and whether it is in the store, its stages from reported to restart approved, a sentence on who or what it waits for, and its history with who and when.
  - **Maintenance**: the condition readings past a level, with their trend; the planned tasks with what each has run since it was last done, against its interval; and the spare parts store with stock, reorder level and what is on order.
  - **Quality**: held stations, with test and release, and the latest rejects.
  - **People**: who is on the shift, and who may do what.
  - **Drills**: make a machine fail on purpose, or start a disturbance from outside the machines.
  - **Shift log**: everything done and refused, newest first, with its simulated time and who did it; it can show the alarms and stops alone.

The layout follows ISA-101 high-performance HMI practice:

- grey by default;
- colour kept for abnormal states;
- every state named in words and shapes, so colour is never the only signal.

## How a plant runs

The simulation is a discrete-event model in `src/plant/sim/`. It is seeded: one seed gives the same shift every time. The plant view opens on seed 7 and starts the shift again from any seed typed in the toolbar.

- **Plant layout.** A plant is areas, buffers, sources, stations and sinks.
  - A station takes units from its input buffers, works for its cycle time and puts the unit in its output buffer.
  - It is starved when an input is empty and blocked when its output is full.
  - A station may also start only into an empty output (`emptyFirst`), as a vessel that must be emptied before the next batch, or only once its output has room for all it makes (`roomFirst`), as a tanker that unloads only when the tank can take the whole load. While it waits for that with its material ready, it is blocked.
  - A station may send set amounts down other routes each cycle (`also`), such as a sample to the laboratory or rinse water to a drain.
  - A station may pass material on without making anything new of it (`output.moves`), so what it pumped keeps its name and its lot.
- **Units.** A unit is counted, such as a car body, or measured in litres, kilograms or kilowatt-hours. A piece cut from a measured unit keeps its name, so what is made from it names that batch as its lot. Heat and cooling, in kilowatt-hours, are energy a batch uses, not material it is made of, so they leave no lot on it. A buffer measured in kilograms may give its material's density, so its litres can be shown.
  - A counted unit a station makes one for one from another, such as a car from its painted body, keeps that unit's number. Units that become one another this way, from a floor panel to a finished car, are numbered in one sequence, together with those standing on the line when the shift begins, so no two units share a name.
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
  - `plantOverview` (`overview.ts`) gathers what the overview shows from those readings: output in the piece the plant sells (`product.piece`, with `perUnit` pieces to a unit giving the plan in pieces), the batches by status, stopped time by station, the alarm and work order counts, the store, the meters and what a shift leaves open. A plant names its meters (`meters`): each reads what was taken from a buffer, or what a buffer that only fills holds. The definition check refuses a meter on a buffer the plant does not have.
- **Utilities.** Compressed air, cooling and heat are buffers like any other, in litres or kilowatt-hours: a compressor, chiller or heater fills one and the stations that need it take from it, so a stopped utility starves them once its store is used up.
- **Wear signals.**
  - Each machine has signals that rise every cycle with noise, such as a bearing's vibration or a weld cap's face diameter.
  - A signal may rise by the running hour instead (`risePerHour`), and may fall toward trouble (`falls`), as a torque or a vacuum that is lost.
  - Crossing the warning level raises a low-priority alarm and a predictive work order, which waits its turn.
  - A signal may have an alarm level between its warning and its limit (`alarm`). Crossing it raises a second alarm and makes the work order urgent.
  - Reaching the limit sets off that signal's failure: a stop, or defects.
  - A repair that renews the part sets the signal back to its healthy value, and may give the new part its own pace of wear (`renewed`).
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

  A plant may ask for more checks (`repairChecks`): after the lock, the technician tries to start the machine to prove zero energy, and names the cause before repairing; after the test, an operator signs the machine back into their care before the restart is approved. Each step is refused before the one it rests on.

  Two technicians may each have a repair open at one station, but only one repairs at a time: a locked-out work order whose technician waits for the other repair says whose repair that is and when it is done. A repair's test runs under power, so it waits until every lock is off the station: a repaired work order whose own technician's lock is off says whose lock it waits for, and for which work order that lock is on. The restart waits until every repair there is tested, and signed off where the plant asks for it, every work permit there is closed and the guard is shut, and one approval closes them all: nobody is offered the approval before then, and a tested work order says which other repair's test or sign-off, which permit, or the guard it still waits for. A technician who has arrived for a planned repair keeps the station stopped through another repair's restart.

  A work order is urgent when its machine has stopped or its reading has passed its alarm level; the crew sends a technician to urgent work at once and to work that can wait after the plant's planning time (`crew.planned`). A failure mode may carry an ISO 14224 code and what the technician finds (`code`, `finding`).
- **Planned maintenance.** A machine may carry planned tasks with an interval in running hours or cycles (`tasks`). A task that reaches its interval raises a planned work order and no alarm; the machine stops as a planned stop while the task is done, and the count starts again. A task may be a calibration or a cleaning, which the downtime figures count apart.
- **Spare parts.** A plant may keep a store (`spares`): stock, a reorder level, an order quantity and a lead time. A repair or task that names a part takes one from the store when it starts, the store orders more at the reorder level, and a repair whose part is out waits until the order arrives.
- **Disturbances.** A plant may name what reaches it from outside its machines (`disturbances`), such as a voltage dip: each trips the running stations it reaches with an alarm apiece, nothing is broken, and an operator restarts each station. They come at random, and an engineer can drill one.
- **Safety cells.** Opening an interlocked guard stops the cell, at the stop category its definition gives.
  - The cell does not run again when the guard closes. It needs a reset at the cell, then a restart.
  - A reset never restarts.
- **Quality.**
  - A station makes a share of bad units even when healthy, and more once a wear failure sets in.
  - An inspection finds a bad unit with the probability its definition gives, and sends it to a reject buffer. It may name the defects it can find (`finds`), so a checkweigher finds a light bottle and not a crooked label; it then sees only those.
  - A rework station takes off the defects the check that rejected the unit found, and the unit goes back to be checked again. A paint repair sands out dirt but leaves a weak weld in the body.
  - A station can hold every unit until a quality inspector tests and releases it, such as a batch waiting on a lab test.
- **Alarms.** Alarms follow ISA-18.2: priority, acknowledgement, and clearing when the cause is gone.
  - An alarm is unacknowledged, acknowledged, returned to normal and not yet acknowledged, or shelved (`alarmState`). One that is acknowledged and has returned to normal leaves the list.
  - A role that answers alarms may shelve one with a reason and a time, after which it returns by itself. A plant's rules (`alarmRules`) give the longest time and the priorities that are never shelved.
  - More alarms than the rules allow in their window are a flood: while it lasts, low and medium alarms that are not about safety are held back, and they return when the rate has fallen.
- **Calling maintenance and holding work.** An operator or team leader may call maintenance to a machine with no alarm, which raises a work order that names them; an operator, team leader or quality inspector may hold a station's work with a reason until quality releases it.

**Figures** (`src/plant/sim/figures.ts`):

- **Availability.** The share of the shift in which the line was not down. The line is down while some station is stopped, by a fault, repair, lockout, safety stop, hold, pause or planned stop, and no station at the end of the line is working. A plant that counts pieces is read at the station that makes them, since its last station works only once a pallet. The simulation does not trace which stop holds the end up. Before any time has passed it reads 100%.
- **Performance.** Units made times the ideal cycle, divided by the time the line could run.
- **Quality.** The share of finished units made right the first time, with no defect and no rework.
- **OEE.** Availability times performance times quality. Quality is the units right first time over the units finished; a plant that sells pieces packed (`product.piece`, such as bottles on a pallet) counts it in pieces, so one faulty bottle spoils one bottle and not its pallet. A pack carries how many of the pieces packed into it were faulty (`badPieces`).
- **Shop availability.** The same rule for each shop on its own. A shop is down while one of its stations is stopped and none of its exits is working. An exit is a station whose output leaves the shop or the plant. A shop whose stations only wait on another shop is not down. A shop gets availability only, not performance or quality, because its exits make different parts.
- **Downtime by cause** (`downtimeByCause` in `figures.ts`, causes in `upkeep.ts`). Each station's stopped time by cause: breakdown, waiting for a technician, waiting for a spare part, planned maintenance, calibration, cleaning, minor stops, waiting for an operator, quality hold, safety stop, trip on a process limit, stopped by an operator, starved and blocked. A jam or a disturbance's trip counts as a minor stop for its first five minutes (`MINOR_STOP_SECONDS`) and as waiting for an operator after that; a trip on a station's own reading counts as a trip on a process limit until its restart. A work order still waiting for its technician stops nothing, so it never names a stop's cause. A repair's time is split by its work order's timeline. A wait for a buffer marked as a cleaning wait (`waitIs`) counts as cleaning.

### Adding a plant

A plant is a module in `src/plant/plants/` that exports a `PlantDefinition` and adds itself to `plants` in `src/plant/plants/index.ts`. `checkDefinition` names anything that cannot run, such as a flow into a buffer that does not exist.

A plant may give `machines`, a data sheet for each machine: its tag, its place in the plant, its purpose, capacity, materials, drive, instruments, interlocks, failure modes, maintenance tasks and hazards. `checkDefinition` refuses two sheets with one tag, a sheet in an area the plant does not have, a sheet with no place that does not say why, a place naming a station, equipment, buffer or source the plant does not have, a failure mode with limits that do not say what they rest on, a line (failure mode or planned task) that names none of the stations or equipment it could be on, and a line whose `on` names an id the plant does not have or one that is not among the sheet's own stations and equipment. A planned task counts only if a technician does it and its interval is in running hours or cycles. The screen does not show data sheets yet.

A plant may give `parts`, a route for each line of its product's parts list: where a made part's processes run, or which source delivers a bought part to the station that fits it. The engine moves units, not parts, so the routes only say which units carry each part. Each station a made part's route steps through names the `processes` it does, and `checkDefinition` refuses a step at a station that does not do its process, and a route the plant's flow cannot follow.

The layer names no product. A tank is a buffer measured in litres, so a plant that mixes and fills liquids uses the same engine as one that welds bodies.

Each figure in a definition carries its basis: a standard, a source, or a note that it is the model's own estimate.

A plant may carry a data sheet for each of its machines (`machines`): its purpose, capacity, materials of construction, drive, instruments, interlocks, failure modes, maintenance plan and hazards, each fact with its basis, and where the machine sits in the plant. `checkDefinition` refuses two sheets with one tag, a sheet in an area or at a place the plant does not have, a sheet with no place that does not say why, a failure reading whose limits do not say what they rest on, and a line placed on nothing or with an `on` outside the sheet's own hosts (see the list above). That every part of a sheet is filled and every sourced fact has its link is checked by the plant's own tests, as the dish soap plant's `machines.test.ts` does.

A plant may place its machines on a process flow drawing (`flowsheet`, typed in `src/plant/sim/flowsheet.ts`):

- **Symbols.** Each has a shape, a place and a size, the data sheet it opens, the stations that run it and the buffer whose level it shows. The 24 shapes (`FlowShape`) are named for what is drawn, such as `reel`, `scale` or `case-packed`, and not for one plant's machine; `machine` is a plain box for a machine none of them fits.
- **Pipes.** Each runs between two symbols through its points and names the movements it carries: a station taking from a buffer or sending into one.
- **Sections** frame the areas, **outlets** count what leaves the plant, and **batches** names the stations whose batch the screen follows.
- **The check.** `checkDefinition` refuses a drawing with any of these:
  - a data sheet or a station without a symbol;
  - a symbol that opens a data sheet the plant does not have, stands off the drawing, or names a station or buffer its data sheet does not place the machine in;
  - a pipe that ends at a symbol the drawing does not have, carries nothing, names a movement the station does not make, or runs between two symbols neither of which is that station or that buffer;
  - a section, an outlet or a followed batch that names something the plant does not have, or a followed station without phases.

The plant says only where things stand. What the drawing shows is read from the running simulation by `src/plant/sim/flow.ts`:

| Reading | Gives |
| --- | --- |
| `stackLight(sim, symbol)` | The one lamp a machine lights and its state in words. Where several stations run one machine it is the worst of theirs: red, blue, a maintenance warning, running, then waiting. A tank is amber when a station waits for more than it holds; a conveyor is green while it carries, amber when full and dark standing still. `warning` says whether an amber lamp is lit by a maintenance warning and not by a wait alone, which the screen outlines in amber where a wait is dashed. `LAMPS` is the stack's order, top to bottom |
| `contents(sim, symbol)` | What a tank holds, with what its own stations have in a cycle under way, and what other stations have on its way in, less their side routes |
| `flowing(sim, link)` and `carrying(sim, buffer)` | Whether a station moves material out of a buffer or into it now, and whether anything moves onto a buffer or off it |
| `waitsFor(sim, station)` | The buffers a starved station's next take is short of |
| `batchNow(sim, station)` | The batch a station with phases is making, its phase and place among the phases, the share of its working time done, what it waits for, and the batch it made last |

The readings rest on three things the engine gives: `planOf(station)`, the steps a station's phases run in; `short(sim, input)`, whether a buffer holds less than a take of it; and `StationRun.gapSince`, the time a station went from working to starved or blocked, kept while it waits, from which the light counts its gap.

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

Its material is balanced in kilograms from tankers to pallets: every kilogram that came in is in a tank, a bottle, a named loss route or on a pallet. Its 42 machine data sheets are typed data in `sheets/`, each placed on the station, tank or equipment it describes. Its process flow drawing (`flowsheet.ts`) places them as 63 symbols joined by 39 lines, from the tank farm to the pallets.

The plant runs a 12-hour shift from 06:00 with eight people. Its machines fail as their data sheets say (`failures.ts`): each sheet's failure modes run on the machine in the simulation, a mode of a kind that wears and whose sheet gives levels trends as a reading toward its warning, alarm and trip, jams are cleared by an operator, and the rest happen at random. The sheets' technician tasks by running hours or cycles fall due as planned work, repairs take parts from a store of nine spares, the electrical supply and the control system reach the plant as four disturbances, and a repair is proved, explained and signed back by the operator. [Failures, signals and repairs](dish-soap-plant.md#failures-signals-and-repairs) says how each is derived and which few readings are set to move within one shift. Its quality and safety ([quality](dish-soap-plant.md#quality-specification-and-checks), [safety](dish-soap-plant.md#safety)) run on the layer too: a batch is sampled, tested and released, reworked or rejected before the filler may have it, a chart watches the fill weight, a printed code traces to its batch and deliveries, and emergency stop zones, high-high trips, protective equipment, permits, bypasses and spill response need the person and the order the design gives. Its overview (`src/plant/sim/overview.ts`, drawn by `src/plant/view/Overview.tsx`) puts the shift on one page for the shift supervisor and the plant engineer, the two roles that read it: bottles made and shipped against the bottles planned by now, OEE with availability, performance and quality, the time lost by cause and by machine, the open alarms and work orders, the spare parts at or under their reorder level, electricity, mains water, water to the sewer and gas with each one's figure for a tonne shipped, and what the next shift takes over with the latest of the shift log.

## Roles

Seventeen people are on the car plant's shift: an operator for each shop or pair of shops, a team leader, four maintenance technicians, two quality inspectors, a shift supervisor, a plant engineer and an administrator. `src/plant/sim/roles.ts` holds what each role may do and see. The People panel shows the same table.

| Role | Does | Sees |
| --- | --- | --- |
| Operator | Answers and shelves alarms, clears jams, pauses, resets and restarts stations (after a supervisor's approval where a trip needs one), calls maintenance, holds work, signs a repaired machine off, presses an emergency stop, puts on protective equipment, cleans up a spill, asks for an interlock bypass, adjusts the process when the chart says so | Floor, alarms, quality, safety, figures |
| Team leader | As an operator, and sends a technician and approves a restart after a repair or a trip | Floor, alarms, work orders, quality, safety, figures |
| Maintenance technician | Takes work orders, locks out, proves zero energy, finds the cause, repairs, tests, takes their own lock off and resets, asks for a work permit or an interlock bypass and closes the permit, presses an emergency stop, puts on protective equipment | Floor, alarms, signals, work orders, maintenance, safety |
| Quality inspector | Holds work, draws a sample, enters the laboratory's results, and releases, reworks or rejects a held batch, presses an emergency stop, puts on protective equipment | Floor, alarms, quality, safety, figures |
| Shift supervisor | Answers and shelves alarms, sends technicians, approves restarts, including the restart after a trip, signs work permits and interlock bypasses and closes them, presses an emergency stop, puts on protective equipment, hands the shift over | Every panel except drills, and the overview |
| Plant engineer | Sets up drills, presses an emergency stop, puts on protective equipment | Every panel except people, and the overview |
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
  - alarm states, shelving and floods;
  - readings with an alarm level, planned tasks, spare parts, the repair's checks, disturbances and downtime by cause, on a lemonade plant with upkeep (`src/test/lemonadeUpkeep.ts`);
  - the crew's planning of urgent and waiting work;
  - safety cells;
  - quality, and what each inspection can see;
  - a plant measured in litres;
  - batches made in phases, a quality hold, utilities and the material balance;
  - unloading into a tank and material passed on with its name;
  - machine data sheets;
  - each shop's availability;
  - the overview: output against plan in pieces, stopped time by machine, the store, the meters and what a shift leaves open (`overview.test.ts`);
  - a process flow drawing: what the check refuses, and the stack light, level, moving line and batch readings on a lemonade plant (`src/test/lemonadePlant.ts`).
- `src/plant/plants/car/plant.test.ts` checks that every MF-1 part has a route and that a seeded shift through all nine shops makes cars near the plan; `overview.test.ts` beside it, that the overview lists every car that left with a defect no check caught as the shift log records it, and that the handover counts them.
- `src/plant/plants/dish-soap/*.test.ts` run the dish soap plant: its mass balance over a shift, the same seed giving the same run, a batch through its phases, bottles, cases and pallets counted, cleaning and utilities, every machine's data sheet, its failures, readings, planned work, spare parts and downtime by cause (`failures.test.ts`), a batch's sample, results, release, rework and rejection, the fill weight chart and a code traced to its batch (`assurance.test.ts`), its emergency stops, trips, permits, bypasses and spills (`safety.test.ts`), its overview's bottles against plan, lost time by machine, store and meters (`overview.test.ts`), its process flow drawing against the plant, and the plant screen as a person sees and uses it (`screen.test.tsx`).
- `src/plant/view/*.test.ts(x)` place both plants on the floor map, read what the map draws, what a station's panel says its inputs hold and its state line, with a state under a minute old said as just now, and read the process flow drawing, a machine's data sheet, the batches and the list of plants on the lemonade plant, the seed field, the alarm list, work orders, maintenance panel, shift log, downtime by cause and ask-for-help forms on the lemonade plant with upkeep (`Upkeep.test.tsx`), the overview's words, tables and buttons and the roles it is offered to (`Overview.test.tsx`), and the car plant's screen, which has no process flow, with the tabs each role sees, and one shop's line drawn on its own. `src/plant/view/levels.test.ts` covers the shop and cell levels: how a stop spreads along a line, a cell's groups with the failed or wearing one, its readings the most urgent first, and what an alarm there means, with what a stop costs each hour.

- A work order's sentence and stages are covered through one repair, through two at one station, with a tested repair's guard open, and at the dish soap plant, where a signed-off repair waits for a permit and for another repair's sign-off; so is which work order the overview's sentence is about at a station with two open (`words.test.ts`). `src/plant/view/relay.test.ts` covers the repair level: each step in the lane of whoever took it and when, the sign-offs before a restart, the checked steps of a plant that asks for them with the sign-off in the operator's lane, an open work permit holding the restart, the time a stop cost and none before the station stops, a jam given to the operator through to its restart, and which work order a station shows. `src/plant/view/RepairLevel.test.tsx` covers what the repair level says of the step under way: whose turn it is while someone works on it, and waiting while another technician's lock holds it. `src/plant/view/timeline.test.ts` covers the shift timeline: each stop from when it stopped to when it ran again with every status it went through, one that lasted no time included, a stop and its work order running to now, the waits of a whole shop and none shorter than 2 minutes, each work order in the steps it took, each alarm, and the lanes each role sees. `src/plant/view/ShiftTimeline.test.tsx` covers where each mark is drawn and for how long against the shift's hours, the line at now, marks that overlap in time taking rows of their own, and each stretch of a work order shaded by who took its step, a plant engineer or quality inspector included, with the key naming each shade.

  Run them all with `npx vitest run src/plant`.
- The `plant` journey of the [design acceptance gate](design-acceptance-gate.md) (`e2e/journeys/plant.ts`) runs a shift in the browser. It covers:
  - the guide strip, the map's key, and the alarm, OEE and output staying in view while the map scrolls, with the rest of the figures scrolling in their own column, and the screen keeping to a window 1,000 px wide with the next step whole and nothing to scroll under What this view is for;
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
  - a technician who comes to the screen just before the crew sends one, and keeps the job until they hand back;
  - the shift supervisor's next step after acknowledging an alarm, with the outcome, every technician to send and the run button whole in a 1,440 px and a 1,000 px window;
  - the shift supervisor's next step with six stations stopped at once, no taller than half a 1,440 px and a 1,000 px window, its list of steps scrolling to the last one while its heading, the run button and the map stay in view;
  - at the end of a fresh shift, the supervisor's overview counting the cars that left with a defect no check caught, its split of the cars made adding up to them, its newest such car as the shift log names it, and the handover counting them.
- The `soap-plant` journey (`e2e/journeys/soap-plant.ts`) walks the dish soap plant's whole workflow once, from the app's start screen, in one shift that is never restarted. Its eight steps are:
  - `plant.machines`: the way in, what the screen is for, and a machine's data sheet and station;
  - `plant.runs`: the shift played and paused;
  - `plant.signals`: the feed pump's bearing warning, its amber lamp and its alarm acknowledged;
  - `plant.repair`: the work order taken, the lockout, which the operator cannot undo or start through, zero energy, the cause, the repair, the lock off, the test, the sign-off and the approved restart;
  - `plant.soap-quality`: the first batch held, sampled, failed, reworked, sampled again and released;
  - `plant.safety`: the filler's guard opened, closed, reset and the machine restarted, none of which happens by itself;
  - `plant.roles`: the panels and drawings each role is offered;
  - `plant.overview`: the supervisor's overview with its figures, and the way from a card to its station and its panel.
- The `soap-plant-shift` journey, in the same file, runs a dish soap shift in the browser as the quality inspector, then as the operator, a technician, the supervisor and the engineer, restarting the shift between its parts. It covers:
  - the plant opening at `?workspace=plant&plant=dish-soap` on its process flow, every machine with a stack light, the words that say what the screen is for, and its 34 stations one click away;
  - the shift playing: the mixer and the reactor naming their batch and phase, levels and lines moving, and everything standing still once paused;
  - the first batch held for quality: the transfer's blue lamp, the feed pump in its planned repair, no line moving, the holding tanks' level and the filler out of soap;
  - the release, and the batch in the holding tanks, where it waits for the feed pump;
  - the bottles, cases and pallets counted at the next batch's hold;
  - a machine's data sheet with its drawing and its nine parts, and the control system's, which says why it has no state;
  - a seed that is no whole number refused with the toolbar keeping its one row, another seed running differently, and the first seed running as before;
  - the feed pump's bearing warning as the operator: a low alarm with the reading and its levels, an amber lamp, and the alarm shelved with a reason for an hour;
  - a jam at the labeller: a red lamp, the alarm acknowledged, the jam cleared at the guard, and a green lamp;
  - the pump's repair as a technician: the reading and its levels, the work order and its spare part, lockout, zero energy, the cause, the repair, the lock off, the test, the operator's sign-off, the approval, and the part reordered;
  - the operator calling maintenance to the mixer and holding its batch, the inspector releasing it, and the supervisor reading who called and the shift log;
  - a voltage dip drilled by the engineer, the alarm flood it raises, and the shift's downtime by cause at its end;
  - the tabs and forms each of those roles has and does not have;
  - the way in from the app's start screen through the list of plants, and back;
  - an address that names no plant opening the first plant, with no error reported.
- The car-plant video series (`e2e/video/shorts/car-plant-*.ts`, see [the walkthrough video](walkthrough-video.md#order-numbers-and-names)) runs as a test in `npm run video:check`: the shops walked on the floor map, one shop's line, the shift played, seven stations' cells with their parts, machines, failures, guards and quality, one fault taken from its alarm to an approved restart by the people whose roles allow each step, a wear warning planned into a work order and a jam cleared through the guard's interlocks, and a drill, a quality hold and its release, what the operator and the administrator may not do, and the shift handed over at its end, each check asserting the figures and states its words say.
