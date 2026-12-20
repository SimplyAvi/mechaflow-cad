# Wiring and electronics

## Harness design in the 3D workspace

Wiring is designed with the parts, in the [part and assembly documents](document-schema.md#wiring).

1. In a part, **Connector** places a named plug and its pins on a face, from a preset or by hand. Click the face or choose it, then set the position.
2. In an assembly, **Wiring** (`W`) opens a panel beside the view. A component whose part has a newer saved revision offers **Use revision N**; pins the new revision no longer has are disconnected. **Open part** opens a component's part.
3. Choose two connectors. Pins with the same label are paired; change any pairing, then connect. Each net gets a signal type and a wire gauge guessed from its pin label, both editable.
4. Each cable run is routed and checked. Waypoints, the cut length and a datasheet bend radius can be set per run. Each cable is drawn in the view as thick as its wires make it, and checked against the parts (below).
5. The panel totals the bill of materials and downloads it as CSV, and downloads a [WireViz](https://github.com/wireviz/WireViz) YAML file of the harness. WireViz is not needed to use MechaFlow and draws no diagram here.

A [library part](part-libraries.md) is used as it is, with the connectors of the version the assembly pins. To wire your own, add the connectors to the part before **Save to my library**; a newer version is taken up with **Review** in the Files view, which disconnects only the wired pins it lacks. Motors and servos in the standard library carry their lead connectors, so a wire can end at the motor. Screws, nuts, washers and bearings have none.

### Wiring library electronics

The [electronics in the library](standard-parts.md#electronics) are wired the same way: a driver lists `Motor and supply side` (VMOT, GND-1, the four coil outputs, VDD, GND-2) and `Control side` (STEP, DIR, EN and the rest), the supply its terminal strip (AC/L, AC/N, FG, -V, +V), the controller its two headers. The pins read as supply, ground, mains or signal (`+V`, `VOUT`, `AC/L` as power; `-V`, `FG` and any GND as ground), so a net takes a sensible wire size by default. Each connector says whether its pinout is the maker's own or generic, and what that rests on. This is wiring, not an electrical check, with one exception: a stepper driver's motor current and supply voltage are compared with the motor and supply wired to it ([driver check](checks.md#stepper-drivers)). A rail's loads are held against its supply or converter, and a fuse against the wire behind it, in the [power budget and fuse](checks.md#power-budget-and-fuse) rows. The rail on each pin is compared with the range it takes in the [voltage and pin rules](checks.md#voltage-and-pin-rules).

### Wiring a library motor

A library motor lists in the panel's Components with its pins, for example `Motor leads: A+, A-, B+, B-`, and is offered under **From** and **To** like any connector. Its connector sits at the lead exit on the body: the back of a motor with a shaft, on its axis, or low on the short end of a servo. The wire leaves the body along the connector's axis, and the cut length, bend check, harness bill of materials and WireViz file treat it as any other end.

Each pinout says how far to trust it. **Pinout from the maker's listing** means the library holds the maker's own leads (the Pololu 37D gearmotor: motor power, then encoder ground, supply and the two channels). **Generic pinout, check the maker's datasheet** means the pins are the usual ones for that kind of motor, with the wire colors, plug style and pin order left out because the library does not hold them: a stepper's two coils `A+ A- B+ B-`, a servo's `SIGNAL V+ GND`, a brushed motor's `M1 M2`, and a Teknic ClearPath's two Mini-Fit connectors, whose pin functions are not recorded. **Why** next to the note shows what each rests on. Lead exit positions are placed from the motor's envelope, not from a maker's drawing.

A project that pinned the first version of a motor keeps it, with no connectors; the Files view offers **Version 2 available**, and **Review** then **Update** brings the pins in.

### The harness as things to buy

The wire and connectors of the wiring are also in **Materials** (Standard parts) and in **Where to buy** (Sourcing), beside the parts, so the parts list is not split in two: `harnessBill` in `src/precision/harness.ts` counts connectors by type and pin count and wire by gauge and colour in millimetres of cut length, from the same routes the Wiring panel's bill uses. Wire for a run with no route cannot be cut to length and is counted apart. The lines carry no price, because the library records none for wire or connectors, and say so. The Materials CSV adds them as `harness` rows, wire in metres of cut length, and its `Unit` column (`pcs` or `m`) says which, so quantities in pieces and metres are not summed together. [Where to buy](sourcing.md#where-to-buy) names electronics and electrical suppliers for them.

### Wiring roles

A wiring role says what a part does in the wiring: controller, power supply, motor rail fuse, emergency stop, motor power relay, servo converter, two motor drivers, their two motors and two end stops, a servo, and a hand and a forearm motion sensor. The one-step wiring and its checks find parts by role, so a design made from no template is wired the same way as the industrial arm.

In **Wiring**, **Which part does what** lists every placed component that has pins, each with a role to choose; roles made for that kind of library part are listed first, and any part may be given any role. The list starts open when library parts made for a role are placed and none has one yet; otherwise, as with parts you made and mean to wire by hand under **Connect**, it starts folded. The **Wiring role** box on a part of the plan tree does the same, also before a part is placed. A role is one part's: choosing it for another part moves it, and each choice is one Undo. The arm template's nodes start with their roles, so the arm needs nothing chosen. An arm design keeps the arm's words (yaw, elbow, gripper servo); any other design says Motor 1, Motor 2 and Servo.

The plan covers no more than that: two stepper channels and one servo, with the supply, fuse, stop and relay ahead of the drivers, and the two motion sensors. A wire to a role that no placed part has waits for it. Anything else is wired by hand under **Connect**. How the role is stored is in [the document schema](document-schema.md#wiring).

### Wiring the whole arm

Once the arm's electronics, motors and servo are placed (Standard parts, then the node's **Choose**), the Wiring panel's **The arm's wiring** section says which wires they call for and joins them in one step, **Wire the arm**, which is one Undo. In a design that did not come from the arm template the section is **Wiring by role** and the button **Wire these parts**. `planArmWiring` in `src/library/armWiring.ts` finds each part by its [wiring role](#wiring-roles) and each pin by what the library says it does (a stepper's `motor coil` pins in order, a driver's `motor supply` and `logic supply` pins, a supply's `+V`), so a different driver or supply of the library is wired the same way. **Review** lists every wire with its pins, gauge, the current each wire is given and where that figure comes from. Nothing is wired to a part that is not placed yet; the section names what is missing, and pressing the button again after placing it joins the rest. A wire you already made is never changed, and one that conflicts with the plan is shown as **Wired differently**. The two motion sensors of a [wrist control](wrist-control.md#wiring) are wired to the controller by the same button, once they are placed.

The plan has: the supply to the fuse; the fuse to the relay's common contact and the stop's first contact; the stop's second contact to the relay coil, so pressing it opens the coil (releasing it closes the contact again and the coil pulls in, so motor power comes back with no reset; the wire's note and the Wiring panel say so, and so does the [stop row](checks.md#the-stop-in-the-power-path)); the relay's normally open contact to both drivers' motor supply and the converter's input (the stop removes all of it); one ground net for the power side and a separate logic ground net, which meet through the controller's ground pins (the checks take the ground pins of one part as one point, as on the board); the converter's 6 V to the servo; four phase wires per motor; the controller's step, direction, reset, sleep, enable and servo signal pins; the 5 V logic supply of a driver that has the pin; and one signal wire per end stop. Wire sizes are 18 AWG for the trunk, 20 for motor phases, the servo and the relay coil (the coil wire is behind the 10 A fuse, which a 22 AWG wire could not be protected by: see the [fuse check](checks.md#power-budget-and-fuse)) and 24 for signals. The currents come from the library's ratings (the supply's rating for the trunk, the motor's rated current per phase, the servo's stall current, the relay coil's current) or, for control signals, an assumed 0.05 A, and the net says which; it is an estimate to be replaced by what you know, and the [wire heat](#wire-heat) check reads it. A figure you type replaces the basis.

The plan reads the arm template's `wiring` map (`data/system-templates.json`) for which of its nodes start with each role and which pin each end goes to, and finds pins by the library's [role keys](standard-parts.md#role-keys). The wires themselves (which ends join, the gauge and the why) are still the arm's, in `src/library/armWiring.ts`.

**Pins that matter** are the pins the plan names. Each reads wired, left alone with a reason, or open. A pin the arm does not use is marked with **Mark unused** and a reason (the document's [`unusedPins`](document-schema.md#wiring)): the plan marks the mains side of the supply, the controller's `VIN` (USB powers it), the drivers' microstep and fault pins, the converter's `VRP`, `EN` and `PG`, the relay's normally closed contact and the end stops' normally closed contact, each with why. **Ask again** removes a mark; wiring a pin to a net drops it. The Checks panel's **Pins that matter are wired or left alone on purpose** row is Not checked while any pin is open, naming them, and Pass when all are accounted for; it does not say the wiring is right, which the [driver check](checks.md#stepper-drivers) and the rest judge from the nets. Whether the stop in that wiring is in the motor power path is a separate, advisory row ([the stop in the power path](checks.md#the-stop-in-the-power-path)).

The harness bill, its CSV and the WireViz file list every net and connector made this way, the cables through the upper arm link and the forearm get openings sized for their bundles ([openings for cables](#openings-for-cables)), and the flex over the yaw and elbow joints is checked like any run. Where a cable's two ends move relative to each other it is checked for the bend over the joint, and the cable's length, bend radius and waypoints are yours to set. Not modeled: an electrical simulation, a schematic or the mains side.

Under it, **Voltage and pin rules** has **Check the rules**, which records the [voltage and pin rules](checks.md#voltage-and-pin-rules) check against the wiring as it is (one Undo). It reads Not checked until then, lists what it found with a fix for each, and says **Out of date** once a net, a pin left alone or a part changes, when the button asks to check again. The same row is in the Checks panel.

[The Wiring panel with the arm wired](screenshots/arm-wiring-1440x900.png).

### How a route is made and checked

The automatic route leaves each connector straight, loops out if the connector faces away, and crosses a revolute or cylindrical joint on its axis when that neither bends the wire harder than going straight across nor makes the route more than half again as long. It is computed with every movable joint at zero, so it does not depend on the pose the assembly was saved in. A joint held [static](document-schema.md#motion) stays where it is.

The checks move the driven and free joints between the two connectors on a sampled grid: through their limits, else through the range a driven joint is asked to cover, else a full turn for a revolute joint. The motion preview moves the wires with the parts. The checks report:

- a cut length too short for the longest path. The automatic length is the longest path plus 10%, rounded up to 5 mm
- a bend tighter than the minimum radius: your value, or else an estimate of 4 cable diameters, 10 where a joint flexes the wire. Cable diameters are estimated from the gauge
- connectors with no position, joints without a travel range, and closed loops of mates, which are not solved

A route is straight segments between points. It does not sag and takes no slack into account. Voltage drop, EMI and flex life are not analyzed, and there is no electrical simulation or PCB design. Heat is estimated from a current the user enters ([below](#wire-heat)).

### Where a cable meets the parts

A cable is drawn at its real thickness: a round bundle of the diameter its wires make together (`bundleDiameterMm` in `src/precision/routing.ts`: 1.2 times the root of the sum of the squared wire diameters, or the one wire's diameter), with a thin line down its middle so it can still be followed inside a part. The wiring panel checks each run against the assembly's exact solids, as the [fit check](assembly-fit.md) does for parts: the bundle along each straight segment is compared in the geometry kernel with every placed component. It is worked out while **Wiring** is open, again whenever the wiring or a part changes, and on **Check against the parts**. The answer is kept for the session, not saved, and is part of the Checks panel.

| State | When |
| --- | --- |
| Fail | The bundle shares material with a part. One row per place, naming the part, how much material it goes through, the face it goes in at and the face it comes out of, and the nearest hole of that part and whether the bundle would fit it. **Show me** marks the material in red and frames it; the part is marked in the tree. |
| Pass | The bundle meets no material anywhere. Where it goes through a hole of a part, the row names the hole and the room it has: the hole must be wider than the bundle by 0.2 mm. |
| Not checked | Not asked yet or being worked out; the kernel failed; or a part could not be built or compared. It is never Pass while a part was left out. A cable that already fails still fails. |
| Out of date | A cable, its route, a wire's gauge, a part, a placement or a mate changed after the check. |

What it does not do: the cable is compared as the assembly stands, along the polyline between its waypoints with the corners left sharp, not swept through the joints' travel. A cable that rests on a part, such as one running out of a connector on a face, touches it without sharing material and is fine. Holes are read from the displayed triangles of each part, as the fit check reads them. A Fail says where an opening is needed and how wide; [Openings for cables](#openings-for-cables) proposes it.

Each place a run meets a part is kept as a crossing (`WireCrossing` in `src/precision/wireFit.ts`): the run and its segment, the part, where the middle of the wire enters and leaves it in the world, the face on each side (the part's own face key, label, point and outward normal) and the nearest existing hole. A hole or groove proposed for a crossing reads its position and size from there.

![The cable drawn at its real thickness, marked red where it goes through the upper arm link](screenshots/wiring-cable-through-part.png)

### Openings for cables

Where a cable goes through a part with no opening, MechaFlow proposes one as a review in the Proposals queue. Under **Openings for cables** in the Wiring panel, **Pin a point on a part** and click the part in the view: a ring marks the point, and the panel lists where the cables cross that part, the nearest to the pin first, from the crossings above. Each place that has no opening offers what fits, and nothing changes until the review is accepted:

| The cable | What is offered |
| --- | --- |
| Goes through a wall (it sinks into the material over its whole thickness) | **Review a hole**: a round hole drilled square to the face it goes in at, through the wall at the middle of where the cable is in the material. Its diameter is the bundle plus the 0.2 mm W1 asks of an opening, rounded up to a tenth of a millimetre (3.4 mm for the 3.15 mm bundle of the episode's three wires); at a slant it is wider, by the bundle's longer shadow and its lean over the wall. A hole is not offered where the cable crosses more than 45 degrees from square: move a waypoint. It goes through the part where the wall is the last of it, and is 0.5 mm deeper than the wall where it is not. |
| Lies along a surface (it sinks in by less than 0.9 of its thickness) and runs along an axis of the part | **Review a groove**: a straight cut as wide as the hole would be, centred on the cable, along that axis. A cut here follows one direction only, so it runs the whole length of the part along it, not only where the cable meets it. A cable at a slant to the axes gets none. |
| Already goes through a hole wide enough | Nothing: the hole is named, with the room the cable has. |
| Is blocked beside a hole that is wide enough | Nothing: the hole is named, with how far out of line the cable is. Move a waypoint to it. |
| Goes through a standard library part | Nothing: a library part is used as it is. Move a waypoint. |

The review revises the part, as a screw change does: the part gets its next revision with the hole (or a sketch and a cut), every component that places it follows, and saved copies of it in the project follow, unsaved. Accepting is one step that Undo takes back whole. The drawing of the part is made from its solid, so the hole callout (`Ø3.4 THRU`) appears with no edit and the groove shows in its views. The assembly's cable check, read again, passes and names the new hole. Before a review is offered, the part is built with the opening and the cable is checked against it, so one that would not clear the cable is refused with the reason.

The review also says what it is for, what the new opening leaves of the face around it (the distance from the hole's rim to the nearest edge or other hole of the face, which is a fact, whatever a process says of it), and what the part's [process rules](process-rules.md) find with it that they did not without it, such as a wall thinner than the printer's limit between the hole and an edge or a screw hole. A part with no process chosen says the rules did not look.

Where no current is entered for the wires, heat is not looked at, and the review says so. Where one is, a wire that warms a plastic part asks the opening for more room ([wire heat](#wire-heat)): the size comes from `holeDiameterMm` and `grooveWidthMm` in `src/precision/wirePassage.ts`, which take a `PassageAllowance` (extra room, and why) that `heatAllowance` in `src/precision/wireHeat.ts` sets from the wires' current and the part's material. The review's rationale gives the reason, or says the heat was looked at and asked for nothing more. The features it adds carry a `wirePassage` mark in their metadata (the kind, the bundle and the run), so a part can say which of its openings are for cables.
### Wire heat

A wire that carries current warms, and a plastic part has a temperature it softens at. Each net in the Wiring panel has a **Current** field (amperes or milliamperes, per wire of the net) and an **Insulation** rating. The **Cable heat** row of each run, in the panel and in Checks, is an estimate of how warm the warmest wire gets and whether the part it goes through can take it. It is an estimate from a published table, not a thermal simulation, and it says so.

| State | When |
| --- | --- |
| Not checked | A wire of the run has no current entered (enter 0 for one that carries none worth heating), has a gauge or insulation the ampacity table does not list, or the cable has not been compared with the parts yet, or a part it goes through has no material or a material with no temperature limit. It is never Pass while any of that is so. |
| Pass | Every wire has a current and a rating, no wire is over its allowance, and each part the cable goes through takes the heat: the wire is at least 10 degrees under the material's limit, or the part's opening is wide enough that air carries the drop. |
| Fail | A wire carries more than the table allows (it would run hotter than its insulation is rated for), or the wire is within 10 degrees of a part's heat limit (or over it). The row gives a larger opening and a sleeve or grommet, with the working. |
| Out of date | A current, a gauge, an insulation rating, a route, a placement or a part (and so its material) changed after the cables were compared with the parts. |

**Where the ratings come from.** `data/wire-ratings.seed.json`, read by `src/precision/wireRatings.ts`, holds the *Base Ampacities* table of Allied Wire & Cable, a GCG company, "Ampacities and Correction Factors" (https://www.awcwire.com/customersupport/techinfo/ampacities-and-correction-factors, read 2026-12-17): the current each AWG size carries as one of no more than three current-carrying conductors, for 105 °C, 200 °C and 250 °C insulation, in 40 °C air. The page bases its tables on the 1999 National Electrical Code (articles 310-15 to 310-84) and on Neher and McGrath, AIEE paper 57-660 (1957), and says they are a starting point. It lists 24 to 4 AWG, so a 26 AWG or 28 AWG data wire has no rating and reads Not checked rather than getting one made up. It has no 60, 75 or 90 °C column: a PVC wire rated 80 °C is not in it, and choosing 105 °C for one overstates what it carries. The same page prints the factor for more than three current-carrying conductors (4 to 6: 0.8, 7 to 9: 0.7, 10 to 20: 0.5, and so on), which is applied to a run's wires.

**How warm a wire gets.** The table gives the current at which a wire reaches its insulation's rating in 40 °C air. Heat made in a wire goes with the square of the current, so at a smaller current it rises by that share of the rated rise:

> temperature = 40 °C + (insulation rating - 40 °C) × (current ÷ allowed current)²

This is the usual first-order approximation (heat made goes with the square of the current, heat lost with the rise above the air), the one ampacities are derated for ambient temperature with. It is for a wire in a cable, in the table's 40 °C air, and it does not use the page's own ambient correction factors. A wire given more current than the table allows is hotter than its insulation is rated for, which is a Fail on its own. The ambient is the table's 40 °C; a cooler room makes the estimate high.

**Against a part.** The limit of the material a cable goes through is the catalog's heat deflection temperature for a plastic (PETG 70 °C, PLA 55 °C, SLA resin 55 °C, PA12 95 °C, carbon-fiber nylon 120 °C) and the service temperature limit for a metal (`schema/materials.json`). The wire is kept 10 degrees under it, an allowance for the table being a starting point (`HEAT_MARGIN_C` in `src/precision/wireHeat.ts`). A wire warmer than that is given:

- **A larger opening.** The air between the bundle and the wall of a hole carries heat by conduction: the temperature drops by `q ln(D ÷ d) ÷ (2π k)`, with `q` the heat the cable's wires make each metre (current squared times the resistance of copper at the wire's temperature), `d` the cable's diameter, `D` the hole's and `k` = 0.0263 W/(m·K) for still air. Solving for the drop the wire needs gives `D = d × e^(2π k drop ÷ q)`. It takes the wall to carry the heat away and leaves out moving air, so treat it as a minimum. Where the part already has an opening that wide the check passes. The opening the check suggests is sized in the one place that sizes an opening for a cable, the hole a review proposes (`holeDiameterMm`): the cable, its clearance, and what the heat asks for beyond that, rounded up to a tenth of a millimetre; and the review of a hole or groove for the cable takes the same extra room.
- **A sleeve or grommet** in the opening, rated for at least the wire's temperature, so the plastic does not touch it. A thicker wire, which runs cooler, also answers it.

![A warm 20 AWG wire through a PETG part: the row says how warm, what the plastic takes, an opening or a sleeve, and opens onto its working](screenshots/wire-heat.png)

For a warm 20 AWG wire (two of them at 10 A, 105 °C insulation) through PETG: 78.5 °C against 60 °C, so the opening should be at least about 4 mm across for the 2.7 mm cable, or a sleeve rated for 79 °C.

Copper is taken as annealed copper (resistivity 1.7241e-8 ohm metres at 20 °C, IEC 60028 and ASTM B193; temperature coefficient 0.00393 per kelvin, ASTM B193); wire size is the AWG definition (ASTM B258); the conductivity of air is for 300 K from Incropera and DeWitt, *Fundamentals of Heat and Mass Transfer*, table A.4. Temperatures and currents are shown through `src/units` (°C or °F, A or mA), and a rise in temperature is converted as a difference (10 °C more is 18 °F more). Each figure is under **How it was worked out** on the row.

**What it does not do.** It is not a thermal simulation: no heat spreading in the part, no air moving, no wires bundled tightly against it beyond the table's factor, no wire resting on a part with no hole (only the parts a cable goes through are judged), and no change of the temperature with a different room. Hole sizing for the Proposals queue reads the opening this gives: `openingForHeat` and `judgeHeat` in `src/precision/wireHeat.ts`.

## Cockpit wiring

The desktop MVP also includes a wiring and electronics pass for the robot design cockpit. It is intended to make harness impacts visible while users author the same assembly, BOM, manufacturing, import/export, and solver-readiness workflows.

## What is modeled

The backend project schema includes:

- Electronics components mounted to parts, including PCBs, sensors, service disconnects, and connector accessories.
- Connectors with pin count, part linkage, component linkage, pin labels, and basic voltage/current rating fields when known.
- Wire segments with conductor count, AWG, estimated length, endpoint references, and harness BOM item links.
- Wiring routes with endpoint connectors, route points, linked wire segments, linked electronics components, minimum clearance, bend radius, service-loop slack, and optional WireViz diagram references.
- Visual authoring metadata for locally created connector placeholders and route polylines. Browser-created routes are persisted as normal project wiring data and remain review-required until real electrical and CAD workers validate them.
- Wiring rule sets with explicit clearance, bend-radius, and service-loop thresholds.

## API surface

Use the local FastAPI backend:

```bash
uvicorn mechaflow_api.main:app --reload
```

Useful endpoints:

- `GET /api/projects/sample/wiring-electronics` returns panel-ready project wiring, electronics, BOM, route, rule, and review data.
- `GET /api/projects/sample/electronics-components` returns mounted electronics component records.
- `GET /api/projects/sample/wire-segments` returns wire segment records.
- `GET /api/projects/sample/wiring-rules` returns route screening thresholds.
- `GET /api/projects/sample/wiring-routes` returns route geometry and endpoint metadata.
- `POST /api/projects/sample/wiring-review` runs the deterministic MVP wiring review.

Project file export and import include the wiring and electronics fields because they are part of the `Project` schema. Import rejects inconsistent non-empty route lists, such as a route that references a missing wire segment.

## Review scope

The MVP review is deterministic and honest about its limits:

- `pass` means the recorded project data passes the local heuristic checks only.
- `warning` means recorded clearance, bend radius, service-loop, or similar values are below an MVP threshold.
- `review_required` means required route, connector, geometry, rule, or BOM evidence is missing.

The review does not validate exact electrical behavior. Current rating, voltage drop, EMI, flex life, moving-joint sweeps, standards compliance, and real CAD clearances remain review-required unless explicit data and workers are added later.

## Desktop demo path

Run the desktop-openable demo:

```bash
npm run desktop:open
```

In the cockpit:

1. Select a mechanical or electronics-linked part from the canvas or part tree.
2. In Design mode, choose another part in `Wire to` and click `Route visible wire` to create a cyan route polyline.
3. Open the "Wiring and electronics" panel.
4. Review the simple route diagram, route summary, connectors, linked electronics, wire segments, harness BOM additions, and evidence list.
5. Use import/export to confirm the project file carries wiring/electronics data.

WireViz remains an integration boundary. The MVP records `wireviz://` diagram references and normalized harness data, but it does not require WireViz to be installed or generate diagrams during local checks.
