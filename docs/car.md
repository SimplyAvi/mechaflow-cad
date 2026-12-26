# The MF-1 car

MF-1 is a car designed in full in MechaFlow: a five-seat, five-door compact hatchback with a transverse 1.6 liter four-cylinder gasoline engine, the MF16, a six-speed manual gearbox and front-wheel drive. **It is a simulated design.** No part of it has been made, bought or tested, and every figure is a design figure or an estimate.

It is the car the [screening analyses](analyses.md) of a car design can be held against, and the car a plant planner builds from: its whole parts list is one file, [`data/cars/mf1.json`](../data/cars/mf1.json). The published figures it is checked against, with their sources and where sources disagree, are in [MF-1 car figures](car-figures.md).

## In the app

Start a combustion car with **New design**, then choose **Analyze**, **Car lab**. The car lab is a guided page over the workspace with six numbered steps down the left; **Close car lab** or Escape goes back. Each step says what it is for and what is going on, gives a short **Try this** list with the figures to expect, and ends with **Back** and a **Next** button that names the next step. Any step can be opened from the left at any time, and a step gets a tick once its **Done when** is met.

1. **The car and its parts**: the car's key figures, every design decision with why and what else was weighed, and the parts list: the totals, a button for each system with its mass to jump to it, and each system's parts by assembly, with **Download CSV** and **Download JSON**. Done when the list is downloaded.
2. **Engine**: the engine sheet. The valve timing diagram has a slider for each cam phaser, so moving the cams shows the valve overlap change. Done when a cam phaser is turned.
3. **Drag and top speed**: not built yet; it shows the figures the simulation will start from, such as the drag area, rolling resistance and gearing.
4. **Fuel on drive cycles**: not built yet; it shows the fuel, tank, engine and mass the simulation will start from.
5. **Drive it**: for now, the driver controls and each warning light with what it means, what the driver does and the parts that turn it on.
6. **Service**: for now, the service points.

Its code is in `src/car/`: `design.ts` reads the file and works out what follows from it, `partsFile.ts` writes the downloads and `CarLab.tsx` is the page.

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
| Speeds | Idle 750 rpm, redline 6500 rpm, fuel cut 6700 rpm | 17.7 m/s mean piston speed at the redline |
| Firing order | 1-3-4-2 | |
| Fuel | E10 gasoline, RON 95 (EN 228): lower heating value 41.3 MJ/kg, 0.745 kg/L, 14.1 parts of air to one of fuel | |

The exhaust manifold is cast into the head, the throttle is electronic with a 52 mm bore, and a close-coupled three-way catalyst has an oxygen sensor before and after it.

No figure here says what the engine delivers. Power, torque and efficiency come from simulating it, which is not done yet; the targets the simulation aims at, and how they were set, are under [comparable engines](car-figures.md#comparable-engines) in MF-1 car figures.

## Why it is this way

Each design call is in the file's `decisions`, with what else was weighed and why. In short:

- **A compact hatchback with a transverse engine and front-wheel drive**, the most common car and drivetrain, so there are many published figures to check a simulation against, and the fewest parts.
- **A naturally aspirated port-injected engine**, which a cycle simulation can model honestly without a turbocharger map or a fuel spray model.
- **A slightly long stroke and 11.5 to 1 compression with cam phasers**, for efficiency at part load, with the knock limit met only near full load at low speed.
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
| `car`, `engine`, `drivetrain` | The design figures in the tables above. Lengths in mm, masses in kg, angles in degrees, speeds in rpm. |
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
