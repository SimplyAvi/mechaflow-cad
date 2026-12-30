# The MF-1 car

MF-1 is a car designed in full in MechaFlow: a five-seat, five-door compact hatchback with a transverse 1.6 liter four-cylinder gasoline engine, the MF16, a six-speed manual gearbox and front-wheel drive. **It is a simulated design.** No part of it has been made, bought or tested, and every figure is a design figure or an estimate.

It is the car the [screening analyses](analyses.md) of a car design can be held against, and the car a plant planner builds from: its whole parts list is one file, [`data/cars/mf1.json`](../data/cars/mf1.json). The published figures it is checked against, with their sources and where sources disagree, are in [MF-1 car figures](car-figures.md).

## In the app

Start a combustion car with **New design**, then choose **Analyze**, **Car lab**. The car lab opens as a document tab of its own, **Car lab**, beside the design's, and fills the workspace with six numbered steps down the left. The design's tab brings the design back and keeps the lab as it was, at its step and view with its search, picked part and ticks; the drive's clock stands still while the lab is hidden. **Car lab** brings back the same tab, and the tab's × closes the lab, which starts afresh the next time. Each step says what it is for and what is going on, gives a short **Try this** list with the figures to expect, and ends with **Back** and a **Next** button that names the next step. Each **Try this** item ticks itself once what it asks is done, such as a slider moved to the figure it names, and not before. The [car lab videos](walkthrough-video.md#order-numbers-and-names), numbered 01 to 06, walk each step's items in turn. Any step can be opened from the left at any time, and a step gets a tick once its **Done when** is met. Under the steps is a small see-through model of the car that lights the system of the part picked in the parts list; in a window too narrow for the steps to stand beside the page it is shown on the first step only.

While the lab's tab is shown the ribbon has one tab, **Car lab**: **Steps** hides and shows the step rail and the model under it, **Restart** starts the lab afresh at step 1 with nothing ticked, **Parts CSV** and **Parts JSON** download the parts list as the first step's buttons do, and **Decisions** opens the first step at its design decisions. The status bar says which step of the six is open, how many steps are done, how many of the step's **Try this** items are done, that every figure is simulated and the design's name and version; on the steps after the first it also counts the engine's speeds simulated until the simulation is in. The design's notices and save state come back with its tab: the lab's progress is not saved with the design.

1. **The car and its parts**: the car's key figures, every design decision with why and what else was weighed, and the parts list: the totals, **Download CSV** and **Download JSON**, and every line in one of two views. **Structured** has a row for each system with its lines, pieces and mass, which opens to that system's parts by assembly; **Flattened** has every line in one table, sorted by pressing a column's name. **Find a part, number or material** narrows both, and a part pressed in either is picked: its row is marked and the model under the steps lights its system. Done when a system has been opened and a part picked.
2. **Engine**: three views, each a tab under the step's name, which **Back** and **Next** also walk in order.
   - **Design sheet**: the engine's design figures and what follows from them. The valve timing diagram has a slider for each cam phaser, so moving the cams shows the valve overlap change.
   - **Cycle**: one cylinder through its four strokes at the speed and load two sliders set: cylinder pressure against crank angle with the valves' open spans, the same cycle as pressure against volume, what the cycle gives, its mean effective pressures, and where the fuel's energy goes.
   - **Curves and efficiency map**: torque and power with the throttle wide open from idle to the redline, with the peaks beside their targets, and the fuel used for each kWh at every speed and torque, with an operating point to drag.

   Every chart can be read with a slider as well as the pointer, has its figures as text or a table beside it, and says its figures are simulated. Done when the operating point is brought into the best-efficiency island of the map.
3. **Drag and top speed**: two cards.
   - **Drag build-up**: the drag coefficient built up from the body's shape, a bar for each of nine features adding up to the car's, beside the car from the side, to scale. Pointing at a bar lights its part of the car and pointing at the car lights its bar. The tip of the roof spoiler can be dragged up to tilt it, which changes the rear end's share, the drag coefficient, and the top speed in the card below. Under its slider the card says the spoiler's effect is an estimate and names the study it comes from. Beside it are the drag area, the air's drag at 120 km/h and the power it takes, and the built-up coefficient beside its target.
   - **Power in each gear**: the power at the wheels in each of the six gears against road speed, with the power the road takes. Where a gear's curve crosses the road's the car goes no faster in that gear; a gear that reaches the redline first stops there. The peak of the 6th gear's curve can be dragged along the chart to regear it. Beside it are the top speed and its gear, the 6th gear's own top speed, the engine speed at 100 and 120 km/h in 6th and the time from rest to 100 km/h. In US units those read at 60 and 75 mph and to 60 mph, each worked out for that speed. Under them the card names what the figures stand on: the driver and the car's mass, the share of the engine's power that reaches the road, the air, the final drive and the driven wheels, and the tires' rolling radius and rolling resistance.

   The spoiler and the 6th gear each have a slider, and each card has its figures as a table. The second card waits for the engine's simulation and shows its progress until then. Done when 6th is regeared and its top speed read.
4. **Fuel on drive cycles**: the car as designed driven over three standard cycles a second at a time, each chosen with a button: the WLTC for class 3b cars, and the EPA city (UDDS) and highway (HWFET) cycles. For the cycle chosen it shows the fuel use, in L/100 km with mpg under it, the carbon dioxide, the range on a full tank and the fuel the cycle took.
   - **Speed and fuel over the cycle**: the speed to drive at each second, with the WLTC's four phases marked, over the fuel the engine burns each second. Dragging along the chart or moving its slider reads any second: its speed, phase, gear, engine speed, torque, fuel flow and the fuel used so far.
   - **Where the cycle runs the engine**: the efficiency map of the Engine step with a dot for each second the engine drives the wheels, and the second being read lit among them. Pointing at a dot reads its second, a dot beside the dashed line too: a press there moves the line only once it drags. The dashed line is the engine speed the car shifts up from; dragging it, or moving its slider, from the least the rule allows up to 3,000 rpm drives every cycle again, and the dots move to higher engine speeds. Under it are how long the engine pulls, how long the fuel is cut off, the share of the fuel burned idling and the engine's efficiency over the cycle, with the time and fuel in each gear as a table.

   Under the cards the three cycles are side by side with the EPA's combined figure, and the WLTC's phases each have their own figures. The cycle's fuel figures and both tables are marked simulated, as the cards are. Wherever a table has less than 736 px, in a phone's window, an iPad's held upright or any window up to about 1,020 px wide, each of its rows is a block of its own with each figure under its column's name, so nothing scrolls sideways; wider windows show the columns. The speed traces are there at once; the fuel waits for the engine's simulation and shows its progress until then. Done when all three cycles are driven.
5. **Drive it**: the driver's seat. The drive starts at 100 km/h in 6th with cruise control holding it, and the clock runs in real time.
   - **Instrument cluster**: a rev counter and a speedometer, and between them the speed, cruise control's set speed (**Cruise 100** while it holds 100 km/h, **Set 100** once the brake, the clutch or **CANCEL** lets go), the gear, the engine speed, the fuel used now, the coolant's temperature and the fuel left. Under them is one message at a time, the most urgent, and the warning lights the drive can turn on, each saying whether it is on, flashing or off, with Cruise.
   - **Controls**: the clutch, brake and accelerator pedals and the gear lever in its gate, each dragged with the pointer or moved with the arrow keys; a pedal stays where it is left. Beside them are **Start engine**, the cruise control buttons **CRUISE**, **SET −**, **RES +** and **CANCEL**, **Run WLTC automatically**, **Stop and reset**, and the clock: Paused, Real time, 10× or 60×. A control the car does not take says why under them, such as the lever refusing a gear with the clutch up. While the engine runs, Start engine reads **Engine running** and is dimmed, as Run WLTC automatically is while the automatic run drives; pressed from the keyboard, each keeps the focus, marked unavailable to a screen reader, so Tab goes on from there.
   - **Inject a fault**: overheating (P0217), low oil pressure (P0524), a misfire in cylinder 3 (P0303) or a failed accelerator pedal sensor (P2138). Pressed again, it repairs the fault.
   - **What the engine controller did**: the newest ten things the controller did, by the drive's clock, each with why, and the trouble codes it stored.

   Under the cards are the driver controls and each warning light with what it means, what the driver does and the parts that turn it on. Wherever the table has less than 736 px, in a phone's window, an iPad's held upright or any window up to about 1,020 px wide, each light is a block of its own with each of those under its column's name, so nothing scrolls sideways; wider windows show the four columns. The cluster waits for the engine's simulation and shows its progress until then. Done when the driver has taken over once and seen a warning light.
6. **Service**: the car as a technician sees it. The scan tool reads the drive of the Drive it step, which goes on while this step is open, and the service points are listed under its cards.
   - **Trouble codes**: whether the check engine light is on, flashing or off and how many codes are stored, then each code with its title, when it was stored, its likely cause and an **Install a new** button for the part that repairs it. **Clear codes** erases every code and the freeze frame and turns the check engine light off, and says whether each code will come back. Under them is the **freeze frame**: the engine speed, vehicle speed, coolant temperature and calculated load the moment the first code was stored.
   - **Live data**: the drive's clock, and the engine controller's signals as a scan tool reads them: engine speed, vehicle speed, coolant temperature, calculated load, fuel rate and tank level by their SAE J1979 parameter IDs, and the maker's own oil pressure, the volts of the two accelerator pedal sensors, cylinder 3's misfire count and the cooling fan.
   - **Maintenance schedule**: each line of the schedule in words, with the points it falls due at against the odometer up to 240,000 km, filled where a part is replaced and hollow where it is inspected. Dragging the odometer line across the chart, or moving its slider, reads the next visit, how far off it is, what it replaces and inspects, and the visit after.

   The codes and the live data wait for the engine's simulation and show its progress until then; the schedule is there at once. Done when a broken part has been replaced and its code cleared.

Its code is in `src/car/`: `design.ts` reads the file and works out what follows from it, `partsFile.ts` writes the downloads, `partsView.ts` searches, sorts and groups the list's lines, `PartsViews.tsx` draws the parts list, `modelSketch.ts` places each system in a model of the car, `ModelView.tsx` draws that model under the steps, `engineSim.ts` simulates the engine, `engineStore.ts` runs that simulation in short slices so the page keeps answering, `EngineViews.tsx` draws the Cycle and Curves views, `roadSim.ts` builds up the drag and takes the car down the road, `RoadViews.tsx` draws the Drag and top speed step, `outline.ts` is the car's side outline that step and the model share, `cycleSim.ts` drives the car over the drive cycles in [`data/cars/drive-cycles.json`](../data/cars/drive-cycles.json), `CycleViews.tsx` draws the Fuel on drive cycles step, `driveSim.ts` drives the car from the driver's seat, `DriveViews.tsx` draws the Drive it step, `maintenance.ts` works out when the schedule calls the car in, `ServiceViews.tsx` draws the Service step, `MapField.tsx` draws the efficiency map both the Engine step and the fuel step stand on, `charts.tsx` holds what the charts share, `tryThis.ts` names the **Try this** items that tick themselves and `CarLab.tsx` is the page.

### The lab's tab, ribbon and status line

The lab's tab, its ribbon tab and its status line follow a preview that was approved before they were built. Where that preview turned out wrong:

- **It kept the design's ribbon tabs beside Car lab.** Here the lab's tab shows the Car lab ribbon tab alone and no document bar, since the design's commands act on a model the lab covers. The design's tab brings them back.
- **Its ribbon had Show in 3D and Lab report.** The MF-1 is a parts list, not a model in the design's viewport, so there is nothing there to show; the model under the steps lights a picked part's system instead. No lab report is written: the downloads hold the list, and the figures are on the lab's pages.
- **Its status line said the lab's progress was saved with the project.** It is not: the steps done and the ticks last while the lab's tab is open, and the design's save state waits for the design's tab.
- **Its status line named the Engine step's view as well.** Here it names the step alone, so the step, the steps done and the Try this count fit whole in a window from 761 px wide. In a narrower window the line wraps and keeps just the step and the Try this count.
- **Some of its Try this items only asked to read a figure.** Reading cannot tick, so each such figure moved into the step's own words or into an item that asks for something to be done.

## The car

| | |
| --- | --- |
| Body | Five-door hatchback, five seats, welded steel shell with press-hardened boron steel pillars and sills |
| Size | 4300 mm long, 1790 mm wide, 1450 mm high, 2640 mm wheelbase, 880 mm from the nose to the front wheels' center |
| Drag | Drag coefficient 0.304 built up from the body's shape, against a target of 0.29, on a frontal area of 2.21 m²: a drag area of 0.67 m² |
| Roof spoiler | In line with the roof, where a study of a simplified hatchback found the least drag |
| Mass | 1171 kg curb mass with a full tank, against a 1250 kg budget, 61 percent on the front wheels, its center taken to be 550 mm above the road |
| Tires | 205/55 R16 91V, rolling resistance 0.007 (class B on the EU label), 310 mm rolling radius, and a sealant kit instead of a spare |
| Brakes | Ventilated 280 mm front discs, solid 272 mm rear discs, ABS and stability control, electric parking brake |
| Gearbox | Six-speed manual transaxle: 3.77, 2.05, 1.37, 1.04, 0.84, 0.69, reverse 3.70, final drive 4.06 |

## The engine

The MF16 is a four-stroke, naturally aspirated, port-injected inline four. What follows from its geometry is worked out by `engineGeometry` in `src/car/design.ts`, never stored:

| | Design | Follows from it |
| --- | --- | --- |
| Bore and stroke | 79.0 mm by 81.5 mm, four cylinders | 1598 cc; stroke 1.03 times the bore |
| Connecting rod | 131 mm | 3.2 times the 40.75 mm crank throw |
| Compression | 11.5 to 1 | 38.0 cc left above each piston at top dead center |
| Valves | Four a cylinder, 30.0 mm intake, 25.0 mm exhaust, lifts of 9.0 and 8.5 mm, two overhead camshafts on a silent chain | |
| Valve timing at rest | Intake opens 5° before top center and closes 55° after bottom center; exhaust opens 45° before bottom center and closes 5° after top center | 240° intake and 230° exhaust, 10° overlap; phasers advance the intake up to 50° and retard the exhaust up to 40° |
| Intake runners | One a cylinder, 600 mm long and 35 mm across | |
| Speeds | Idle 750 rpm, redline 6500 rpm, fuel cut 6700 rpm | 17.7 m/s mean piston speed at the redline |
| Firing order | 1-3-4-2 | |
| Fuel | E10 gasoline, RON 95 (EN 228): lower heating value 41.3 MJ/kg, 0.745 kg/L, 14.1 parts of air to one of fuel, 82.9 % carbon by mass | 2263 g of carbon dioxide from each liter burned |

The exhaust manifold is cast into the head, the throttle is electronic with a 52 mm bore, and a close-coupled three-way catalyst has an oxygen sensor before and after it.

No figure in the file says what the engine delivers. Power, torque and efficiency come from simulating it; the file holds only the targets it was laid out to reach (`engine.targets`), which the app shows beside the simulated figures. How the targets were set is under [comparable engines](car-figures.md#comparable-engines) in MF-1 car figures.

## The engine, simulated

`simulateCycle` in `src/car/engineSim.ts` follows one cylinder through its four strokes a degree of crank at a time, cycle after cycle until one repeats the one before, and reads torque, power, fuel flow and efficiency from that cycle. The cylinder is one well-mixed zone. Gas flows through the valves as through an orifice, the air in each intake runner has mass and keeps coming after the piston turns, the charge burns along a Wiebe curve, heat goes to the walls by Woschni's correlation, friction follows the Chen-Flynn form, and the spark is held back from its best timing until the end gas no longer ignites by itself before the burn's pressure peaks. Each constant and its source is under [engine model coefficients](car-figures.md#engine-model-coefficients).

**These are simulated figures. No engine was run.**

| | Simulated | Target it was laid out to |
| --- | --- | --- |
| Peak torque | 154 N·m at 4750 rpm, a mean effective pressure of 12.1 bar | 155 N·m near 4000 rpm |
| Peak power | 90.0 kW at 6250 rpm | 88 kW near 6000 rpm |
| Best brake efficiency | 35.1 % at 2500 rpm with the throttle wide open, 135 N·m, 248 g/kWh | 36 % |
| Steady cruising, 2000 rpm and 50 N·m | 28.2 %, 309 g/kWh, 4.3 L/h | |
| Torque from 2000 to 6500 rpm | 130 N·m or more, 84 % of the peak | |
| Idle speed, throttle wide open | 84 N·m at 750 rpm | |

The map (`simulateMap`) is the engine at every 250 rpm from idle to the redline, with the throttle wide open and at five part throttles: 144 operating points, each simulated until its cycle repeats. At idle speed a slightly closed throttle makes more torque than a wide-open one, because the knock limit holds the spark back furthest with the throttle wide open; there the last part throttle is the one where torque reaches full load. Between the points `readMap` reads in straight lines. Held against a cycle simulated at the same speed and torque, that is within 1 % from 1250 rpm up and within 2 % at 750 and 1000 rpm; between those two speeds at full load, where the knock limit moves the spark most, it is within 4 %.

Where the first figures and the preview of this step turned out wrong:

- **The torque peak is 750 rpm higher than its target and the power peak 250 rpm higher.** The 600 mm intake runners fill the cylinders best near 4750 rpm, where the air filling reaches 109 %.
- **The best efficiency is on the full-load line, at 2000 to 3500 rpm, not at mid load near 3000 rpm.** The mixture is never enriched, so nothing costs fuel at full throttle, and friction and pumping are the smallest share of the work there. It is 35.1 %, not the 36 % aimed at.
- **The knock limit holds the spark back at full throttle at every speed**, not only at low speed: by 4° to 10° from 2000 rpm up, and by more below, so far that under 1250 rpm the spark comes after top dead center. At part load the spark is at its best timing.
- **The phasers follow engine speed alone.** The intake camshaft is advanced 20° from 1500 to 3500 rpm and the exhaust camshaft retarded 5° to 10°. Simulated, from 1000 rpm up, turning either phaser 10° further either way adds less than half a percent of torque.
- **The knock count did not fall steadily with a later spark at idle speed with the throttle wide open.** The count is the share of the end gas's ignition delay used up when the pressure peaks, and it was read at the highest pressure since the spark. With a spark 9° to 13° after top dead center there, the burn's own peak stays under the pressure at the spark, so the count stopped at the spark with the whole charge unburned and read 0.65, between sparks that read above 1. It is now read where the burn's own pressure peaks, and falls steadily from best timing on. The map's 144 points come out the same to the last digit, because the search for the knock limit landed in that gap at none of them. It did land there with the throttle closed to 95 % and with 10° of exhaust retard, the two cases this page had said make 7 to 15 % more torque than a wide-open throttle: they make 4 % more and 3 % less.

### What the simulation leaves out

- **One zone.** Burned and unburned gas share one temperature, except in the knock check, which follows the end gas apart. Nothing is known of where in the chamber the flame is.
- **No pressure waves.** The runner's air has inertia, which gives the ram effect, but waves do not travel along it, and the exhaust has no tuning at all: only a back pressure that grows with the square of the flow.
- **One burn duration, 60° of crank, at every speed and load.** A real burn is slower at light load and with more burned gas kept in the cylinder.
- **One phaser schedule at every load**: from 1000 rpm up the one that gives the most full-load torque, and at idle speed both camshafts at rest. A real controller opens more overlap at part load to cut pumping.
- **Always just enough air to burn the fuel.** No enrichment at full throttle and no cold start. The drive cycles add a fuel cut on the overrun, below.
- **A knock model fitted on one other engine.** The ignition delay is a published correlation, lengthened 7 % as one thesis found on a 2.0 liter engine. The spark figures at full throttle, and with them the last percent or two of torque, rest on that. Idle speed with the throttle wide open is the least certain point of the curve: there the squeeze of the piston alone, with no spark at all, uses up 87 % of the end gas's ignition delay, so the spark has to wait until 18° after top dead center, and an ignition delay 13 % shorter would leave no spark that does not knock. Closing the throttle to 95 % of the test air's pressure lets the spark come 7° earlier, for 4 % more torque.
- **A knock count read at whole degrees of crank.** The count stops at the step where the pressure peaks, so as the spark moves it changes in steps of up to 0.05. The spark at the knock limit is good to about a degree, not to the quarter of a degree its search stops at.
- **A warm engine at a steady speed.** Wall temperature, friction and the catalyst do not change with load or time, and nothing here is a transient.
- **A test-bench atmosphere**: 99 kPa of dry air at 25 °C, the standard for a net power figure.

## The car on the road, simulated

`src/car/roadSim.ts` builds the drag coefficient up from the body's shape and takes the car down a level road in still air on the simulated engine's full-load curve. Each constant and its source, or the word assumption, is under [the car on the road](car-figures.md#the-car-on-the-road) in MF-1 car figures.

**These are simulated figures. No car was built, driven or put in a wind tunnel.**

| | Simulated | Beside it |
| --- | --- | --- |
| Drag coefficient | 0.304 | Target 0.29 |
| Drag area | 0.672 m² | 0.641 m² at the target |
| Air drag at 120 km/h | 432 N, which takes 14.4 kW | The tires take 86 N more: 17.2 kW in all |
| Top speed | 211 km/h in 5th at 6163 rpm, where the road takes all 83.5 kW at the wheels | 215 km/h at the target drag coefficient |
| Top speed in 1st to 4th | 50, 91, 137 and 180 km/h, each at the 6500 rpm redline | |
| Top speed in 6th | 201 km/h at 4813 rpm, where the road takes all the power | |
| Engine speed in 6th | 2397 rpm at 100 km/h, 2876 rpm at 120 km/h | |
| 0 to 100 km/h | 11.2 s through 1st, 2nd and 3rd | 0 to 60 mph in 10.6 s |
| Roof spoiler tilted up 15° | Drag coefficient 0.341, top speed 203 km/h | |
| 6th regeared from 0.69 to 0.60 | 2501 rpm at 120 km/h, and 6th tops out at 184 km/h | |

### Where the drag comes from

`dragBuildUp` follows the drag rating method. Each of eleven zones of the body has a form picked from a published list, each form has a rating, and every point of rating adds 0.0095 to the drag coefficient. The wheels in their arches and the drag that comes with lift are added by formulas from the same source. The roof spoiler changes the rear end's share by what a study of a simplified hatchback body found: in line with the roof it lowered that body's drag by 3 %, tilted up 5° it changed nothing, and tilted up 15° it raised it by 11 %. The forms picked for the MF-1 are in the file's `car.aero`.

| Feature | What is rated, with the MF-1's form and its rating | Drag coefficient |
| --- | --- | --- |
| Front end | From above, well-rounded (2); from the side, medium height, rounded, sloping up (3) | 0.0475 |
| Cowl and windscreen | Cowl and fenders flush, with well-rounded sides (1); windscreen bowed (3), its top edge rounded (1) | 0.0475 |
| Roof | Tapering to the rear (1) | 0.0095 |
| Rear end | Hatchback, 40° to 90° (4); lower rear corners tapering to the rear (1); the roof spoiler in line with the roof takes off 0.0080 | 0.0396 |
| Underbody | Flush floor (1) | 0.0095 |
| Surface and mirrors | Perfectly smooth body, with mirrors (4) | 0.0380 |
| Cooling air | Very good design (2) | 0.0190 |
| Wheels and arches | Fenders that do not cover the wheels' sides, 205/55 R16 tires, both axles | 0.0897 |
| Lift | Lift coefficient 0.32, typical of a production car | 0.0036 |
| **MF-1** | | **0.3039** |

### How the car is taken down the road

The car is the parts list's 1171 kg with a 75 kg driver aboard: 1246 kg. The air's drag is half the air's density times the drag area times the speed squared, in the air the engine is simulated in, 1.158 kg/m³. The tires take 0.007 of the car's weight at every speed. 93 % of the engine's power reaches the road.

A gear's top speed (`topSpeedInGear`) is the redline's road speed if the car still has power to spare there, and otherwise the highest speed at which the power at the wheels equals the power the road takes. The car's top speed is the fastest of its gears.

From rest (`sprint`) the throttle is wide open. The clutch slips with the engine held at 4750 rpm, where its torque peaks, until the car has caught up with it. Each gear is held to the redline, and a gear change leaves the car without drive for half a second. The front tires never push harder than 0.9 times the load on them, and that load falls as the car speeds up, because speeding up moves weight to the rear: the limit is 5650 N, and it holds the car back for as long as the clutch slips, the first 2.3 s, up to 36 km/h. What the engine, flywheel, wheels and shafts add to the mass that has to be sped up follows a textbook rule of thumb.

Where the first figures and the preview of this step turned out wrong:

- **The drag coefficient built up from the body is 0.304, not the 0.29 it was aimed at**, 4.8 % over. The method tells drag coefficients apart to about 7 %, so it cannot say the target is missed, but the road figures use the built-up coefficient and show the target beside it. The drag area is 0.672 m², not 0.64.
- **The top speed comes in 5th, not 6th.** 6th is an overdrive: at its own top speed, 201 km/h, the engine turns 4813 rpm, well under the 6250 rpm of its peak power.
- **6th can be set from 0.60 to 0.83, not from 0.5 to 0.9.** Shorter than 0.83 it would pass 5th's 0.84 and the gears would no longer fall in order; taller than 0.60 its peak would leave the chart, which ends at 300 km/h.
- **The roof spoiler's effect is a study's of a simplified body, not of a car**, and it runs from 0° to 15°, the angles the study gives a figure for in words. The MF-1 is taken to gain or lose the same drag coefficient as that body did, which is an assumption.

### What the road simulation leaves out

- **A wind tunnel, and a surface to put in one.** The forms are picked from short lists by the design's description, not read from a modeled body, and the outline in the car lab is a sketch between the design's length, height and wheelbase. The method's paper gives it about ±7 % on nine zones; the wheels, lift, cooling and surface terms added since have no stated accuracy.
- **What the spoiler does to lift**, and with it to the load on the tires.
- **Rolling resistance that grows with speed.** One coefficient, measured at 80 km/h, holds at every speed. A published speed term would add about 20 N at top speed and take about 1 km/h off it.
- **Wind, slopes and weather.** A level road in still, dry air at 99 kPa and 25 °C. In the denser air the WLTP corrects to, 1.189 kg/m³, the top speed is 209 km/h.
- **Losses that change with the gear, the speed, the load and the oil's temperature.** One share of the engine's power, 93 %, reaches the road in every gear. At 97 % the top speed is 215 km/h and 0 to 100 km/h takes 10.8 s.
- **A launch with wheelspin, or a clutch that heats.** One grip figure for a dry road, and the engine held at one speed while the clutch slips. With grip 0.8 instead of 0.9, 0 to 100 km/h takes 11.4 s.
- **A measured gear change.** Half a second is an assumption. Changes that take no time give 10.1 s, changes of a second 12.3 s.
- **A measured turning mass.** The rule of thumb makes the car 1.63 times as heavy to speed up in 1st gear, where another textbook gives 1.3 to 1.4, so the run from rest is on the slow side.
- **A car to hold it against.** The nearest published cars are a Golf VIII 1.0 TSI, with 81 kW, a drag area of 0.61 m² and 1264 kg, which its maker gives 202 km/h and 10.2 s, and a Mazda3 2.0 with 90 kW and 1349 kg, given 197 km/h and 10.4 s. Scaled from the Golf by power and drag area the MF-1 would reach about 202 km/h, so the simulated 211 km/h is about 4 % above what that car suggests. The thinner test air, tires that roll as easily at top speed as at 80 km/h and one loss figure for the whole driveline all push that way.

## The car on drive cycles, simulated

`src/car/cycleSim.ts` drives the car over a drive cycle one second at a time, on the simulated engine's map and the road model above. Each rule and constant and its source, or the word assumption, is under [drive cycles and fuel economy rules](car-figures.md#drive-cycles-and-fuel-economy-rules) in MF-1 car figures.

**These are simulated figures. No car was driven on a dynamometer or a road.**

| | WLTC class 3b | EPA city (UDDS) | EPA highway (HWFET) |
| --- | --- | --- | --- |
| Time and length | 1800 s, 23.27 km | 1369 s, 11.99 km | 765 s, 16.51 km |
| Fuel use | 5.52 L/100 km, 42.6 mpg | 5.53 L/100 km, 42.5 mpg | 4.32 L/100 km, 54.5 mpg |
| Carbon dioxide | 125 g/km | 125 g/km | 98 g/km |
| Range on the 50 L tank | 906 km | 903 km | 1157 km |
| Engine pulling, fuel cut off | 1074 s, 273 s | 751 s, 194 s | 674 s, 48 s |
| Fuel burned idling | 2.5 % | 5.3 % | 0.1 % |
| Engine efficiency over the cycle | 26.8 % | 23.2 % | 26.3 % |

The EPA's combined figure, 55 % city and 45 % highway, is 4.99 L/100 km, 47.2 mpg. The WLTC's phases take 6.53 L/100 km (Low), 5.22 (Medium), 4.86 (High) and 5.87 (Extra High). On none of the three cycles does the car fall behind the speed it is asked to drive: the most it asks of the engine is 128 N·m, and the fastest it turns it is 3292 rpm.

### How each second is driven

`data/cars/drive-cycles.json` holds each cycle as published, a speed for every second: the WLTC in km/h from UN GTR No. 15, the EPA's two in mph to a tenth, which `parseDriveCycles` reads into km/h. The file is read strictly: each of the three cycles once, every speed a number of zero or more, a cycle that starts and ends standing still, and phases that end in order at its last second.

Each second runs at the mean of its two speeds and gains the difference between them, so the car covers exactly the cycle's distance. Under 1 km/h at both ends of a second the car stands, out of gear, and the engine idles at 750 rpm.

The gear for each second follows the rule test drivers use on the WLTC, in UN GTR No. 15, Annex 2: the highest gear that keeps the engine within its range and has, at 90 % of its full-load power, what the road and the gain in speed take, with the car a tenth heavier for the drivetrain's turning parts. The rule's least engine speed for 3rd gear and up is an eighth of the way from idle to the speed of most power: 1437.5 rpm for the MF16, whose power peaks at 6250 rpm. 2nd gear goes down to 915 rpm and 1st to idle. Below idle in 1st the clutch slips with the engine at idle speed. The same rule picks the gears on the EPA's cycles, where a real test follows the maker's own shift schedule.

The force at the wheels is the road's drag and rolling plus what speeding up takes, with the engine's and wheels' turning parts counted as in the drag step. Where that force pulls the car, the engine's torque follows through the gear and the driveline's 93 %, and the fuel is read from the map at that engine speed and torque. Where the wheels turn the engine, in gear, no fuel is injected above 1000 rpm once what the road asks of the engine is no more than the engine's own braking torque at that speed (the motoring torque, set out in the drive step below); asked for more, the engine burns the fuel the Willans line gives for that torque, as in the drive step. Below 1000 rpm the engine burns what keeps it turning. That fuel, and the fuel at idle, is read from the map at no torque: each speed's lightest throttle carried on in a straight line to no torque, 0.094 g/s at idle speed, about 0.45 L/h.

Carbon dioxide is all the fuel's carbon burned: 82.9 % of each kilogram of E10, as the EU's fuel consumption formula for E10 takes it, times 44.009 / 12.011.

Where the preview of this step turned out wrong:

- **It gave 5.88 L/100 km on the EPA city cycle, 4.59 on the highway cycle and 5.30 combined**, from the engine's average efficiency over each cycle. Driven second by second on the map, with the fuel cut off on the overrun, the car takes 5.53, 4.32 and 4.99.
- **Shifting up as early as the rule allows is what makes the figures this low.** Shifting up from 2500 rpm instead, as the guide's last **Try this** does, the WLTC takes 6.48 L/100 km and the EPA combined figure is 6.37.

### What the drive cycles leave out

- **A cold start.** The engine is warm from the first second, as it is for the EPA's highway test. The WLTC and the city cycle are driven from a cold start, which costs a real engine fuel while it warms up.
- **Accessories.** Nothing but the engine runs from the engine: no alternator load, no air conditioning.
- **The rule's corrections.** Annex 2's paragraph 4 holds each gear at least 3 s while the car speeds up or slows, skips no gear while it speeds up, changes no gear where speeding up turns to slowing, and replaces a gear used for 1 to 5 s between two spells of one other gear with that gear. Those are left out, so a gear can change every second.
- **A transient engine.** Every second is read from the map of steady running, warm, with no lag in the air path, the fuel film or the spark.
- **The fuel cut's speed.** Cutting the fuel above 1000 rpm on the overrun is an assumption, kept only while the road asks for less braking than the engine's own; a real controller also waits a moment and brings the fuel back above idle speed.
- **The test's own settings.** The car is driven at its parts list's mass with a 75 kg driver, not at a test mass, and on the road model's own drag and rolling, not on road load coefficients from a coast-down.
- **The EPA label.** The window sticker lowers the test results by a formula to stand for real driving; these are the test results, unadjusted.

## The car driven, simulated

`src/car/driveSim.ts` drives the car from the driver's seat a hundredth of a second at a time, on the simulated engine's map and the road model above. Each constant and its source, or the word assumption, is under [driving the car](car-figures.md#driving-the-car) in MF-1 car figures.

**These are simulated figures. No car was driven.**

### The engine, the clutch and the road

The engine gives the torque between none at all and full load that the accelerator's share asks for, at its speed, and burns the fuel the map gives there. With no fuel it brakes the car with the torque each speed's lightest throttles carry on to, as in the fuel step. Under idle speed the engine controller adds 0.5 N·m for each rpm the engine has lost, up to full load, so the engine idles at 750 rpm whatever loads it; under 400 rpm it stalls, and with it the oil pressure and charging lights come on. Start works only with the clutch pressed past 90 %. At 6700 rpm the fuel is cut.

The clutch carries up to 1.4 times the engine's peak torque, 216 N·m. It carries nothing pressed past 85 % of its travel and all of that under 20 %, biting in a straight line between. While it slips, the engine and the car each speed up by what passes; once their speeds meet they turn together, until more would pass than it carries. The lever takes a gear only with the clutch pressed past 90 %, reverse only under 0.5 m/s, and no gear that would turn the engine past its fuel cut.

The road is the drag step's: the air's drag, the tires' rolling, the driveline's 93 % and the turning parts, the engine's 0.30 kg·m² among them. The front tires push with at most their grip, 0.9, on the weight they carry, which moves back as the car speeds up: 5.65 kN. The brake pressed all the way stops the car with the grip of all four tires.

### Cruise control and the brake

**CRUISE** switches cruise control on. **SET −** at 30 km/h or more holds the speed the car is going at; while holding, it steps the set speed down by one unit of the speedometer, 1 km/h or 1 mph, to no less than 30 km/h. **RES +** goes back to the set speed and, while holding, steps it up. The brake, the clutch pressed past 10 %, **CANCEL**, neutral, a stall or running out of fuel let go of the car and keep the set speed for **RES +**, which works again once the engine runs; **CRUISE** again forgets it. Holding, it asks the engine for what the road takes and what closing the gap to the set speed over 3 s takes, at most 0.8 m/s² up and 0.5 m/s² down beside the engine's braking, plus a correction for what its own model misses, which grows by 150 N for each m/s off the set speed each second, to no more than 2000 N. It holds 100 km/h in 6th at 2397 rpm on 45.9 N·m. The accelerator pressed past what cruise control asks for drives the car faster, and let go, the car slows back to the set speed.

With the brake and the accelerator held together for 1 s, the controller cuts the engine's torque until one is let go: the brake wins.

### The automatic run

**Run WLTC automatically** stands the car in neutral with the engine idling, then drives the WLTC class 3b in the gear the fuel step chose for each second. A gear change holds the clutch down for 0.3 s of its 0.5 s, moves the lever halfway through and lets the clutch out over the rest; pulling away, the clutch slips while the engine gives what the speed wanted takes. It closes a gap to the cycle's speed over 1 s, at no more than 3 m/s². Standing, it holds the brake 30 % down. Any pedal, the lever, a cruise control button or Start, once the engine has stopped, hands the car to the driver, and the controller's log says how far into the cycle and at what speed.

Driven to its end, the run falls at most 3 km/h behind the cycle, never stalls and takes 5.56 L/100 km: 0.8 % more than the fuel step's 5.52. The fuel step drives each second exactly, with no clutch slip pulling away, no time on gear changes and no lag behind the cycle's speed.

### The faults

Each fault is set off and repaired from **Inject a fault**. The controller stores a code when it finds one. The code stays stored after a repair, and the check engine light stays on with it, until **Clear codes** in the Service step erases it or **Stop and reset** starts a new drive.

| Fault | What breaks | What the controller finds and does |
| --- | --- | --- |
| Overheating, P0217 | The thermostat sticks shut, so no coolant reaches the radiator. | The coolant warms with the heat the map's cycles send through the cylinder walls and into friction. At 112 °C it stores P0217, lights the check engine light, runs the fan and limits torque to 50 % of full load until the coolant is back under 105 °C. At 120 °C the red engine temperature light comes on and the message says to stop. |
| Low oil pressure, P0524 | The oil pump is worn and gives a tenth of its pressure. | Oil pressure rises from 1.4 bar at idle in a straight line with engine speed to 4.5 bar. Under 0.5 bar the switch lights the red oil pressure light; after 2 s of it with the engine running the controller stores P0524. At 100 km/h in 6th a worn pump gives 0.447 bar. |
| Misfire, cylinder 3, P0303 | The ignition coil of cylinder 3 fails, so that cylinder does not fire. | The cylinder gives none of its share of the work but still gets its fuel. After 200 revolutions of misfire the controller stores P0303 and flashes the check engine light; after 200 more it cuts that cylinder's fuel and the light stays on. |
| Failed pedal sensor, P2138 | The accelerator pedal's second sensor reads half what it should. | Its two sensors disagree once the pedal is pressed past 12.5 %. The controller stores P2138, lights the reduced engine power and check engine lights, believes the lower sensor, limits torque to 25 % and turns cruise control off, refusing it until the sensor is repaired. |

The radiator is sized to shed 30 % of the fuel's energy at the top speed with the throttle wide open, and sheds less with less air through it. Standing, the fan blows the air of 40 km/h through it; it comes on at 100 °C and goes off at 95 °C. A warm drive starts with the coolant at 90 °C. The low fuel light comes on under 6 L.

### What the driven car leaves out

- **The road's variety.** The road is flat, straight and dry, with no wind, other traffic or steering, in still air at 25 °C, the air the engine is simulated in.
- **An idle controller's limits.** The simulated one may open the throttle as far as full load. In 1st with the clutch up the car creeps on at about 5 km/h against a brake pressed up to 30 %; a real engine would stall sooner. Half the brake stops the car and stalls it.
- **Wheelspin and locked wheels.** The tires push and brake with at most their grip and never slide, so the antilock brakes and stability control have nothing to do.
- **A transient engine.** Every moment is read from the map of steady running, warm, with no lag in the air path, the fuel film or the spark.
- **The rules for the check engine light.** A real controller first keeps a pending code and lights the check engine light only if the fault is seen again on the next drive, and turns it off after three drives without it. Here a code is stored and its light comes on as soon as the fault is found.
- **The coolant's own layers.** The coolant, the block and the head are one temperature, with no hot spots and no boiling.
- **Accessories.** Nothing but the engine runs from the engine: no alternator load, no air conditioning.

Where the preview of this step turned out wrong:

- **It said cruise control holds 100 km/h in 6th at about 2,300 rpm.** 6th turns the engine at 2397 rpm at 100 km/h, so the step says about 2,400 rpm.
- **It gave the air as 20 °C.** The drive uses the engine simulation's 25 °C, so the coolant, the engine and the road all stand in the same air.
- **It showed a brake light on the cluster.** No fault the drive can set off turns the brake warning light on, so the cluster shows the six lights the drive can turn on, and Cruise.

## The car serviced, simulated

The Service step reads the drive of `src/car/driveSim.ts` as a scan tool on the diagnostic connector would, and `src/car/maintenance.ts` works out the visits from the `maintenance` of `data/cars/mf1.json`. Each figure and its source is under [fault warnings and diagnostics](car-figures.md#fault-warnings-and-diagnostics) and [service schedule](car-figures.md#service-schedule) in MF-1 car figures.

**These are simulated figures. No car was serviced.**

### Trouble codes and the freeze frame

The controller keeps one freeze frame, of the first code it stores, and only a misfire's replaces another code's, as 13 CCR 1968.2 has it. It holds what the simulation has of the signals the rule lists: the engine speed, the vehicle speed, the coolant temperature and the calculated load, with the drive's clock.

**Clear codes** erases every stored code and the freeze frame, turns the check engine light off and starts each monitor again, as a scan tool's clear service does. A fault still there is found again the way it was the first time: the failed pedal sensor at once if the pedal is pressed an eighth of the way or more, where the two sensors disagree by 0.5 V, low oil pressure after 2 s and the misfire after 200 revolutions. The overheating code comes back at once while the coolant is over 112 °C, even with a new thermostat, so the step says to let the engine cool before clearing it again. **Install a new** part repairs the fault behind a code, as pressing the fault again in Drive it does; its code stays stored until it is cleared. Only a code cleared that stays away finishes the step.

### Live data

| Signal | Parameter ID | Here |
| --- | --- | --- |
| Calculated load | 04 | The air the engine draws as a share of what it draws at full load at that speed. The engine burns its fuel at the stoichiometric ratio, so this is the fuel for the torque asked over the fuel at full load, read before a misfire's cut: a dead cylinder still draws its air. None with the fuel cut or the engine stopped. |
| Coolant temperature | 05 | The drive's coolant. |
| Engine speed | 0C | The drive's engine speed. |
| Vehicle speed | 0D | The drive's speed. |
| Fuel tank level | 2F | The fuel left as a share of the 50 L tank. |
| Engine fuel rate | 5E | The fuel the engine burns now. |
| Oil pressure, pedal sensors, cylinder 3 misfires, cooling fan | the maker's own | The pressure the oil switch reads, each pedal sensor's volts, a misfire for each time cylinder 3 should fire, every second revolution, until its fuel is cut at 200, and whether the fan runs. |

### The maintenance schedule

The MF-1 follows the European schedule of the Kia Gamma 1.6 MPI, a chain-driven 1.6 L port-injected engine like MF16. Each line is replaced or inspected every so many km or months, whichever comes first, and some first at a later distance. A visit at which a line is both inspected and replaced replaces it. The chart is drawn by distance, and the months are in words: at the 15,000 km a year the schedule pairs with 12 months they come together for every line but the coolant's first change, due at 120 months, about 150,000 km, before its 210,000 km. Kia's table runs to 120,000 km; past it the step repeats each line's interval.

### What the serviced car leaves out

- **Pending and permanent codes.** A real controller keeps a pending code before it confirms one, and a permanent code no scan tool command erases. Here every code is confirmed when it is stored, and Clear codes erases them all.
- **Readiness.** After a clear, a real controller reports each monitor as not complete until it has run again. Here each monitor runs all the time.
- **The rest of the live data.** No manifold pressure, fuel trims, throttle position, spark advance or oxygen sensors: the simulation has no air path or closed-loop fueling to read them from. No distance or time since the codes were cleared.
- **A calendar.** The car has no age, so the schedule falls due by distance alone, and the odometer is set by hand: the drive's few kilometers do not move it.
- **The severe schedule.** Kia gives a second schedule for severe operating conditions; the step shows the normal one.

Where the preview of this step turned out wrong:

- **It listed an old P0420 catalyst code.** The drive stores only the codes of its four faults, so a new drive has none.
- **Its intervals were placeholders.** The schedule is now the Kia Gamma 1.6 MPI's: spark plugs every 60,000 km, not 90,000; the coolant first at 210,000 km or 120 months and then every 30,000 km or 24 months, not 160,000 km or 8 years; the brake fluid every 30,000 km or 24 months; and the timing chain with no scheduled service, where the preview inspected it at 150,000 km.
- **Its live data had manifold pressure, fuel trim and a misfire test result.** The first two are left out, as above, and cylinder 3's misfires are counted in the maker's own data.

## Why it is this way

Each design call is in the file's `decisions`, with what else was weighed and why. In short:

- **A compact hatchback with a transverse engine and front-wheel drive**, the most common car and drivetrain, so there are many published figures to check a simulation against, and the fewest parts.
- **A naturally aspirated port-injected engine**, which a cycle simulation can model honestly without a turbocharger map or a fuel spray model.
- **A slightly long stroke and 11.5 to 1 compression with cam phasers**, for efficiency. Simulated, the knock limit holds the spark back at full throttle at every speed, most of all below 2000 rpm, and not at light load.
- **Intake runners 600 mm long and 35 mm across**, which put the torque peak in the middle of the speed range. Simulated, 300 mm runners make 17 N·m less peak torque for the same peak power.
- **Just enough air to burn all the fuel at every speed and load**, so the catalyst works everywhere and full throttle costs no extra fuel.
- **The exhaust manifold in the head**, so the catalyst warms sooner and less fuel enrichment is needed at full load.
- **A six-speed manual**, the most efficient gearbox and the simplest to simulate gear by gear.
- **Drive-by-wire with two pedal sensors and brake override**, so a failed pedal limits power instead of running away, and the brake always closes the throttle: the driver can always take control.
- **Electric power steering and an electric parking brake**, with no pump driven by the engine and no lever or cable.
- **Curb mass with a full tank and every fluid and no one aboard**, so the parts list adds up to it. The road figures add a 75 kg driver.

## The parts list

251 lines in 13 systems, 517 pieces. A line is what a plant makes or receives as one part or one bought assembly; screws, clips and small fasteners are grouped in kits. Each system is split into assemblies, the engine into ten: block and crankshaft; pistons and connecting rods; cylinder head and valves; timing drive; lubrication; engine cooling; air intake; fuel injection, ignition and engine control; alternator, starter and belt; and mounts and covers.

The **Driver and service controls** system holds what a person works: the accelerator pedal with two position sensors, the brake pedal whose switch cancels cruise control and overrides the accelerator, the clutch pedal, the gear lever, the steering wheel with its cruise control switches, the start button, the parking brake and hazard switches, the instrument cluster with its warning lights and service reminder, and the diagnostic connector a technician's scan tool plugs into. Parts elsewhere that a person works, such as the oil filter, the dipstick or the brake fluid, are marked as service controls where they are.

Sixteen warning lights are listed with their color, what each means and what the driver should do. Each sensor that can turn one on says so: the oil pressure switch the red oil pressure light, the coolant temperature sensor the red engine temperature light, the two pedal sensors and the throttle's the amber reduced power light, and so on. The file refuses a warning light no part can turn on.

### On the screen

The first step shows the list in two views, chosen with **Structured** and **Flattened**. Both show nine columns: Number, Part, System, Quantity, Each, Line, Material, How it is made and Make or buy. Structured leaves out System, which its rows already say. The downloaded spreadsheet holds the same lines in the same order under 14 columns, with the assembly, how each part is joined and what it is for among them.

- **Structured** has a row for each of the 13 systems with its lines, its pieces, its mass and a bar of that mass against the heaviest system's. Pressing a row opens the system to what it does and to its lines under their assemblies; pressing it again closes it.
- **Flattened** has all 251 lines in one table, in the order of the downloaded files. Pressing a column's name sorts by it: an amount from the largest and words from A. A second press turns the order around and a third goes back to the order of the files. Lines that tie keep the order of the files, and numbers inside a word sort as numbers.
- **Find a part, number or material** keeps the lines whose name, part number or material holds every word typed, in any letter case, in both views. The line under it says how many lines match, in Structured in how many systems and in Flattened in what order, or that none does, with a button that shows them all again and puts the keyboard back in the search. While a search is on, Structured opens every system it found a line in and counts the lines found in each.
- **Picking a part**: a press anywhere on a line picks it, and its name is a button for the keyboard. The picked line is marked, its system is opened in Structured, with a search on or without, and the model under the steps lights that system. Pressing the picked line again lets go of it. Dragging over a line's words selects them to copy and picks nothing.

The step is done once a system has been opened and a part picked. A part picked in Structured is in an open system, whether a press opened it or a search did, so it counts as both; a part picked in Flattened leaves a system to open.

What a person has done with the list is kept while the car lab is open, so the view, the search, the sort and the picked part are there on coming back from another step. Below about 1,190 px of window the nine columns no longer fit beside the steps, so each line is drawn as a block, its name first and each figure under its label, and Flattened keeps its column names as a row of **Sort by** buttons. Nothing scrolls sideways from a 390 px phone up.

### The model under the steps

`carModel` in `src/car/modelSketch.ts` builds the model from the car's own figures: a see-through body lofted from the side outline the drag step draws, with the car's length, width, height, axles and ground clearance; the four wheels at the tire's diameter and width on the car's two tracks; and the four brake discs at their design sizes. Every other system is one or more plain blocks placed where it sits in a transverse front-engine hatchback: the engine and gearbox across the nose with the drive shafts out to the front wheels, the radiator ahead of them, the subframe, struts, steering rack and rear twist beam at the axles, the tank under the rear seat, the exhaust down the middle to the tail, the battery and fuse box under the hood, the pedals, wheel and cluster in front of the driver, the seats and dashboard in the cabin, and each fluid where it is carried. The body is the skin itself and each of the other 12 systems has at least one block, so every part lights something.

The model turns about its upright axis, seen from 20° above: by dragging it, a degree a pixel, or with the **Turn the model** slider, whose arrow keys turn it 15° a press from wherever it stands and on round past either end. The picked part's system is drawn last in blue over the rest, and the line under the drawing names the system, the part and the mass of its line, with the number of pieces when there is more than one.

It is a sketch of where each system sits, not of its shape: the blocks' sizes are round figures, the body has no wheel arches, windows or doors, and a block stands for a whole system or a large part of it, never for one line of the list.

Where the preview of this step turned out wrong:

- **Its parts were placeholders.** It listed 62 parts in 10 systems with numbers such as MF16-BLK-100; the list has 251 lines in 13 systems, numbered MF1-ENG-001 and so on.
- **Its table had six columns.** The list has nine, so the design decisions stay above the parts list across the page, where the preview set them beside it, and the downloads stay above the lines, where the preview had them in a footer.
- **Pressing a system lit it in the model.** Here a system's row only opens and closes it, and the model lights the system of a picked part, so the model always has a part to name.
- **Its search also read the system's name.** Here it reads what its label says: the part's name, number and material. Structured shows the systems themselves, and Flattened sorts by System.
- **Its model tilted as well as turned.** Here it turns only, which is all a drawing 216 units wide needs to bring each system into sight, and a slider does the same from the keyboard.
- **It gave the car lab a document tab, a ribbon tab of its own and a status line, and ticked the Try this items as they were done.** These came in a later change, and where that preview turned out wrong is under [The lab's tab, ribbon and status line](#the-labs-tab-ribbon-and-status-line).

## The file

`data/cars/mf1.json` is read strictly by `parseCarDesign` in `src/car/design.ts`: an unknown field, a part that names a system, assembly, material, process or warning the file does not list, a part filed under another system's assembly, two parts with one id or number, a quantity that is not a whole number above zero or a mass that is not positive all stop it from loading, as does a group or warning nothing uses. So do a body zone left out or rated with anything but a whole number from 0 to 9, a roof spoiler pitched outside 0° to 15°, a tire size that does not read like 205/55 R16, and a front overhang and wheelbase that leave no rear overhang within the length.

In `maintenance`, a line that names a part the file does not list or no part at all, an action other than replace or inspect, a line with two tasks of one action, two lines with one id, a distance or a number of months that is not a whole number above zero, and a first time in months with no months between stop it from loading too.

| Field | What it holds |
| --- | --- |
| `id`, `name`, `title`, `version` | Which design and which revision of it. A change to a part raises `version`. |
| `car`, `engine`, `drivetrain` | The design figures in the tables above. Lengths in mm, masses in kg, angles in degrees, speeds in rpm. `engine.fuel.carbonMassShare` is the share of the fuel's mass that is carbon, which the drive cycles turn into carbon dioxide. `engine.targets` is what the engine was laid out to reach: peak torque and power with their speeds, and a best brake efficiency as a share of one. `car.aero` is what the drag is built up from: the `form` and `rating` of each body zone in `zones`, the `wheels`' fender form with its constant, the `liftCoefficient` and the roof spoiler's `spoilerPitchDeg`, 0 in line with the roof. `car.dragCoefficientTarget` is a target, shown beside the built-up coefficient. |
| `decisions` | `topic`, `choice`, `alternatives` and `why` of each design call. |
| `systems` | Each system's `id`, three-letter `number` and `role`, in the order the list is read. |
| `assemblies` | Each assembly's `id`, the `system` it belongs to and its `name`. |
| `materials`, `processes` | The materials and processes parts may name, each with its `name`; a process also has its `kind`: casting, forming, machining, heat-treatment, molding, joining, finishing or assembly. |
| `warnings` | Each warning light's `id`, `name`, `color` (red, amber or white), `meaning` and `driverAction`. |
| `parts` | One line each, below. |
| `maintenance` | The service schedule: the maker's schedule it was taken from in `basis`, and in `items` each line's `id`, `name`, the `parts` ids it services and its `tasks`, none for a line with no scheduled service. A task has its `action`, replace or inspect, `everyKm` between visits and, where the maker gives them, `everyMonths` between visits and `firstKm` and `firstMonths` to the first one. |

A part line:

| Field | What it holds |
| --- | --- |
| `id` | `<system>.<name>`, unique, for tools to refer to. |
| `number` | A part number, `MF1-<system number>-<three digits>`, unique. |
| `name`, `role` | What it is and what it does, in words. |
| `system`, `assembly` | Where it goes. |
| `quantity` | Pieces in one car. |
| `unitMassKg` | Mass of one piece. A line weighs its quantity times this, and the lines together weigh the curb mass. |
| `material` | A `materials` id. `mixed` for an assembly bought whole. |
| `process` | `processes` ids in the order they are done. For a bought part, how its supplier makes it. |
| `source` | `make`, made in the car's own plant, or `buy`, from a supplier. |
| `join` | How it is fixed: bolted, spot-welded, bonded, clipped, pressed, fitted, threaded and so on. |
| `control` | `driver` or `service` for a part a person works. Absent otherwise. |
| `feeds` | The `warnings` ids its signal can turn on. Absent when none. |

## Downloading it

`partsCsv` and `partsJson` in `src/car/partsFile.ts` write the list as a spreadsheet and as JSON, in the order of the systems. The spreadsheet gives names and works out each line's mass; the JSON keeps the ids, carries every list the parts name, each line's `lineMassKg` and the `totals` of lines, pieces and mass, for a tool to build from.
