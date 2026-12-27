# The MF-1 car

MF-1 is a car designed in full in MechaFlow: a five-seat, five-door compact hatchback with a transverse 1.6 liter four-cylinder gasoline engine, the MF16, a six-speed manual gearbox and front-wheel drive. **It is a simulated design.** No part of it has been made, bought or tested, and every figure is a design figure or an estimate.

It is the car the [screening analyses](analyses.md) of a car design can be held against, and the car a plant planner builds from: its whole parts list is one file, [`data/cars/mf1.json`](../data/cars/mf1.json). The published figures it is checked against, with their sources and where sources disagree, are in [MF-1 car figures](car-figures.md).

## In the app

Start a combustion car with **New design**, then choose **Analyze**, **Car lab**. The car lab is a guided page over the workspace with six numbered steps down the left; **Close car lab** or Escape goes back. Each step says what it is for and what is going on, gives a short **Try this** list with the figures to expect, and ends with **Back** and a **Next** button that names the next step. Any step can be opened from the left at any time, and a step gets a tick once its **Done when** is met.

1. **The car and its parts**: the car's key figures, every design decision with why and what else was weighed, and the parts list: the totals, a button for each system with its mass to jump to it, and each system's parts by assembly, with **Download CSV** and **Download JSON**. Done when the list is downloaded.
2. **Engine**: three views, each a tab under the step's name, which **Back** and **Next** also walk in order.
   - **Design sheet**: the engine's design figures and what follows from them. The valve timing diagram has a slider for each cam phaser, so moving the cams shows the valve overlap change.
   - **Cycle**: one cylinder through its four strokes at the speed and load two sliders set: cylinder pressure against crank angle with the valves' open spans, the same cycle as pressure against volume, what the cycle gives, its mean effective pressures, and where the fuel's energy goes.
   - **Curves and efficiency map**: torque and power with the throttle wide open from idle to the redline, with the peaks beside their targets, and the fuel used for each kWh at every speed and torque, with an operating point to drag.

   Every chart can be read with a slider as well as the pointer, has its figures as text or a table beside it, and says its figures are simulated. Done when the operating point is brought into the best-efficiency island of the map.
3. **Drag and top speed**: not built yet; it shows the figures the simulation will start from, such as the drag area, rolling resistance and gearing.
4. **Fuel on drive cycles**: not built yet; it shows the fuel, tank, engine and mass the simulation will start from.
5. **Drive it**: for now, the driver controls and each warning light with what it means, what the driver does and the parts that turn it on. In a window narrower than 761 px, such as a phone's, each light is a block of its own with each of those under its column's name, so nothing scrolls sideways.
6. **Service**: for now, the service points.

Its code is in `src/car/`: `design.ts` reads the file and works out what follows from it, `partsFile.ts` writes the downloads, `engineSim.ts` simulates the engine, `engineStore.ts` runs that simulation in short slices so the page keeps answering, `EngineViews.tsx` draws the Cycle and Curves views and `CarLab.tsx` is the page.

## The car

| | |
| --- | --- |
| Body | Five-door hatchback, five seats, welded steel shell with press-hardened boron steel pillars and sills |
| Size | 4300 mm long, 1790 mm wide, 1450 mm high, 2640 mm wheelbase |
| Drag | Target drag coefficient 0.29 on a frontal area of 2.21 m², a drag area of 0.64 m² |
| Mass | 1171 kg curb mass with a full tank, against a 1250 kg budget, 61 percent on the front wheels |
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
| Fuel | E10 gasoline, RON 95 (EN 228): lower heating value 41.3 MJ/kg, 0.745 kg/L, 14.1 parts of air to one of fuel | |

The exhaust manifold is cast into the head, the throttle is electronic with a 52 mm bore, and a close-coupled three-way catalyst has an oxygen sensor before and after it.

No figure in the file says what the engine delivers. Power, torque and efficiency come from simulating it; the file holds only the targets it was laid out to reach (`engine.targets`), which the app shows beside the simulated figures. How the targets were set is under [comparable engines](car-figures.md#comparable-engines) in MF-1 car figures.

## The engine, simulated

`simulateCycle` in `src/car/engineSim.ts` follows one cylinder through its four strokes a degree of crank at a time, cycle after cycle until one repeats the one before, and reads torque, power, fuel flow and efficiency from that cycle. The cylinder is one well-mixed zone. Gas flows through the valves as through an orifice, the air in each intake runner has mass and keeps coming after the piston turns, the charge burns along a Wiebe curve, heat goes to the walls by Woschni's correlation, friction follows the Chen-Flynn form, and the spark is held back from its best timing until the end gas no longer ignites by itself before the pressure peaks. Each constant and its source is under [engine model coefficients](car-figures.md#engine-model-coefficients).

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

### What the simulation leaves out

- **One zone.** Burned and unburned gas share one temperature, except in the knock check, which follows the end gas apart. Nothing is known of where in the chamber the flame is.
- **No pressure waves.** The runner's air has inertia, which gives the ram effect, but waves do not travel along it, and the exhaust has no tuning at all: only a back pressure that grows with the square of the flow.
- **One burn duration, 60° of crank, at every speed and load.** A real burn is slower at light load and with more burned gas kept in the cylinder.
- **One phaser schedule at every load**: from 1000 rpm up the one that gives the most full-load torque, and at idle speed both camshafts at rest. A real controller opens more overlap at part load to cut pumping.
- **Always just enough air to burn the fuel.** No enrichment at full throttle, no fuel cut on the overrun, no cold start.
- **A knock model fitted on one other engine.** The ignition delay is a published correlation, lengthened 7 % as one thesis found on a 2.0 liter engine. The spark figures at full throttle, and with them the last percent or two of torque, rest on that. Idle speed with the throttle wide open is the least certain point of the curve: the spark there comes 18° after top dead center, and a slightly closed throttle or 10° of exhaust retard lets it come 9° earlier, for 7 to 15 % more torque.
- **A warm engine at a steady speed.** Wall temperature, friction and the catalyst do not change with load or time, and nothing here is a transient.
- **A test-bench atmosphere**: 99 kPa of dry air at 25 °C, the standard for a net power figure.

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
- **Curb mass with a full tank and every fluid and no one aboard**, so the parts list adds up to it.

## The parts list

251 lines in 13 systems, 517 pieces. A line is what a plant makes or receives as one part or one bought assembly; screws, clips and small fasteners are grouped in kits. Each system is split into assemblies, the engine into ten: block and crankshaft; pistons and connecting rods; cylinder head and valves; timing drive; lubrication; engine cooling; air intake; fuel injection, ignition and engine control; alternator, starter and belt; and mounts and covers.

The **Driver and service controls** system holds what a person works: the accelerator pedal with two position sensors, the brake pedal whose switch cancels cruise control and overrides the accelerator, the clutch pedal, the gear lever, the steering wheel with its cruise control switches, the start button, the parking brake and hazard switches, the instrument cluster with its warning lights and service reminder, and the diagnostic connector a technician's scan tool plugs into. Parts elsewhere that a person works, such as the oil filter, the dipstick or the brake fluid, are marked as service controls where they are.

Sixteen warning lights are listed with their color, what each means and what the driver should do. Each sensor that can turn one on says so: the oil pressure switch the red oil pressure light, the coolant temperature sensor the red engine temperature light, the two pedal sensors and the throttle's the amber reduced power light, and so on. The file refuses a warning light no part can turn on.

## The file

`data/cars/mf1.json` is read strictly by `parseCarDesign` in `src/car/design.ts`: an unknown field, a part that names a system, assembly, material, process or warning the file does not list, a part filed under another system's assembly, two parts with one id or number, a quantity that is not a whole number above zero or a mass that is not positive all stop it from loading, as does a group or warning nothing uses.

| Field | What it holds |
| --- | --- |
| `id`, `name`, `title`, `version` | Which design and which revision of it. A change to a part raises `version`. |
| `car`, `engine`, `drivetrain` | The design figures in the tables above. Lengths in mm, masses in kg, angles in degrees, speeds in rpm. `engine.targets` is what the engine was laid out to reach: peak torque and power with their speeds, and a best brake efficiency as a share of one. |
| `decisions` | `topic`, `choice`, `alternatives` and `why` of each design call. |
| `systems` | Each system's `id`, three-letter `number` and `role`, in the order the list is read. |
| `assemblies` | Each assembly's `id`, the `system` it belongs to and its `name`. |
| `materials`, `processes` | The materials and processes parts may name, each with its `name`; a process also has its `kind`: casting, forming, machining, heat-treatment, molding, joining, finishing or assembly. |
| `warnings` | Each warning light's `id`, `name`, `color` (red, amber or white), `meaning` and `driverAction`. |
| `parts` | One line each, below. |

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
