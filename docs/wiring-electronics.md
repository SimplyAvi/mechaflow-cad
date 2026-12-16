# Wiring and electronics

## Harness design in the 3D workspace

Wiring is designed with the parts, in the [part and assembly documents](document-schema.md#wiring).

1. In a part, **Connector** places a named plug and its pins on a face, from a preset or by hand. Click the face or choose it, then set the position.
2. In an assembly, **Wiring** (`W`) opens a panel beside the view. A component whose part has a newer saved revision offers **Use revision N**; pins the new revision no longer has are disconnected. **Open part** opens a component's part.
3. Choose two connectors. Pins with the same label are paired; change any pairing, then connect. Each net gets a signal type and a wire gauge guessed from its pin label, both editable.
4. Each cable run is routed and checked. Waypoints, the cut length and a datasheet bend radius can be set per run.
5. The panel totals the bill of materials and downloads it as CSV, and downloads a [WireViz](https://github.com/wireviz/WireViz) YAML file of the harness. WireViz is not needed to use MechaFlow and draws no diagram here.

A [library part](part-libraries.md) is used as it is, with the connectors of the version the assembly pins. To wire your own, add the connectors to the part before **Save to my library**; a newer version is taken up with **Review** in the Files view, which disconnects only the wired pins it lacks. Standard library parts list no connectors, so they cannot be wired yet.

### How a route is made and checked

The automatic route leaves each connector straight, loops out if the connector faces away, and crosses a revolute or cylindrical joint on its axis when that neither bends the wire harder than going straight across nor makes the route more than half again as long. It is computed with every movable joint at zero, so it does not depend on the pose the assembly was saved in. A joint held [static](document-schema.md#motion) stays where it is.

The checks move the driven and free joints between the two connectors on a sampled grid: through their limits, else through the range a driven joint is asked to cover, else a full turn for a revolute joint. The motion preview moves the wires with the parts. The checks report:

- a cut length too short for the longest path. The automatic length is the longest path plus 10%, rounded up to 5 mm
- a bend tighter than the minimum radius: your value, or else an estimate of 4 cable diameters, 10 where a joint flexes the wire. Cable diameters are estimated from the gauge
- connectors with no position, joints without a travel range, and closed loops of mates, which are not solved

A route is straight segments between points. It does not sag, takes no slack into account, and is not checked for collisions with solids. Current rating, voltage drop, EMI and flex life are not analyzed, and there is no electrical simulation or PCB design.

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
