# Part and assembly document schema

The 3D workspace and the backend share one schema for Part and Assembly documents (`.mfpart.json`, `.mfassembly.json` and browser storage). The current version is `2.55`.

It is separate from the cockpit's [project file](project-files.md) (`.mfcad.json`), which keeps its own format.

## Where it lives

| File | Role |
| --- | --- |
| `backend/mechaflow_api/documents.py` | The source: Pydantic models, referential checks and the version reader. Also served by `GET /api/schemas`. |
| `schema/document.schema.json` | Generated from the models. The frontend validates shape against it. |
| `schema/materials.json` | Generated material catalog: density, stiffness, strength, temperature limits and compatible processes. The workspace rolls mass up from it and compares materials with it. |
| `src/precision/documents.ts` | The matching TypeScript types and document commands. |
| `src/precision/documentFile.ts` | Frontend reader: shape from the schema, then referential and profile checks. |
| `tests/fixtures/documents/` | Files both test suites read, including saved documents of every earlier version and the invalid cases both sides must reject. |

After changing a model, run `python scripts/generate_document_schema.py`, update the TypeScript types, and add any new referential rule to both readers with a case in `invalid-cases.json`.

Both sides check types, ranges, unknown fields, identities and references. Only the frontend checks profile geometry (self-crossing, zero area), because that needs the modeling kernel.

## Shape

Lengths are millimetres and angles radians; `units` only chooses how they are displayed.

- **File**: `format`, `schema_version`, `document`, `metadata`, `extensions`.
- **Part**: identity (`id`, `definitionId`, `revision`, `versionId`), `origin`, `datumPlanes`, ordered `features` (sketches are features of kind `sketch`, so their order in history is kept; see below), `body` (identity and color of the derived solid; meshes are never stored), `ports`, `material`, `source` (`custom` or `library`), `proposals` (below), optional `studies` and `decisions` (below), once a process is chosen, `manufacturing` ([process setup](#process-setup)), once decided, `fabrication` ([fabrication steps](#fabrication-steps)) once the user changes something about it, [`drawing`](#drawing-setup) and, when the user requires it, `onePiece` with a `reason` that may be empty: the part is not to be split to fit a machine ([printer size](process-rules.md#printer-size)), and, when the user weighed the real part, `measuredMassKg` ([weights](weights.md)). A standard part has neither.
- **Assembly**: an optional `brief` (below), `parts` (the exact part versions pinned), `instances` (`positionMm`, XYZ Euler `rotationRad`, `grounded`), `mates`, `nodes` (the system tree, below), `nets` and `routes` (wiring, below), optional [`assumptions`](#analysis-assumptions), `relationships`, `proposals` (below), optional `studies` and `decisions` (below).

A `library` source names its `libraryId` (`mechaflow-standard`, or `mechaflow-user` for your own [library](part-libraries.md)), item and version. A standard part's solid is an imported primitive; a `stack` primitive (coaxial circle, hexagon or square sections, each optionally bored, or a solid cone) draws screws, pins, nuts, washers and motors. An instance may hold a `demand`: what the design asks of a library part, checked against its rating as described in [standard parts](standard-parts.md).

A sketch lies on one datum plane (`planeId`), or, with `planeId: null`, on a flat `face` of the solid, named by a `FaceReference` as it is at that point of the history. It holds `points`, `entities` (line, arc, circle), driving `dimensions` (distance, point-line, line-line, diameter, angle) and `constraints`, whose `refs` name points and entities; the id `origin` stands for the plane's fixed origin. Since `2.44` a `point-line` dimension holds `point` off `line`, run on past its ends if need be, and a `line-line` dimension holds lines `a` and `b` that far apart and parallel; neither records which side, which the geometry shows. A distance is straight from `start` to `end`, unless its `axis` is `u` or `v`: then it is measured across or up the sketch alone, and `end` stands `valueMm` further along that axis than `start`, so the value also says which side it is on. Stored geometry agrees with every dimension, within the solver's precision. A line marked `construction` is a centerline: it guides the sketch or is a revolve's axis, and is never part of the profile. An extruded, revolved or cut sketch is one loop of edges joined by shared points or coincidence constraints, in any order, or a circle. Further circles inside that outline are holes through the solid; with no edges, the largest circle is the outline. The frontend refuses holes that leave the outline, touch it or touch each other.

### Sketches and features

An `extrude` (`sketchId`, `depthMm`) sweeps a profile straight out of its plane. A `revolve` (`sketchId`, `axisId`, `angleDeg` over 0 and up to 360) turns a profile about a line of its own sketch, out of the plane the way an extrusion would go; the profile stays on one side of the line. The first extrude, revolve or loft makes the solid and is named by `body`; each later one is a boss joined to it, so a part is still one solid. A `loft` (`sketchIds`, 2 to 50 of them, since `2.36`) blends smoothly through closed sketches on separate planes, in the order listed. A sketch is used by one feature. An `imported-primitive` is a part's only solid and nothing adds to it.

After the first extrude, revolve or loft, `cut`, `hole`, `fillet` and `chamfer` features change the solid, in history order. A cut names its own sketch; `depthMm: null` means through all. A cut from a datum plane goes the way the plane faces, and one from a face goes into the part. A hole starts on a `FaceReference` at a point `at` on that face. Fillets and chamfers list `EdgeReference`s. References name faces and edges by the feature that made them, never by kernel order; see [geometry kernel](geometry-kernel.md).
A mate joins two instances (`ends`), each with an optional `portId` and a connector `frame` (`originMm`, `zAxis`, `xAxis`) in that part's coordinates. See below.

Every object rejects unknown fields. Free-form data belongs in a `metadata` or `extensions` object.

### Planes, patterns and threads

A `plane` feature is a datum plane of the user's own. Its `definition` is either `offset` (a signed `offsetMm` along the normal `from` a datum plane or earlier plane, or `from` a flat face) or `points` (three of: a `corner` of the solid, named by the faces that meet there, or a `sketch-point` of an earlier sketch). A sketch's `planeId` names a datum plane or an earlier plane feature. A plane may come before the extrusion when it needs no face.

A `pattern` copies earlier cuts, holes and patterns named in `sources`. Its `layout` is `linear` (`along` a part axis `x`, `y`, `z` or a straight edge, a signed `spacingMm`, a `count` that includes the original, and an optional `second` direction), `circular` (`around` a part axis or the axis of a round face, `count`, and `angleDeg`, where 360 spaces the copies all the way round) or `mirror` (`about` a datum plane, earlier plane or flat face).

A `thread` is cosmetic: it names a round face, a standard `designation` such as `M5x0.8` or `1/4-20 UNC`, the major `diameterMm`, the `pitchMm` and a `lengthMm` (`null` for the whole face), with `fromFarEnd` to measure a shorter one from the other end. It changes no geometry, so another feature can read the size and length of the thread on a hole without measuring anything.

A circle entity with `construction: true` guides other geometry, as a polygon's circle does, and is never part of the profile. A cut with `reversed: true` runs against its sketch plane's normal.

### Standard screws and pins

A screw is named by a reference into the fastener tables: `component: 'screw'`, its `type`, its `thread` designation (such as `M5x0.8`, `1/4-20 UNC` or `ST4.2`), its `lengthMm` and its strength `grade`. A pin is named the same way (2.39): `component: 'pin'`, its `type` (`dowel-hardened`, ISO 8734; `dowel`, ISO 2338; `clevis`, ISO 2341), its `diameterMm`, its `lengthMm` and the `grade` of its steel (`hardened`, `St` or `A1`). Sizes and strengths are never stored in a document; they are read from the cited table (see [standard parts](standard-parts.md#a-hole-made-for-a-screw)), so a reference cannot drift from its standard.

A `hole` may carry a `standard`: the reference, with `lengthMm: null` when the length is left to suit the joint, and a `fit`. A screw's fit is `close`, `normal` or `loose` clearance, `tapped`, or `pilot` for a self-tapping screw; a pin's is `press` (an H7 hole), `slip` (E7) or, for a clevis pin, `clearance` (H11). Since `2.34` a screw's hole may also carry a `seat` (`counterbore` for a socket head or `countersink` for a countersunk screw, never on a `tapped` or `pilot` hole; its sizes come from the table). An optional `check` states the `shearN` across the screw or pin and the number of shear `planes` (`null` for as drawn). A screw's also says whether they cross the `threads` or the `shank`; a pin's may carry a `strengthMpa`, a shear strength in place of the table's. The hole keeps its own `diameterMm`; a reference applies only while the diameter is the one its standard gives (a pin's is its nominal size), so a diameter typed by hand names neither.

### Inserts, rivets, springs and couplings

Since `2.43` the same kind of reference names the other standard parts (see [standard parts](standard-parts.md)). A threaded insert is `component: 'insert'` with the `thread` it gives and its `lengthMm`; a blind rivet `component: 'rivet'` with `diameterMm`, `lengthMm` and `strengthClass` (`L` or `H`, ISO 15977); a die spring `component: 'spring'` with its ISO 10243 `series` (`light`, `medium`, `heavy` or `extra-heavy`), `holeMm` and `lengthMm`; a jaw coupling `component: 'coupling'` with `sizeMm`, `boreMm`, `matingBoreMm` and the `spider` grade (`92Y` or `98R`). A hole's `standard` may be an insert, a rivet (`lengthMm: null` to suit the joint) or a spring. Their `check` states the `axialN` that would pull an insert out (with an optional `strengthMpa`, the yield strength of the part), the `shearN` across a rivet, or the `axialN` on a spring. A coupling is never a hole.

A `coupling-seat` (since `2.43`) is a modifier on a round `face`: the end of a shaft turned to take one hub of a coupling, `fromFarEnd` for the other end. Its `standard` is `component: 'coupling'` with `sizeMm` and `boreMm`.

A `fastener` feature is a standard screw, pin, insert, rivet, spring or coupling modeled as its own part. It is the whole solid of that part: no modifier can follow it.

A placed screw or pin may carry a `shearPlane`: `count` (`null` to count them from the joint), `through` (`shank` for a pin) and, for a pin, an optional `strengthMpa`.

### Keyways and ring grooves

A `keyway` and a `ring-groove` each name a round `face`, the distance `atMm` from one end of it (`fromFarEnd` for the other) and a `standard`: a reference, as for a screw, that holds no section or groove sizes (see [shafts](shafts.md)). A keyway's reference has `component: 'key'`, its `standard`, `form`, `lengthMm` and steel `grade`; `angleDeg` turns it about the axis, and `bore: true` marks a hub's keyseat, which runs the whole bore whatever `atMm` says. A ring groove's has `component: 'retaining-ring'` and its `standard`: `din471` on a shaft, or (since `2.43`) `din472` in a bore.

Either may carry a `check`: a key's `torqueNm`, or a ring's `axialN` and `abutment` (`sharp` or `chamfered`), with any yield strengths stated in place of the defaults.

### Seal grooves

A `seal-groove` is a modifier on the `face` it is cut in. Its `seal` is a reference: `series: 'as568'` with a `dash`, `series: 'metric'` with `crossSectionMm` and `insideDiameterMm`, or `series: 'cord'` with `crossSectionMm`. Its `placement` is `on: 'face'`, with its center `at`, a `path` (`circle`, with an optional `diameterMm`, or `rectangle` with `lengthMm`, `widthMm` and `cornerRadiusMm`, which takes cord) and the `pressure` side (`internal` or `external`); or `on: 'round'`, with `offsetMm` from one end of a shaft or bore to the middle of the groove and an optional `fromFarEnd`. `depthMm`, `widthMm`, `gapMm` and `squeeze` (`minPercent`, `maxPercent`, either without the other) are only there when typed over: what is left out is read from the seal's table, so a groove follows its seal (see [seal grooves](seals.md)).

### Bearing seats

A `bearing-seat` (since `2.42`) names a `face`, a `seat` (`bore` or `shaft`), `rotating` (`shaft` or `housing`: which side turns under the load, which decides the fits) and a `standard` with `component: 'bearing'` and the basic `designation`, such as `608`. It holds no sizes (see [bearing seats](bearing-seats.md)). A `bore` has `at`, the centre on the flat face as for a hole, and an optional `depthMm` of the bore behind the shoulder (absent is through). A `shaft` has `atMm`, how far the journal runs past the bearing from one end of the round face, with `fromFarEnd` for the other. Either may carry a `check` with `radialN`, `axialN` and an optional `strengthMpa`.

## Process setup

`manufacturing` is optional on a part, and a standard part has none; a part of your own library keeps the one it was saved with. Every form has `process` and `buildDirection`, a unit vector in the part's coordinates: up from the print bed, the tool direction, the sheet normal or the mold's pull.

| `process` | Also holds |
| --- | --- |
| `fdm`, `sla`, `sls` | `layerHeightMm`, `infillPercent` for `fdm` only, and optionally `machine` |
| `cnc-milling`, `sheet-metal` | optionally `machine` |
| `sand-casting`, `injection-molding` | `feedstock`, a row of that process's rule table |

`machine` is a copy of the printer or machine profile the part is checked against: `id`, `name`, `process` (the same as the setup's), `materials` and `limits`. Each limit is a `value` with `source`, either the title and address of the page it was read from or null for a value the user entered. Without `machine` the process's generic built-in profile applies. What follows from the record is in [process rules](process-rules.md) and is never stored.

## Fabrication steps

A custom part's optional `fabrication` lists what is done to it besides forming it, at most one record per aspect, identified by it: `heat-treatment`, `finish` or `marking`, each with a `choice`. A standard part has none. The [process label](fabrication.md) is worked out from these, the material and `manufacturing`, and is never stored.

## Drawing setup

`drawing` is optional on a part of your own, and a standard part has none. It holds only what the user decided about the part's [2D drawing](drawings.md): `projection` (`first-angle` or `third-angle`), `sheet` (`auto`, `A4` or `A3`), `generalTolerance` (an ISO 2768-1 class `f`, `m`, `c`, `v` or null), the notes `surfaceFinish`, `finish`, `heatTreatment` and `notes` (a blank `finish` or `heatTreatment` is drawn from the part's `fabrication`), the ids of generated dimensions `hidden` from the sheet, dimensions `added` by the user (`axis`, `start`, `end`, naming positions of the part) and `tolerances` written after single dimensions. Views and dimensions are generated from the solid and never stored. Positions and dimensions are identified through the face names features give, so they follow a parameter edit; an entry whose face is gone is kept and reported on the drawing.

## Design brief

A design started from "What are you building?" or a starter, or given a requirement by hand, records `brief` on its assembly: the user's `statement` (empty when nothing was said), the `templateId` of the domain template that asked the questions (null when none applies), and `requirements`. Each requirement has a stable `id`, a `label`, a `value` in the `unit` the user used, and a `provenance`:

| Provenance | Meaning |
| --- | --- |
| `user-stated` | The user typed the value or picked the answer. |
| `inferred` | Read out of their words, such as the kind of arm from "pick and place". |
| `defaulted` | Left blank, so the template's assumption applies. |

Templates are data in `src/intent/templates.ts`. A cockpit project keeps the same object in `metadata.design_brief`.

## Analysis assumptions

An assembly may hold `assumptions`: the figures its [screening analyses](analyses.md) rest on that the user set, such as a drag coefficient. Each has the registry's `id`, a `label`, a finite `value` in `unit` (null where it has none) and the user's `reason`, which may be empty. Ids are unique. A figure not listed follows the registry's default, and removing a record puts it back. Requirements stay on the design brief.

## Reference links

An assembly may hold `referenceLinks`, each cross-referencing one requirement of its `brief` against one entry of the [reference index](reference-index.md):

- `requirementId` names a requirement; a requirement links to the same entry at most once.
- `reference` is a copy of the entry's citation (`entryId`, `kind`, `issuingBody`, `identifier`, `edition`, `title`, `url`). A design opened where the index lacks the entry still says what it was checked against, and which edition. Summaries and attached files stay in the index.
- `state` is `not-checked`, `meets`, `does-not-meet` or `not-applicable`. Every state but `not-checked` needs a `reason`.

## System tree

An assembly's `nodes` say what the design is made of. It is separate from how it is put together: a node needs no instance and no mate.

Each node has an `id`, a `parentId` (null at the top), a `kind` (`subassembly` or `part`), a `name`, a `role` sentence and a `fidelity` target (`placeholder`, `approximate` or `detailed`) with `fidelitySource` (`template` or `user`). A `part` node's `part` pins a part in `parts`, which may still have no solid; a standard part has a `library` source. A parent is a subassembly listed before its children. `origin` records the `templateId`, `templateVersion` and `nodeKey` that produced the node, and the `requirementIds` of the `brief` that bear on it.

A template may carry a `wiring` map (the industrial arm's does): which plan nodes start with each [wiring role](#wiring) (a node proposed under one of those keys, in any template, carries it as `wiringRole`), and the pin each wire end goes to, by library pin role or by the pin's own name where the template chooses it. It is read strictly with the rest, and a node key or a role it names that does not exist fails loudly.

The templates are data in `data/system-templates.json` (industrial arm, human arm, jointed hand, robot gripper, car), read strictly by `src/precision/systemTemplates.ts`. `src/precision/systemTree.ts` turns a brief into one proposal per node, so nothing is added until it is accepted. A template's `standardItems` name kinds of bought part, pinned as items of the `mechaflow.system-templates` library with no size or supplier; choosing a part from the [standard-parts library](standard-parts.md#the-part-tree) replaces one with a real item. A template node with `digit` is kept when the design has that digit, one with `finger: n` when it has at least `n` fingers. A node with `only` is kept for the listed design templates, so one car template gives an engine to one powertrain and a motor and battery to the other. A template with a `starter` also comes [drawn as a layout](layout.md#starters): named points with their joint axes, and a link or envelope for each group it stands for, at positions for the starter's `reachMm`.

A node is not tied to a component by any field of its own. The components that stand for a custom node are the instances of its part document; for a node filled from the library, which several nodes can share, it is the instance with the id `<nodeId>:instance`. A part document for a node starts from the pinned version, so its first save carries that history on. Placing it, or moving its component to a newer version, re-pins the node to that version.

## Proposals

An automated change is never written straight into a document. It is added to the document's `proposals`, and takes effect only when the user accepts it. A proposal has:

- `id`, `title` and `status` (`pending`, `accepted`, `rejected`)
- `source`: what produced it. `recipeId`, `recipeVersion`, a `groupId` shared by the proposals of one request, the `prompt` (or null), and `parameters`, each with a `basis` of `stated`, `defaulted` or `edited` and a `unit`: `mm` for a length, `N` for a force, `N·m` for a torque (since `2.54`) or null. A value with a unit is stored in it and shown and typed in the project's [units](units.md)
- `rationale`: why, in sentences
- `requires`: ids of earlier proposals that must be accepted first
- `changes`: the diff. Each names a `collection` and holds the whole record `before` and `after`; no `before` adds it, no `after` removes it. A part proposes `features`, `ports`, `body`, and for [fabrication](fabrication.md) `manufacturing`, `fabrication` and `decisions`; an assembly proposes `parts`, `instances`, `mates` and `nodes`; either proposes `studyLoads` and `studyFixtures`, which also name the `studyId` they belong to

Accepting applies the changes if the document still matches every `before`. Undoing an accepted proposal restores them if it still matches every `after`. Both are decisions recorded in the document, so they survive a reload. The proposal of a [system tree](#system-tree) node also records the standard part chosen for it, as it was placed, and the mate it was snapped with then, so undoing it takes the part and that mate away. The mate leaves the proposal when it is deleted, or on accepting again if what it joined has gone.

Proposals do not depend on how a request was captured. The recipes in `src/precision/recipes.ts` turn a sentence into proposals today, and anything else that can build these records can feed the same queue. `src/precision/proposals.ts` holds the queue rules.

## Layout

An assembly's optional `layout` (version `2.31`) is the machine as drawn before, or beside, its parts; [layout.md](layout.md) says how it is used. It holds three lists, and an assembly without one is unchanged.

- `points`: each has a `name` and a position `atMm`. `fixed` holds it to the ground. `joint` makes it a joint, `turns` or `slides` with a unit `axis`.
- `standIns`: each has a `name` and a `shape`, either a `link` (`from` and `to`, two different points, with `widthMm` and `thicknessMm`, and since `2.47` an optional `hollow`, `{ outerMm, wallMm }`, which makes it a round tube of that outside diameter and wall, a wall of half the diameter being a solid rod) or a `box` (`atId`, the point at its middle, with `sizeMm`). `massKg` states its weight, `materialId` (since `2.47`) names what a link is made of in the material table, taken as printed PLA when it is not there, `partId` names the part turned from it, and `nodeId` names the group in `nodes` it stands for. Since `2.49` a link may also state `kgPerMetre`, its mass for each metre of length (a carbon tube, say), which weighs it where no `massKg` is stated, and any stand-in may carry `allowance: true`, saying its stated weight is a guess that keeps room for something not chosen yet. Neither has to exist: a stand-in whose part or group has gone stands on its own.
- `cables`: each has a `name`, the points it runs `via` in order (at least two, none twice in a row) and its `tensionN`. Since `2.32` a cable may also record its `rope` (`itemId` and `itemVersion` of a library cable, `construction`, `diameterMm` and `breakingN`), its `safetyFactor` and `terminationShare`, and `fittings`, one for a point in `via` at most: `kind` (`bearing`, `bushed` or `guide`), `diameterMm`, `otherSide`, `efficiency`, `friction` and `holdsN`. Since `2.48` a cable may also have a `drive`, `{ pointId, drumDiameterMm }`: the turning joint of the layout whose motor winds it on a drum of that size at its first point, so that its tension follows what the joint holds instead of being `tensionN` ([winding a cable](layout.md#winding-a-cable)). A joint winds one cable. Anything left out takes the default [layout.md](layout.md#tension-cables) gives. Since `2.49` a cable may state `kgPerMetre`, its mass for each metre of its run.
- `massTargetKg` (version `2.49`): what the whole machine may weigh, where the design states no weight limit of its own. [layout.md](layout.md#machine-mass) says what is added up against it.

Every point a shape or cable names must exist, and ids are unique across the layout. A component placed on the layout records it in `metadata.layoutMount`, as `{pointId, drawn}` or `{standInId, drawn}`, where `drawn` is its position and rotation in the drawing, whatever its joints have been dragged to, and a mate the layout made carries `metadata.layoutJoint`. The part node of a stand-in with a group carries `metadata.layoutStandIn`. A part turned from a link records what it was fitted to in `metadata.layoutLink`.

An assembly's `liftLoadKg` (version `2.52`) is the load a person is taken to hold in the hand when the motors of an arm are checked for lifting, in kilograms, more than 0 and at most 1,000. Left out it is 25 lb. The Layout panel sets it, and the figures that follow from it are worked out again ([lifting for a person](motor-torque.md)).

## Measured reference

A part's or assembly's optional `measuredReference` (version `2.37`) is a measured limb to design around; [measuring.md](measuring.md) says how it is used. It is never a part: nothing in it has a weight, is printed or is listed to buy. `kind` is `forearm` and `arm` is `left`, `right` or null. `readings` are the cross-sections: each has a `distanceMm` from the wrist crease, a `circumferenceMm`, a `widthMm` and the `method` the width was taken with (`calipers`, `books`, `ruler`, `estimate` or null); a value not typed yet is null. `points` are places to keep clear of, each with a `kind` (`bony`, `sore`, `scar` or `other`), a `name`, a `distanceMm` or null and where it is `around` the arm. `posture`, `takenOn` (`YYYY-MM-DD` or empty) and `notes` are text. A copy made to be downloaded, exported or bundled leaves it out unless the user includes it.

A reading's optional `photo` (version `2.41`) is what photos made of its line: `distanceMm`, `circumferenceMm`, `widthMm` and `used`, naming which of the reading's own two sizes (`around`, `width`) came from them. The others were typed, and are checked against these numbers. No picture, file name, date or place is stored.

The optional `hand` (version `2.51`) is the hand past the wrist crease, which a [hand assist](hand-assist.md) is sized from: `lengthMm`, from the wrist crease to the tip of the middle finger, and `breadthMm`, across the knuckles of the four fingers, each null until typed.

The optional `forearmLengthMm` (version `2.53`) is the forearm's own length from the wrist crease to the elbow, in millimetres, more than 0. A simulated arm gives it, with its hand's length, and the arm assist standard and the lift readout then size the forearm and hand from them, not from the person's standing height. Left out, both are shares of the standing height.

### Person

An assembly's optional `person` (version `2.50`) says it was started from the [body outline](body-outline.md): `regions` are the parts of the body picked, at least one, each once and from the head down (`head-neck`, `shoulder`, `upper-arm`, `elbow`, `forearm`, `wrist`, `hand`, `trunk`, `hip`, `thigh`, `knee`, `lower-leg`, `foot`), `arms` and `legs` (version `2.55`) are each `left`, `right` or `both`, and `heightMm` is the standing height, from 500 to 2500, that the standard body proportions are scaled to. `arms` is set when any region is `shoulder`, `upper-arm`, `elbow`, `forearm`, `wrist` or `hand`, and null when none is; `legs` is set when any region is `hip`, `thigh`, `knee`, `lower-leg` or `foot`, and null when none is. So one design can hold one arm, both arms, one leg, both legs or the whole body. Before `2.55` a person had one `side` for every region there are two of: a `2.54` or earlier file's `side` becomes `arms` if it has an arm region and `legs` if it has a leg region, and each is null otherwise, so what the old side said is kept for every region it covered. It is a note of what the design is for, never a part: nothing in it has a weight, is printed or is listed to buy. Both readers refuse an empty list, a region named twice or out of that order, and a side that does not match the regions. An assembly without it is a design for a machine, and its Checks panel lists every check.

An assembly with both arms keeps one measured reference for each arm: `measuredReference` is the one of the arm it was first measured for, and the optional `otherReference` (version `2.55`) is the other arm's. Each reference's `arm` says which. The arm assist standard keeps one record for each arm in `metadata`: `armStandard` for the arm of `measuredReference` and `armStandardOther` for the arm of `otherReference`; the forearm cuff's and the hand assist's settings likewise (`forearmCuffSettings`, `handAssistSettings` and the same names ending `Other`). A design for fewer than two arms keeps everything under the first names.

## Mates

A mate's freedom is the motion of the second end's frame seen from the first. No joint value is stored: the instance transforms are the state, and values are read back from them.

| `kind` | Freedom |
| --- | --- |
| `fastened` | none |
| `revolute` | rotation about Z |
| `slider` | translation along Z |
| `cylindrical` | translation along Z and rotation about Z |
| `planar` | translation in X and Y and rotation about Z |
| `unspecified` | records a connection and constrains nothing |

`limits.translationMm` applies to each translation and `limits.rotationRad` to the rotation. A `static` joint (below) is held where it is, and counts no degree of freedom. A mate whose ends record no `frame` sits at the first end's port frame, else the second's, else the second instance's origin about Z, and keeps the placement it was saved with. `src/precision/mates.ts` solves open chains only: components joined in a loop, or two grounded components joined by mates, keep their saved placement. Mates do not check for collisions; the [fit check](assembly-fit.md) judges the placed result afterwards.

### Motion

`Mate.motion` says how a joint's freedom is used:

| `motion` | Meaning |
| --- | --- |
| `static` | Held at its current position. The solver ignores requests to move it. |
| `driven` | An actuator moves it. |
| `free` | It moves passively, within its limits. |

Null is not declared and reads as `free`. A `fastened` mate is static whatever it says, and an `unspecified` one has no motion.

The mate form can set the two ends apart: its **Offset** fields (X, Y, Z along the world axes, in the shown unit) shift the base end's frame from its anchor, so the moving anchor lands that far from the base anchor. Nothing new is stored; the offset is in the frame's `originMm`.

A component's role is derived, never stored (`src/precision/motion.ts`): **Anchor** (shown as Anchored) when its instance is `grounded`, otherwise the motion of the joint it hangs from in the mate tree, and **Free** when it hangs from none. Ground is a property of an instance, not of a mate, because a mate joins two instances and neither is the world.

A driven mate may carry a `drive`, what a motor that drives the joint is checked against (see [motor torque](motor-torque.md)): `rotationRadPerS` and `translationMmPerS` speeds (above zero) and `rotationRad` and `translationMm` ranges, each null when not stated. Only a driven mate has one.

### Rack and pinion, and the grasp point

A `slider` mate may carry a `coupling` (version `2.24`): `{ mateId, pinionRadiusMm, opposite }`. It makes the slider follow the turn of the `revolute` mate `mateId`, the pinion, so one turn opens and closes both jaws of a parallel gripper. Its travel is the pinion radius times the turn in radians, with the sign flipped when `opposite` is true (the other jaw of the pair), and held to the slider's own travel limits. The pinion must be a revolute mate that is not itself following another, the radius is above zero, and a slider cannot follow itself. A following slider has no freedom of its own: it counts no degree of freedom, its `motion` is `driven`, and it carries no `drive`. The pinion's turn, set in its Rotation field or swept by the motion preview, is the one control. Removing the pinion's mate, or a following slider's, releases the others where they are.

An assembly's `graspPoint` (version `2.24`) is `{ instanceId, atMm, basis }`: where the gripper holds a part, as a point in the coordinates of the part of component `instanceId` (the gripper body or the hand that carries it), so it moves with that component. `basis` is `between-jaws` when the workspace placed it at the middle of the two jaws and `entered` when it was typed in. The component must be placed. The tool flange, gripper body, jaws and drive of the [robot gripper and industrial arm templates](#system-tree) are planned by the system tree, and nothing reads the grasp point until a later check asks for it.

The workspace's motion preview sweeps every driven and free joint through the drive range, else the limits, else a full turn or a short slide, using the same solver. It changes no document and computes no forces or collisions.

## Wrist control

An assembly's `wristControl` (version `2.46`) is `{ handSensorId, forearmSensorId, openAboveRad, closeBelowRad, openHoldS }`: two different components, a motion sensor on the back of the hand and one on the forearm, whose angle between them is the wrist's. A wrist raised to `openAboveRad` for `openHoldS` seconds opens the gripper, one lowered to `closeBelowRad` closes it, and between them the gripper stays as it is; `openAboveRad` is above `closeBelowRad`. The angle is positive with the back of the hand toward the forearm. The gripper it drives is the one the mates make (see [wrist control](wrist-control.md)), so nothing names it here. Removing either sensor removes the record.

## Wiring

A connector is a part port of kind `electrical`: a `name`, its `pins` (labels), an optional `connector` type for the bill of materials, the `face` it sits on and a `frame` whose Z axis is the way the wire leaves. The frame follows its face when the part is rebuilt; an imported solid has no face names, so its ports keep the stored frame.

An assembly's `nets` say what is connected. Each has a `name`, a `signal` (`power`, `ground`, `signal`, `data`), a `gaugeAwg` and two or more `pins`, each `(instanceId, portId, pin)`. A pin belongs to one net, and a net takes one pin from each connector. A net may also carry `currentA` (version `2.23`), the current in amperes the user says each of its wires carries, and `insulationC`, the temperature rating of the wire's insulation in degrees Celsius when it is not the lowest the [ampacity table](wiring-electronics.md#wire-heat) lists. Both are absent until set: a wire with no `currentA` has not been checked for heat. An assembly may also list `unusedPins` (version `2.25`): pins of its electrical connectors left unconnected on purpose, each `(instanceId, portId, pin)` with a `reason`, a non-blank sentence of at most 500 characters. A pin named there must exist on its connector, must not be on a net, and is listed once. They are what the [wiring plan](wiring-electronics.md#wiring-the-whole-arm) counts as accounted for besides the pins that are wired; connecting a pin removes its mark.

A component and a system tree node may carry a `wiringRole` (version `2.26`): which place of the [wiring plan](wiring-electronics.md#wiring-roles) the part has, one of `controller`, `yaw-driver`, `elbow-driver`, `supply`, `converter`, `fuse`, `stop`, `relay`, `yaw-end-stop`, `elbow-end-stop`, `yaw-motor`, `elbow-motor`, `servo` and, since `2.46`, `hand-sensor` and `forearm-sensor`. A component's own role applies before the one of the node it stands for.

The wires between two connectors are one cable run, wired from each net's first pin. A run is routed automatically and nothing is stored for it. A `routes` record keeps only what the user decided about a run, named by its two connectors in `ends`: `via` waypoints (each in one component's part coordinates, so it moves with that component), a cut `lengthMm` and a `minBendRadiusMm`. Null means automatic. How routes are checked is described in [wiring and electronics](wiring-electronics.md#harness-design-in-the-3d-workspace).

## Studies

`studies` is an optional list on a Part or an Assembly: what one part is to be analyzed under. A part document studies its own part (`instanceId` null); an assembly studies a component, at most once each. A study has `fixtures` (what holds the part) and `loads` (`gravity` with `accelerationMS2`, `force` with `forceN`, `moment` with `momentNm`), as vectors in the document's coordinates. A null value has not been decided.

Every record has a `target` (gravity has none), a `provenance` (`user-stated`, `inferred`, `defaulted` or `estimated`) and a `reason`. A target is a `face`, named as [features](geometry-kernel.md) name it, or, in an assembly, a `mate` whose connector the component has. Readers do not require a target to exist: an edit that removes a face or mate leaves the record in place, and the study reports that binding as broken.

A study is a definition, not a result, and no verdict or result is stored. `src/precision/studies.ts` works out from the document whether it is unresolved (and what is missing) or defined. The [part solver](part-solver.md) solves a defined study, and its result lasts for the browser session. Library parts get [rated-limit checks](standard-parts.md) and no study.

`src/precision/studyAutomation.ts` proposes gravity, payload, carried weight and joint moment loads, and mate and fastener-hole fixtures, one proposal each. Carried weight counts what the assembly's mass roll-up counts, [standard parts](standard-parts.md#mass) at their published mass included. It follows each mate's [motion](#mates): a moment is a motor reaction only at a driven joint, and a free joint passes on no moment about its axis and no force along its travel. Their values are static, at the saved pose, and labeled as estimates where computed; nothing is in a study until accepted.

## Decisions

A part or an assembly may hold `decisions`: what was considered at one design choice, what was chosen and why not the rest. The [rationale report](design-rationale.md) is built from them.

- `kind` is `material-process`, `parameter`, `fabrication` or `other`. A `parameter` decision names the dimension it swept (`featureId`, `field`); the others have none.
- A `fabrication` decision, and only that, has an `aspect` (`process`, `heat-treatment`, `finish` or `marking`) and a `basis`: what the choice rests on, each a `kind`, a `text` and a `source`. A `standard` or `published` basis names its source; a `rule-of-thumb` or `your-choice` one has none. `inputs` fingerprints the recommendation, so the same one is not proposed again.
- `instanceId` is the component decided about, or null for the open part or the design itself. `subject` keeps its name, so a record still reads after the component is gone.
- `options` holds at least two. Exactly the options other than `chosenId` carry a `rejectedReason`.
- Each option's `metrics` are copied into the record with a `basis`: `result` must name its `source` run and `estimate` must not. `method` says how the figure was obtained, or why there is none (`value: null`).
- `requirements` and `references` are copies of what the decision serves and relies on, as reference links copy their citations.
- `evidence` is optional (version `2.22`): what the choice rests on besides the user's word, which is its `reason`. Each item has a `kind`: an `analysis` names the Checks entry that judges it in `check` (a study's is `study:<id>`) and its state is read from there, never stored; a `hand-calculation` shows its working in `steps`; a `rule-of-thumb` says so. `title` says what it is. An analysis has a `check` and no steps, a hand calculation has steps and no `check`. See [what a decision rests on](decision-evidence.md).
- `history` gains an entry each time the decision is revised. `inputs` fingerprints the geometry and study the figures came from, so a later change shows them as possibly out of date.

## Records kept in metadata

Some analysis records live in the free-form `metadata` of the component or assembly they are about, not in a typed field, so the JSON Schema does not describe them and a change to them needs no new `schema_version`. Each reader checks what it reads and ignores a record it cannot read.

| Key | On | Holds | Described in |
| --- | --- | --- | --- |
| `motorDrive` | a motor's component | the joint it drives, its gear ratio and efficiency, and what was checked | [motor torque](motor-torque.md) |
| `gripCheck` | a gripper servo's component | pad friction, pinion efficiency, stall share, the part's width and what was checked | [grip check](grip-check.md) |
| `driverCooling` | a stepper driver's component | `none` or `extra`: the cooling the user says the board has | [checks](checks.md) |
| `testRing` | a test ring | the measurement and reading it was made for, and digests that tell a hand edit apart | [measuring](measuring.md#test-rings) |
| `forearmCuffSettings` | an assembly | the numbers its forearm cuff was last updated to | [measuring](measuring.md#forearm-cuff) |
| `handAssistSettings` | an assembly | the numbers its hand assist was last made from | [hand assist](hand-assist.md) |
| `clinicianCheck` | a part or assembly | when the clinician tick was given, and for which shapes | [measuring](measuring.md#before-anyone-wears-it) |
| `worn` | a copied part or assembly | `true` in a copy that left its measurements behind, or of a part a worn assembly uses. Nothing clears it | [measuring](measuring.md#before-anyone-wears-it) |
| `pinRulesCheck` | an assembly | the fingerprint of the wiring the voltage and pin rules were last checked against | [voltage and pin rules](checks.md#voltage-and-pin-rules) |

A part also keeps design records in `metadata` (versions `2.33`, `2.45` and `2.51`). Unlike the analysis records above, a reader may not ignore them: a held hole rebuilds somewhere else when its edge moves, and a forearm cuff or a piece of a hand assist is a part that is worn. So they came with a new `schema_version`.

| Key | On | Holds |
| --- | --- | --- |
| `forearmCuff` | a forearm cuff part | the measurement, the piece and the numbers it was made from, and digests that tell a hand edit apart; it makes the part [worn](measuring.md#before-anyone-wears-it) |
| `handAssist` | a piece of a hand assist | the measurement, which piece it is and the finger and bone it rides on, and digests that tell a hand edit apart; it makes the part [worn](measuring.md#before-anyone-wears-it) |
| `holePosition` | a hole feature | the edge, or two edges, the hole is dimensioned from, each with its signed distance |
| `snapRelations` | a sketch feature | relations made by snapping that the solver already implies, so they are kept only to be shown |
| `joinedPoints` | a sketch feature | points where drawn curves were joined, marked while they still are |
| `dimensionPlacement` | a sketch feature | where each dimension's value was dragged to |

## Versions and compatibility

Readers accept `1.0`, `2.0`, `2.1`, `2.2`, `2.4`, `2.5`, `2.6`, `2.7`, `2.8`, `2.9`, `2.10`, `2.11`, `2.12`, `2.13`, `2.14`, `2.15`, `2.16`, `2.17`, `2.18`, `2.19`, `2.20`, `2.21`, `2.22`, `2.23`, `2.24`, `2.25`, `2.26`, `2.27`, `2.28`, `2.29`, `2.30`, `2.31`, `2.32`, `2.33`, `2.34`, `2.35`, `2.36`, `2.37`, `2.38`, `2.39`, `2.40`, `2.41`, `2.42`, `2.43`, `2.44`, `2.45`, `2.46`, `2.47`, `2.48`, `2.49`, `2.50`, `2.51`, `2.52`, `2.53` and `2.54`, and write `2.55`. A `1.0` file gains empty `ports` and `mates`, a null `material`, a `custom` source and `grounded: false`. Version `2.1` added circles, diameter and angle dimensions and geometric constraints to sketches; upgrading a `1.0` or `2.0` file drops its old coincidence notes, which only repeated a shared endpoint. Version `2.2` added the optional assembly `brief`. Version `2.4` added `proposals` (`2.3` was never released), so every earlier part and assembly gains an empty list; a `2.1` or `2.2` file changes in nothing else. Version `2.5` added the optional assembly `referenceLinks`, so a `2.4` file only changes its version number. Version `2.6` added the cut, hole, fillet and chamfer features, so a `2.5` file changes only its version number and, as every earlier file does, the face names `start-cap` and `end-cap`, which become `start` and `end`. Version `2.7` added the assembly `nodes`, so every earlier assembly gains an empty list and a `2.6` part changes only its version number. Version `2.8` added the connector `frame` on mate ends, including proposed ones; upgrading sets it to null. Version `2.9` added the `stack` primitive and the optional instance `demand`, so a `2.8` file changes only its version number. Version `2.10` added the optional `drive` on mates, so a `2.9` file changes only its version number too. Version `2.11` added the optional `studies` list, so a `2.10` file also changes only its version number. Version `2.12` added the assembly `nets` and `routes` and the optional port `connector`, so every earlier assembly gains two empty lists and a `2.11` part changes only its version number. Version `2.13` added the optional `decisions` list, so a `2.12` file also changes only its version number. Version `2.14` added the optional part `manufacturing` record, so a `2.13` file changes only its version number. Version `2.15` added the optional assembly `assumptions`, so a `2.14` file also changes only its version number. Version `2.16` added the machining and molding processes and the optional `machine` profile to `manufacturing`, so a `2.15` file also changes only its version number. Version `2.17` added the optional part `drawing` record, so a `2.16` file also changes only its version number. Version `2.18` added the optional part `fabrication` list, the `fabrication` decision kind with its `aspect` and `basis`, and proposed changes to a part's `manufacturing`, `fabrication` and `decisions`, so a `2.17` file also changes only its version number. Version `2.24` added a slider's optional `coupling` and the assembly's optional `graspPoint` (see [Rack and pinion](#rack-and-pinion-and-the-grasp-point)), so a `2.23` file also changes only its version number. Version `2.25` added the assembly's optional `unusedPins` (see [Wiring](#wiring)), so a `2.24` file also changes only its version number. Version `2.26` added the optional `wiringRole` on components and on system tree nodes; before it the wiring plan found parts by plan node keys, so a node under one of those keys gains the role it was read as, both where it is applied and in the proposal that adds it. Version `2.27` added `plane`, `pattern` and `thread` features, a sketch circle's optional `construction` flag and a cut's optional `reversed` flag (see [Planes, patterns and threads](#planes-patterns-and-threads)), so a `2.26` file changes only its version number. Version `2.28` lets a design brief's `statement` be empty, so a `2.27` file also changes only its version number. Version `2.29` added sketches on a face, centerlines, the revolve feature and more than one extrusion in a part (see [Sketches and features](#sketches-and-features)), so a `2.28` file also changes only its version number. Version `2.30` added the standard screw a hole is made for, the `fastener` feature and a placed screw's optional `shearPlane` (see [Standard screws](#standard-screws-and-pins)), so a `2.29` file also changes only its version number. Version `2.31` added the assembly's optional `layout` (see [Layout](#layout)), so a `2.30` file also changes only its version number. Version `2.32` added the optional `rope`, `fittings`, `safetyFactor` and `terminationShare` of a layout cable, so a `2.31` file also changes only its version number. Version `2.33` marks the part design records kept in `metadata` (see [Records kept in metadata](#records-kept-in-metadata)), so a `2.32` file also changes only its version number. Version `2.34` added the `countersunk` screw type, the grades `J429-2`, `J429-5`, `J429-8` and `F912`, a hole's optional `seat` and a stack section's optional `fromSizeMm`, the narrow end of a cone, so a `2.33` file also changes only its version number. Version `2.35` added the `keyway` and `ring-groove` features (see [shafts](shafts.md)), so a `2.34` file also changes only its version number. Version `2.36` added the `loft` feature (see [Sketches and features](#sketches-and-features)), so a `2.35` file also changes only its version number. Version `2.37` added the optional `measuredReference` of a part or assembly (see [Measured reference](#measured-reference)), so a `2.36` file also changes only its version number. Version `2.38` added the `seal-groove` feature (see [Seal grooves](#seal-grooves)), so a `2.37` file also changes only its version number. Version `2.39` let a hole, `fastener` feature and `shearPlane` name a dowel or clevis pin, so a `2.38` file also changes only its version number. Version `2.40` added a distance dimension's optional `axis`, so a `2.39` file also changes only its version number. Version `2.41` added a reading's optional `photo` (see [Measured reference](#measured-reference)), so a `2.40` file also changes only its version number. Version `2.42` added the `bearing-seat` feature (see [bearing seats](bearing-seats.md)), so a `2.41` file also changes only its version number. Version `2.43` added threaded inserts, blind rivets, die springs and jaw couplings, `din472` rings in bores and the `coupling-seat` feature, so a `2.42` file also changes only its version number. Version `2.44` added the `point-line` and `line-line` sketch dimensions (see [Sketches and features](#sketches-and-features)), so a `2.43` file also changes only its version number. Version `2.45` marks the forearm cuff record kept in `metadata` (see [Records kept in metadata](#records-kept-in-metadata)), so a `2.44` file also changes only its version number. Version `2.46` added the assembly's optional `wristControl` and the `hand-sensor` and `forearm-sensor` wiring roles (see [wrist control](wrist-control.md)), so a `2.45` file also changes only its version number. Version `2.47` added a layout link's optional `hollow` section and a stand-in's optional `materialId` (see [Layout](#layout)), so a `2.46` file also changes only its version number. Version `2.48` added a layout cable's optional `drive` (see [Layout](#layout)), so a `2.47` file also changes only its version number. Version `2.49` added the layout's optional `massTargetKg`, a stand-in's optional `kgPerMetre` and `allowance` and a cable's optional `kgPerMetre` (see [Layout](#layout)), so a `2.48` file also changes only its version number. Version `2.50` added the assembly's optional `person` (see [Person](#person)), so a `2.49` file also changes only its version number. Version `2.51` added a measured reference's optional `hand` (see [Measured reference](#measured-reference)) and marks the hand assist record kept in `metadata` (see [Records kept in metadata](#records-kept-in-metadata)), so a `2.50` file also changes only its version number. Version `2.52` added the assembly's optional `liftLoadKg` (see [Layout](#layout)), so a `2.51` file also changes only its version number. Version `2.53` added a measured reference's optional `forearmLengthMm` (see [Measured reference](#measured-reference)), so a `2.52` file also changes only its version number. Version `2.54` let a proposal's value be a force in `N` or a torque in `N·m` (see [Proposals](#proposals)), so a `2.53` file also changes only its version number. Version `2.55` replaced a person's one `side` with `arms` and `legs` (see [Person](#person)) and added an assembly's optional `otherReference`, so a `2.54` file with a person has its side given to the arms and legs it has, and one with none changes only its version number. Identities, revision and version id do not change. In browser storage the saved earlier revision stays as it is until the document is changed and saved.
Because unknown fields are rejected, **any change to the shape needs a new `schema_version`** and an upgrade step in both readers (`upgrade_document` and `documentUpgrade.ts`).

## Reading a version 1 project

`documents_from_project` in `backend/mechaflow_api/project_documents.py` reads the seed project, or the `project` in a `.mfcad.json` file, as one document per part and per assembly:

- dimensions become an imported box or cylinder; a part without enough of them gets no solid and is listed in the assembly's `unplacedPartIds` instead of being placed
- cockpit position and rotation become the instance transform, and parent and joint type become a mate at the child's origin about its Z axis, because the cockpit records no joint position or axis
- connectors become electrical ports with no modeled position, and the assigned material becomes `material`
- the original part and assembly records are kept under `metadata.project_v1`
- a `metadata.design_brief` becomes the `brief` of the first assembly

It is one-way. Tasks, material properties, electronics, wire segments and routes, jobs and reports stay in the project.

## Extension points

It records where each later step attaches.

| Step | Attaches as |
| --- | --- |
| Motor sizing | A driven mate's `drive` states the speed and range to meet. No load or torque is recorded yet. |
| Saved solver results | A study's optional `solvedResult` keeps the solver result, notes, fingerprint, document revision and geometry revision it was solved against. A result whose fingerprint no longer matches is reported as out of date. |

Version `2.19` adds this optional study result. Older files remain valid and load without a result.
