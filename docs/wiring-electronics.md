# Wiring and electronics

## Harness design in the 3D workspace

Wiring is designed with the parts, in the [part and assembly documents](document-schema.md#wiring).

1. In a part, **Connector** places a named plug and its pins on a face, from a preset or by hand. Click the face or choose it, then set the position.
2. In an assembly, **Wiring** (`W`) opens a panel beside the view. A component whose part has a newer saved revision offers **Use revision N**; pins the new revision no longer has are disconnected. **Open part** opens a component's part.
3. Choose two connectors. Pins with the same label are paired; change any pairing, then connect. Each net gets a signal type and a wire gauge guessed from its pin label, both editable.
4. Each cable run is routed and checked. Waypoints, the cut length and a datasheet bend radius can be set per run. Each cable is drawn in the view as thick as its wires make it, and checked against the parts (below).
5. The panel totals the bill of materials and downloads it as CSV, and downloads a [WireViz](https://github.com/wireviz/WireViz) YAML file of the harness. WireViz is not needed to use MechaFlow and draws no diagram here.

A [library part](part-libraries.md) is used as it is, with the connectors of the version the assembly pins. To wire your own, add the connectors to the part before **Save to my library**; a newer version is taken up with **Review** in the Files view, which disconnects only the wired pins it lacks. Motors and servos in the standard library carry their lead connectors, so a wire can end at the motor. Screws, nuts, washers and bearings have none.

### Wiring a library motor

A library motor lists in the panel's Components with its pins, for example `Motor leads: A+, A-, B+, B-`, and is offered under **From** and **To** like any connector. Its connector sits at the lead exit on the body: the back of a motor with a shaft, on its axis, or low on the short end of a servo. The wire leaves the body along the connector's axis, and the cut length, bend check, harness bill of materials and WireViz file treat it as any other end.

Each pinout says how far to trust it. **Pinout from the maker's listing** means the library holds the maker's own leads (the Pololu 37D gearmotor: motor power, then encoder ground, supply and the two channels). **Generic pinout, check your motor's datasheet** means the pins are the usual ones for that kind of motor, with the wire colors, plug style and pin order left out because the library does not hold them: a stepper's two coils `A+ A- B+ B-`, a servo's `SIGNAL V+ GND`, a brushed motor's `M1 M2`, and a Teknic ClearPath's two Mini-Fit connectors, whose pin functions are not recorded. **Why** next to the note shows what each rests on. Lead exit positions are placed from the motor's envelope, not from a maker's drawing.

A project that pinned the first version of a motor keeps it, with no connectors; the Files view offers **Version 2 available**, and **Review** then **Update** brings the pins in.

### How a route is made and checked

The automatic route leaves each connector straight, loops out if the connector faces away, and crosses a revolute or cylindrical joint on its axis when that neither bends the wire harder than going straight across nor makes the route more than half again as long. It is computed with every movable joint at zero, so it does not depend on the pose the assembly was saved in. A joint held [static](document-schema.md#motion) stays where it is.

The checks move the driven and free joints between the two connectors on a sampled grid: through their limits, else through the range a driven joint is asked to cover, else a full turn for a revolute joint. The motion preview moves the wires with the parts. The checks report:

- a cut length too short for the longest path. The automatic length is the longest path plus 10%, rounded up to 5 mm
- a bend tighter than the minimum radius: your value, or else an estimate of 4 cable diameters, 10 where a joint flexes the wire. Cable diameters are estimated from the gauge
- connectors with no position, joints without a travel range, and closed loops of mates, which are not solved

A route is straight segments between points. It does not sag and takes no slack into account. Current rating, voltage drop, EMI and flex life are not analyzed, and there is no electrical simulation or PCB design.

### Where a cable meets the parts

A cable is drawn at its real thickness: a round bundle of the diameter its wires make together (`bundleDiameterMm` in `src/precision/routing.ts`: 1.2 times the root of the sum of the squared wire diameters, or the one wire's diameter), with a thin line down its middle so it can still be followed inside a part. The wiring panel checks each run against the assembly's exact solids, as the [fit check](assembly-fit.md) does for parts: the bundle along each straight segment is compared in the geometry kernel with every placed component. It is worked out while **Wiring** is open, again whenever the wiring or a part changes, and on **Check against the parts**. The answer is kept for the session, not saved, and is part of the Checks panel.

| State | When |
| --- | --- |
| Fail | The bundle shares material with a part. One row per place, naming the part, how much material it goes through, the face it goes in at and the face it comes out of, and the nearest hole of that part and whether the bundle would fit it. **Show me** marks the material in red and frames it; the part is marked in the tree. |
| Pass | The bundle meets no material anywhere. Where it goes through a hole of a part, the row names the hole and the room it has: the hole must be wider than the bundle by 0.2 mm. |
| Not checked | Not asked yet or being worked out; the kernel failed; or a part could not be built or compared. It is never Pass while a part was left out. A cable that already fails still fails. |
| Out of date | A cable, its route, a wire's gauge, a part, a placement or a mate changed after the check. |

What it does not do: the cable is compared as the assembly stands, along the polyline between its waypoints with the corners left sharp, not swept through the joints' travel. A cable that rests on a part, such as one running out of a connector on a face, touches it without sharing material and is fine. Holes are read from the displayed triangles of each part, as the fit check reads them. Nothing yet adds a hole or groove: a Fail says where one is needed and how wide.

Each place a run meets a part is kept as a crossing (`WireCrossing` in `src/precision/wireFit.ts`): the run and its segment, the part, where the middle of the wire enters and leaves it in the world, the face on each side (the part's own face key, label, point and outward normal) and the nearest existing hole. A hole or groove proposed for a crossing reads its position and size from there.

![The cable drawn at its real thickness, marked red where it goes through the upper arm link](screenshots/wiring-cable-through-part.png)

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
