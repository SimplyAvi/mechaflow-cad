# Standard parts

A design should use an existing part where one will do: it costs less, and its limits are already published. A library part is checked by selection, comparing what the design asks of it with its rating, instead of being analyzed.

Open the library with **Standard parts** (`P`) on the 3D workspace ribbon, or **Insert component** in an assembly.

## The library

`data/standard-parts.seed.json` holds ISO metric screws, nuts and washers (M3 to M8), four deep groove ball bearings, and hobby and industrial motors. `src/library/catalog.ts` expands the fastener size tables into items. `scripts/validate_catalog.py` checks the file.

- Only facts are recorded (sizes, ratings, prices), restated in our own words. No datasheet text or drawing is copied.
- Every item names its `sources`, each with a URL and the date it was read. The sources also appear in the [reference index](reference-index.md) as built-in `datasheet` entries.
- A rating says where it comes from (`basis`), and is marked when it is worked out from published figures (`derived`) or is a stall figure (`stall`).
- A price is a list price seen on `retrievedOn`. An item with no recorded price has `price: null`; screws and washers have none.
- The solid shown is a simplified envelope, not the maker's model.

An item is pinned by `itemId` and `version`. Change an item's facts only together with its version, so a saved design keeps what it was checked against.

## In a design

Inserting an item (the first component of an assembly is grounded) adds a part with `source: {kind: "library", libraryId, itemId, version}` to the assembly, and an instance that places it. Ratings stay in the library and are not copied into the document.

**Check** records an instance's `demand` (axial, shear, radial, torque, speed, temperature, and a safety factor on loads). The margin is worked out when shown (`src/library/selection.ts`) and never stored. A quantity with no published rating is reported as unchecked, never as passing. A check compares numbers; it does not certify a design.

**Materials** is the bill of materials (`src/library/bom.ts`): quantities, prices where recorded, the check result, how many pieces the total leaves out, and a CSV download.

## Proposals

**Add fasteners** (on a part, **Standard holes**) queues [proposals](document-schema.md#proposals); nothing changes until they are accepted (`src/library/fasteners.ts`).

- In an assembly, clearance holes of M3 to M8 in custom parts get screws and washers, plus nuts where nothing is threaded. No joint is sized for load.
- Proposed hardware comes with a `fastened` [mate](document-schema.md#mates) to the component it sits on, so it moves with it.
- On a part, a hole close to a standard clearance size is proposed at that size.

## The part tree

A [system tree](document-schema.md#system-tree) template marks some nodes as bought parts of a kind, such as a joint motor or a bearing. `templateItems` in the seed data says which library items can fill each kind. Choosing one places it under the node's name; choosing again swaps it and keeps the position and demand. Kinds the library lacks say so.

A node with nothing chosen can instead be [opened and modeled](frontend.md#part-tree) as an outline and placed. The bill of materials lists it with no library part chosen, and choosing one later swaps that component.

## Analysis

The backend and cockpit offer no structural analysis for a part with a `library_item`: its readiness state is `not_applicable`, and an assembly aggregates only its custom parts.

## Not here

Library tiers and folders (F29), shops and live prices (F25, F26), and process rules (F21).

## Screenshots

[Library](screenshots/standard-parts-library.png), [selection check](screenshots/standard-parts-check.png), [bill of materials](screenshots/standard-parts-materials.png), [choosing for a tree node](screenshots/standard-parts-tree-node.png), [phone width](screenshots/standard-parts-narrow.png), [cockpit readiness](screenshots/standard-parts-cockpit-readiness.png).
