# Standard parts

A design should use an existing part where one will do: it costs less, and its limits are already published. A library part is checked by selection, comparing what the design asks of it with its rating, instead of being analyzed.

Open the library with **Standard parts** (`P`), in the command bar for a part and on the Assembly tab for an assembly, or **Insert component** in an assembly. Press **Insert** and click in the view where the part goes, or drag its picture there ([placing a part](frontend.md#placing-a-part)).

## The library

`data/standard-parts.seed.json` holds ISO metric screws, nuts and washers (M3 to M8), four deep groove ball bearings, [tension cables](#tension-cables), hobby and industrial motors, and the [electronics](#electronics) an arm runs on. `src/library/catalog.ts` expands the fastener size tables into items. `scripts/validate_catalog.py` checks the file.

- Only facts are recorded (sizes, ratings, masses, prices), restated in our own words. No datasheet text or drawing is copied.
- Every item names its `sources`, each with a URL and the date it was read. The sources also appear in the [reference index](reference-index.md) as built-in `datasheet` entries.
- A rating says where it comes from (`basis`), and is marked when it is worked out from published figures (`derived`) or is a stall figure (`stall`).
- A motor or servo also carries its **electrical ratings**, as numbers in the same list (`src/library/catalog.ts`): `voltageV`, a range from `min` to `limit` where the maker gives one and a single nominal figure where it does not; `currentA`, which a part may have more than once (the maker's running or per-phase current, `stall`, `peak`); and `powerW`. Each says what it rests on and what it leaves out, and names its source. A figure the maker does not publish is left out, never filled in: the SG92R and SG-5010 listings give a voltage and no current, and a stepper has a rated phase current but no supply voltage. A power is only recorded where it is worked out from a voltage and a stall current on the same part, and says so (`derived`, `stall`); it is not a continuous rating. Shown through the [units module](units.md) as V, A, W and mA, the same in both unit systems. They appear under **Rated limits** and in the version review; a design does not state them as a demand, so they take no part in **Check**. A stepper driver is compared with its motor and supply ([driver check](checks.md#stepper-drivers)), and a rail's loads and a fuse with the wire behind it ([power budget and fuse](checks.md#power-budget-and-fuse)), and the rail on each pin against the range it takes ([voltage and pin rules](checks.md#voltage-and-pin-rules)). Adding them made every motor and servo version 3. The NEMA 17 (17HS19-2004S1) is at version 4: it also records the **voltage across one winding at rated current**, 3.2 V, worked out from the datasheet's 2.00 A and 1.60 ohms per phase at 25 degrees C (a reseller's copy of the maker's drawing, read 2026-12-17), because what a stepper driver takes from its supply cannot be worked out from the phase current alone ([power budget](checks.md#power-budget-and-fuse)). The NEMA 23 has no such figure yet.
- A price is a list price seen on `retrievedOn`, linked to its listing. Screws and washers are sold in packs; the price shown is per piece, worked out from the pack. An item with no recorded price shows as not priced: M3 × 25 screws, M4 to M8 nuts, three bearings, one servo and the tension cables.
- A mass is a published figure and names its source. M5 × 8 and M8 × 12 screws have none, because the sheet used leaves those sizes blank. Washer masses are for DIN 125, whose M6 and M8 are slightly wider than ISO 7089.
- The solid shown is a simplified envelope, not the maker's model.
- A motor or servo lists its lead connectors (`leads` in the seed data): the pins, the plug fitted, where the leads leave the envelope, and whether the pinout is `published` (taken from the maker's listing) or `generic` (the usual pins of that kind of motor, the maker's colors and plug left out). Each carries what it rests on. They make the motor an end of a wire in the [Wiring panel](wiring-electronics.md#wiring-a-library-motor). Adding them made every motor and servo version 2.

## Electronics

A first reference set of what makes a small arm run, in eight part types (`electronics` in the seed data, `src/library/catalog.ts`): a **controller board** (Arduino Uno Rev3), **stepper drivers** (Pololu A4988 and DRV8825 carriers), a **power supply** (Mean Well LRS-150-24, 24 V 6.5 A), a **DC-DC converter** (Pololu D36V50F6, 24 V down to 6 V for a servo), an **emergency stop** (Maple Systems PBS113, latching, one normally closed contact), a **relay** (Omron G2R-1-E DC24, 16 A contacts), two **limit switches** (Omron SS-5GL-F and Pololu 1403) and a **fuse** (Eaton Bussmann ATC-10, 10 A blade). Each is a version 1 item, except the relay, at version 2 for its coil operating voltage range.

- **Sources.** Every item cites the maker's own page, datasheet or a distributor's listing, each with its link and the day it was read (all 2026-12-17). Facts and ratings are restated in our own words. `scripts/validate_catalog.py` refuses an electronics item with no source, no envelope, no connector or a connector with no stated basis.
- **No stock, and no price where none is seen.** The library records what is published about a part, never whether anyone has it to sell: the validator refuses wording about stock, availability or lead time. A price is a list price on the day it was read, linked to its listing; the Mean Well supply, the Omron relay and limit switch and the fuse have none, the detail says so, and the bill of materials lists them as not priced. Euro prices are not recorded, as prices are in US dollars.
- **Ratings.** Voltage, current and power are numbers in V, A and W with their basis, as for motors. A driver carries its current twice, with no heat sink and with extra cooling, because that is how its maker states it. The emergency stop gives a thermal current and an insulation voltage, not a switching rating at 24 V DC, because its maker publishes none; the second limit switch gives 5 A with no voltage because its listing does. A relay gives its rated coil voltage and the coil's operating range from the maker's must-operate voltage to the most that may be applied (16.8 V to 40.8 V for the 24 V coil), which the [voltage and pin rules](checks.md#voltage-and-pin-rules) judge the coil against; the validator refuses a relay without both, or a range that does not hold the rated voltage. A figure the maker does not give is left out.
- **Pins.** Each item carries `connectors`, as motors do. A pinout is `published` where the maker gives the pin names (the drivers' and the converter's labels, the supply's terminal assignment, the Arduino headers) and `generic` where the library only knows the usual pins of that kind of part (the stop's two contact terminals, a relay's coil, common, normally open and normally closed). Where a supply or board repeats a pin, as for two grounds, each gets its own name (`GND-1`, `GND-2`). Where the connector sits on the body is placed from the envelope, not from the maker's drawing.
- **Pictures and envelopes.** A picture is drawn from the envelope as for every part. A box is centred on the origin. The emergency stop is a panel part: its origin is the panel plane, with the Ø40 head in front and the contact block behind, from the maker's side drawing. Where the maker gives length and width but no height (the Arduino and the two driver carriers) the height is chosen here and the item's **Envelope basis** fact says so. Mounting-hole patterns are recorded only where the maker's own drawing gives them in a form this library can read: the Mean Well supply's base holes are in its facts; the rest say that the pattern is on the maker's drawing.
- **Finding them.** Typing `driver`, `power supply`, `emergency stop`, `limit switch` or `fuse` finds them, and so do `e-stop`, `end stop`, `psu`, `buck`, `contactor` and `arduino` (`src/library/find.ts`). Part type narrows by kind. Searching for a motor does not turn them up, though `stepper` also finds the stepper drivers.
- **In a plan.** The arm template's controller and power supply nodes (`controller-board`, `power-supply`) can now be filled from the library.
- **Where to buy.** Their kinds of store are listed in the where-to-buy view as trade suppliers (a fuse also as hardware), with a note that electronics and electrical store types and an online lookup for them come later.

The [driver check](checks.md#stepper-drivers) compares a stepper driver's current and motor supply range with the motor and supply it is wired to. Not here: comparing a rail or a wire with these figures (later checks), a schematic, a simulation, or a holder for the fuse.

An item is pinned by `itemId` and `version`, and a design keeps a copy of everything that version says: sizes, ratings, mass and price. Change any of them only together with a new version, then record it (see [pinned versions](part-libraries.md#pinned-versions)).

### Role keys

A rating a check reads carries a `role` (`motor-supply-range`, `coil-range`, `output-voltage`) and a connector's `pinRoles` maps pin names to roles (`motor-supply`, `rail-out`, `normally-open`, `motor-coil-1`). Checks find a figure or a pin by role, never by the words of its label or the maker's note, so rewording either changes nothing: the pin rules, the driver, power budget and stop checks, and Wire the arm all read these (`src/library/roles.ts`). A role is lower-case words joined by hyphens, one rating role per part; `scripts/validate_catalog.py` checks the form, and that a pin has a role only if the connector has the pin. `pinRoles` is copied onto the placed port's metadata, as `pinNotes` is. The top-level `rails` table of the seed data says how a rail goes through the parts, by role: `sources` (the pin each category makes a rail at) and `passes` (the pairs a rail goes straight through: a fuse's terminals, a stop's contact, a relay's contacts, a converter from output to input). `src/library/roles.test.ts` runs every voltage and pin rule, the rail table and the arm's wiring map against every shipped part. Adding the keys made every motor, servo and electronics part a new version. A design that pinned an earlier one is read with the keys of the library's current entry of the same part: a pin's role by its connector and pin name, a rating's by its quantity and label, and a motor's kind (`withRoleKeys` and `electricalPorts` in `src/library/roles.ts`). A placed part none of whose pins can be matched that way is named, and the pin rules, driver, stop, power budget and fuse rows and the pins-that-matter row read Not checked until it is updated, instead of dropping a row or judging a wiring they cannot follow.

## Tension cables

Steel wire rope (7×7 and 7×19 stainless) and HMPE braid (Samson AmSteel-Blue), with each maker's published minimum breaking strength. A cable is not placed in the design like other parts: it is what a [cable of the layout](layout.md#tension-cables) is made of. Draw one in the Layout panel, then pick it under **For** and press **Use this cable**. No price or mass is recorded, since a cable is bought by the length.

## Seeing and finding a part

Every item has a picture and a dimensioned outline, drawn in the browser from the same geometry the workspace inserts (`src/library/outline.ts`, `src/library/PartPicture.tsx`). No maker photographs are used. The library opens as a grid of pictures, with a list beside it; the detail shows the side and the end of the chosen part with the sizes that decide fit (thread or shaft, head, length, hole, outside, across flats). A part that hides behind a wider one in the end view, such as a screw's thread, is dimensioned on the side only. A box has no more to draw than its envelope, so a servo is a block: the picture says what is modeled, nothing more.

Search reads the catalog name, designation, category, thread and frame, and also the everyday words in `src/library/find.ts`: a socket head cap screw is also a bolt, an allen screw or a cap screw, a deep groove ball bearing is also a wheel bearing, a NEMA frame motor is also a stepper. The detail lists the words that find the part. Add a word there, not to the seed data, so the pinned version of an item does not change. Plurals are read as singular, and a size with its unit (`5mm` or `5 mm`) finds every part with a thread, bore, shaft or outside of that size.

**Filter by size or need** narrows the list by what the part measures (`src/library/measure.ts`): the diameter of its own hole (bearings, washers, nuts), of its shaft or thread (screws, motors), or its length (a screw's under the head; the thickness, width or body length of the others). Sizes match within 0.5 mm. A need keeps parts whose published rating reaches an amount of torque, speed or axial, radial or shear load. It compares the rating itself, before any safety factor; **Check** applies the safety factor to a stated load.

Every length the library shows or takes goes through the shared [units module](units.md): `useUnits()` in the panel and drawings, with the helpers in `src/library/measure.ts` (`lengthNumber`, `lengthText`, `lengthFromInput`, `needFromInput`). The outline's figures, its words and caption, and the filter fields are in the project's unit system, a filter accepts a unit typed with the number (`0.25 in`, `5 lbf`), and a size such as `0.2in` finds parts like `5mm` does. Sizes are compared in millimetres whatever is shown. The catalog's own fact lines (for example `Head Ø8.5 × 5 mm`) and ratings are still the metric text from the seed data; the library stays metric, with a US size shown beside it as a later step.

## In a design

Inserting an item (the first component of an assembly is grounded, unless it has a [layout](layout.md#motors-and-parts)) adds a part with `source: {kind: "library", libraryId, itemId, version}` to the assembly, and an instance that places it. Ratings, mass and price are not written into the document; the project keeps them in its pinned copy of that version.

**Check** records an instance's `demand` (axial, shear, radial, torque, speed, temperature, and a safety factor on loads). The margin is worked out when shown (`src/library/selection.ts`) and never stored. A quantity with no published rating is reported as unchecked, never as passing. A check compares numbers; it does not certify a design.

**Materials** is the bill of materials (`src/library/bom.ts`), with bought parts apart from made ones: quantities, prices where recorded, the check result, how many pieces the total leaves out, and a CSV download.

## Mass

An assembly's mass and center of mass include its standard parts at their published mass (`src/precision/massProperties.ts`). Each acts at the volume center of its simplified envelope, so the center of mass is approximate for them. A part with no published mass is left out and named. How a weight is shown with its basis, and what a total leaves out, is in [weights](weights.md).

## Proposals

**Add fasteners** (on a part, **Standard holes**) queues [proposals](document-schema.md#proposals); nothing changes until they are accepted (`src/library/fasteners.ts`).

- In an assembly, clearance holes of M3 to M8 in custom parts, and holes of any size [made for a screw](#a-hole-made-for-a-screw) or given a **Thread** feature, get screws and washers, plus nuts where nothing is threaded.
- Holes made with the Hole tool are read from the built solid, so while a placed part with one is not built yet nothing is proposed, and the message names the part.
- Proposed hardware comes with a `fastened` [mate](document-schema.md#mates) to the component it sits on, so it moves with it.
- A screw whose holes are all in one part joins nothing in the model, and its proposal says so: keep it to bolt that part to something not modeled, otherwise delete those screws after accepting (or reject the proposal when all its screws are such).
- On a part, a hole close to a standard clearance size is proposed at that size, unless it is made for a screw or has a **Thread** feature.

## A screw and its holes

A **joint** is a screw with its washer, nut and the hole in every part it joins. Add fasteners makes each screw remember them (`joint` on the screw's metadata, `jointOf` on its washer and nut; `src/library/joints.ts`). A design made before that is read from where its hardware sits, and remembers from the first change. The holes are those [`holesOf`](../src/library/fasteners.ts) reads: circles of the base sketch and round cuts along the first extrusion, and hole features on any face, each named by where it is made so that it is still found after the part is revised.

Whether they agree is judged in the [Checks panel](checks.md): one row per joint, **Pass** while every hole is a standard size for its screw and every washer and nut is its size, **Fail** with the figures when one is not. A clearance hole is any ISO 273 size from fine to coarse (M5: 5.3 to 5.8 mm, medium 5.5); a hole the screw threads into is the tapping drill, 4.2 mm for M5. A hole tapped for another thread never takes the screw, however close the drills are: an M8 screw does not go in an M8x1 hole. Nor does a clearance hole made for a smaller screw, though its size may be near the tapping drill. A hole that names its screw is what it says, clearance or thread. A hole with a **Thread** feature is threaded for that size, so Add fasteners places the screw of its pitch (the kind another hole on the line names, else a socket head), and a screw change cuts that thread to the new size, or takes it off where the screw has to pass. Any other is a clearance hole, unless it is the far end of a joint with no nut and narrower than the screw: that one is threaded into. One thread holds the screw, or its nut does, and the screw has to pass every other hole: a second threaded part, or any threaded part on a screw with a nut, reads Fail, since a screw cannot draw two threads together. Setting the holes to size opens it to a clearance hole. Only the part that holds the screw may be threaded in more than one wall, such as a U-hinge tapped through both ears; the head still sits outside them. A **Thread** feature too short to reach the second ear leaves that ear unthreaded, and the row reads Fail with no button, since no one size of that hole suits both ears. Add fasteners, this row, the bolt check and the screw change all read it by this one rule (`clampOf` in `src/library/fasteners.ts`), so the nut always goes behind every part on the line. Every hole the shank goes into counts, on any face, whether its size came from a screw or was typed by hand. Where a hole the screw was placed through is gone or still being built, the row reads **Not checked**. Widening the hole of an M5 joint to 6.6 mm, the M6 size, reads Fail, and says so on the screw, both plates and their tree rows.

A row that fails offers its fixes as buttons: **change the screw** to the size the holes already are, or **set the holes** to the screw's size. In **Standard parts, Check**, a placed screw has a **Screw size** control for any change, for this joint or all the screws like it. A set or self-tapping screw takes its size from its hole, so its row names the hole to resize in its part and offers no button. Where the library has no nut of the screw's size (metric fine) and the joint has one, the row says to remove the nut or change the screw. Each puts **one review** in the queue (`proposeThreadChange`), not an automatic change:

- the hole in every part the joints join is resized to the standard size, with the diameter dimension that drives it; each part gets its next revision once, under every component of it and its tree node;
- the screw, washer and nut are replaced by the library parts of the new size, in the length the stack needs, and moved so the washer and the nut stay against the parts;
- a hole made for a screw names the new size, with its length left to suit the joint;
- the drawings are made from the parts, so each hole callout follows; the review lists them (`4× Ø5.5 THRU` becomes `4× Ø6.6 THRU`, or `4× M5×0.8 THRU` becomes `4× M6×1 THRU` where they are tapped), without the count for a hole in a side face;
- screws that share a hole size (an equal constraint, one hole feature with its pattern copies, or one part placed twice) are in the same review, so no joint is left behind.

Accepting does it all as one step and the saved part documents follow, unsaved, when they still hold the shape the assembly pinned. Undo takes the assembly back whole. Threads in a part that is not modeled, such as a motor, are not changed: the review says so.

What the change makes **Out of date** is listed in the review and shown in Checks: the study of a revised part (its fingerprint no longer matches), screw loads that Size fasteners recorded (they name the screw they were worked out for), and files downloaded from a part (a drawing PDF, DXF or SVG, a 3MF or STL), which each part records when downloaded (`exports` in the part's metadata, `src/precision/exports.ts`) and compares with what it is now.

Not here: the strength of the bolt and of the plastic under its head is the [bolt check](bolt-check.md), which is worked out on its own and needs no button.

## A hole made for a screw

The Hole panel names the screw a hole is for: a **screw** (socket head, button head or countersunk socket head cap screw, hex head bolt, pan head machine screw, set screw or self-tapping screw), a **size** (ISO metric coarse and fine, UNC, UNF, or ST tapping), a **length** (or left to suit the joint) and a **strength grade**. The diameter is the standard one for that screw, as a clearance fit (ISO 273 close, medium or free), a tap drill or a self-tapping pilot, and it follows when the size changes. A diameter typed by hand names no screw. A tapped hole is drawn with its thread and called out on the drawing. Add fasteners places the screw the hole names, at its length and grade. It leaves out an opening on the same line that names no screw and is as wide as the head and washer, such as an access hole. Change the screw keeps the holes' screw kind. The sizes, dimensions and strengths are in `data/standard-components.seed.json`, each with its source; nothing is estimated where a figure is not published.

### Inch screws

Every kind but self-tapping comes in inch sizes: socket head, button head and countersunk (ASME B18.3), hex head (ASME B18.2.1, 1/4 to 1/2 in, SAE J429 grade 2, 5 or 8, or 18-8 stainless), pan head (ASME B18.6.3, #2 to 1/2 in, 18-8) and set screws (ASME B18.3, ASTM F912, never judged for strength since no tensile figure is published for it). A hex bolt takes the finished hex nut (ASME B18.2.2) and any other screw the machine screw nut; where only one of the two lists a size, both take it. Washers are ASME B18.21.1 by nominal size. A button or countersunk head is allowed 80% of the grade's tension figure, which is MechaFlow's allowance and not a published one.

### Counterbores and countersinks

**Hole type** also offers **Counterbore** and **Countersink**. Each is for one kind of head, so choosing one names that screw: a counterbore a socket head cap screw, a countersink a countersunk one, and choosing the countersunk screw adds its countersink. The hole keeps only the screw and which seat it has (`seat`); the sizes come from the table, as the diameter does, so they follow a change of size, and a diameter typed by hand drops them with the screw.

- A **counterbore** is as wide and as deep as the table lists for the size (DIN 974-1 metric, ASME B18.3 inch). M2 and M2.5 have none listed, and are not offered while the hole has one.
- A **countersink** is as wide as the screw's sharp-edged head, so the head sits flush, at 90 degrees metric (ISO 10642) and 82 degrees inch (ASME B18.3).
- A blind depth is measured from the face, seat included. A seat as deep as the hole, or as the wall it starts in (one ear of a U-hinge, or where a pattern's copy lands), is refused, with why.
- A countersunk screw's length is overall, head included; other screws are measured under the head. No length shorter than the head is offered.
- **Add fasteners** puts the head on the seated end, with no washer under it. Over a tapped hole the screw takes its thread from that hole, and its kind, grade and length from the seated one. A countersunk screw with no countersink to sit in is placed standing proud of the face, and the placement and the joint row both say so.
- The joint row also **fails** where a countersunk head has no countersink, another head sits on a countersink, a head, washer or nut is wider than the counterbore it is in, or the head is not down in its seat, as when a hole is given one after its screw was placed: a countersunk head has to be flush with the face, and any other on the counterbore's floor or the washer there. It says what to change, which for a head out of its seat is to remove the screw with its washer and nut and add fasteners again; no screw size fixes these, so it offers no size button. A plain clearance hole further along the line does not hold the screw to its kind of head: the seated hole decides that.
- A screw change keeps the seat and resizes it, with the head put down in it. It is refused for a size with no seat listed. A hole size offered for a mate keeps the seat and its kind of screw too, and is not offered where that size has none.
- The drawing calls a seat out after its hole, such as `Ø5.5 THRU, CBORE Ø10 × 5.4 DEEP` or `Ø5.5 THRU, CSK Ø11.2 × 90°`, on every copy of a patterned hole and only on the wall the seat is in. No other dimension repeats it.
- Joined hole sizes are judged by the bore, not the seat, and the bolt check counts no pull-through material in a countersink's cone.

**Will the screw shear off?** takes a load across the screw, the number of shear planes (read from the walls the hole drills, or chosen) and whether a plane crosses the thread or the plain shank. It answers with the capacity, the share used and the project's required safety factor, and Checks carries the same row for a part on its own. A placed screw is judged with its joint: see the [bolt check](bolt-check.md). In **Standard parts, Check**, a placed screw has the number of planes and where they cross. The count read from the joint is the default: only the parts the shank goes into are counted. A count set higher than the one shown is kept, and every result it bears on says so: "Set to 2 shear planes; the joint shows 1." A Pass that rests on it reads **Pass - read first**.

**New screw** makes a standard screw or bolt as a part of its own, built from the same table, so it can be exported and inserted like any part. Its shape comes from its size alone: nothing is sketched on it, cut from it or added to it, and it has no 2D drawing because it is bought. Placed in an assembly it is listed under Buy and checked like a screw from the library. Its process is never asked for, and its weight is the library's, labelled *Published* or [*Estimated*](weights.md#basis).

## Sizes of joined parts

A [mate](document-schema.md#mates) only lines two axes up. What it joins is also checked for size (`src/library/holeFit.ts`), however it was joined: picked, dropped, [placed over it](frontend.md#placing-a-part) or made in the Mate form.

| Joined | Suits when |
| --- | --- |
| Two holes | one pin or one screw takes both: plain holes of one size, two clearance holes of one screw, or a clearance hole with a hole tapped for a screw of the same size, whatever the pitch. A self-tapping screw's pilot suits a plain hole from the screw's diameter to 0.8 mm over it. Two tapped holes do not: a screw cannot draw two threads together. An opening that is no screw's hole and over twice the other, such as for a motor's boss, is not the other half of a join. |
| Shaft or pin in a hole | the shaft goes in, and in a joint that turns or slides it is not loose by more than a tenth of its diameter |
| Bearing in a bore | the bore is the bearing's outside diameter (from 0.05 mm under to 0.15 mm over) |
| Shaft in a bearing | the shaft is the bearing's bore (from 0.1 mm under to 0.02 mm over) |

When they do not suit, a plain **note** names the mismatch, such as "M4 threaded hole in Base plate and M5 clearance hole in Top plate: these don't take the same bolt", in the message of the join, on the selected mate and as a **Note** row in [Checks](checks.md). Where a hole of your own part can be resized to match, a button puts that one change in the review queue. A note is not a failure: it counts nothing to fix and blocks nothing, because the designer may mean what they drew. Parts that a placed screw already joins are judged by the screw's own row instead. Pins, shafts and bearings are read from the round faces on the mate's axis; they are not yet standard parts of their own.

## Sizing a joint

**Size fasteners** (on the ribbon, in an assembly) compares the load on each screwed joint with the screws' ratings (`src/library/sizing.ts`). It queues one proposal per joint with the load, the tension and shear per screw, the rating each is compared with and the margin. Shear is shared by the planes that cut the screw, as in Checks. A screw with no published strength is named as not checked. Accepting records the two loads as each screw's `demand`, for the selection check and the bill of materials; nothing else changes. Recorded loads are not updated by the design, but Checks marks them Out of date when it changes. The pass or fail of each joint does not wait for this button: see the [bolt check](bolt-check.md).

A joint is the screws that hold the same components: the one each is fastened to, those with a hole it passes through, and a standard part, such as a motor, whose thread its tip reaches.

The load is a static estimate:

- It is the weight of everything that comes loose from the grounded component without the joint. A part turning on a motor's shaft hangs on the motor. Where only one component is modeled and it is grounded, the screws hold the whole assembly.
- The payload of the [design brief](document-schema.md#design-brief), if any, is added to every joint at the farthest point of what the joint carries. This overstates joints that are not between the ground and the tool.
- Gravity may act in any direction, because the mechanism moves. The whole weight counts as both tension and shear, and each moment is taken at its worst direction about the center of the screws.
- A motor held by the joint adds its torque: the one stated for it, or its rating. What a motor has to give at the joint it drives is a separate check: see [motor torque](motor-torque.md).
- Parts with no known mass are listed and left out, and the title says the load is only partly known. So is bending on screws in a single line.

Preload, friction, fatigue, impact, joint stiffness and the strength of threads and parts are not checked. A joint is not sized when nothing is grounded, when it is also held another way, or when what is behind it is not modeled; the proposal says which.

## The part tree

A [system tree](document-schema.md#system-tree) template marks some nodes as bought parts of a kind, such as a joint motor or a bearing. `templateItems` in the seed data says which library items can fill each kind. Choosing one puts it in hand, under the node's name, to be [placed](frontend.md#placing-a-part); choosing again swaps it where it stands and keeps the demand. Kinds the library lacks say so.

The industrial arm's **Electrical** group (template version 3) plans twelve parts: the controller, a driver for each of the yaw and elbow motors, the power supply, a converter for the servo, a fuse, an emergency stop, a relay, an end stop for each joint, a printed **Electronics plate** and the cable harness. The first ten are standard parts and fill from the [electronics](#electronics) here; the plate and the harness are made. The Plan tab marks each as *Standard* or not and says how many parts the plan has (36 for this arm: 20 standard, 16 to make); the walkthrough takes that count from the template, so every episode says the same number.

To carry them, model the plate in the design (a clearance hole for M3 in each corner), place it, choose a library part for each node, and fasten each to the plate with a [mate](document-schema.md#mates). A mate can be set an **offset** from the base point along the world axes, so a board sits where it is wanted on the plate rather than at its middle; the offset is kept in the mate's frames, not as a new field. **Add fasteners** then proposes M3 screws, washers and nuts through the plate's holes, to be accepted. The library has no mounting-hole pattern for the boards, so the screws go through the plate only and the boards are held by their mates. Two parts have no published mass, the emergency stop and the fuse: the weight leaves them out and names them. The end stops are placed on the plate for now; they belong at the joints once the arm is wired. [The plate with what it carries](screenshots/electronics-plate-1440x900.png).

A node with nothing chosen can instead be [opened and modeled](frontend.md#part-tree) as an outline and placed. The bill of materials lists it with no library part chosen, and choosing one later swaps that component.

## Analysis

The backend and cockpit offer no structural analysis for a part with a `library_item`: its readiness state is `not_applicable`, and an assembly aggregates only its custom parts.

## Not here

Shops, kept in the [shop directory](shop-directory.md); live prices; and [process rules](process-rules.md). Your own library, pinned copies and updates are in [part libraries](part-libraries.md).

## Screenshots

[Library](screenshots/standard-parts-library.png), [selection check](screenshots/standard-parts-check.png), [bill of materials](screenshots/standard-parts-materials.png), [choosing for a tree node](screenshots/standard-parts-tree-node.png), [phone width](screenshots/standard-parts-narrow.png), [cockpit readiness](screenshots/standard-parts-cockpit-readiness.png), [a sized joint](screenshots/standard-parts-sizing.png), [a priced bill of materials](screenshots/standard-parts-priced.png).
