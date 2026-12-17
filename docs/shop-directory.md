# Shop directory

A local list of fabrication shops, hardware stores and services that the user keeps. **Sourcing** on the 3D workspace ribbon, then **Shop directory…**, opens it. Everything in it was typed or imported by the user: prices and lead times are estimates with a date, and nothing is a quote. MechaFlow contacts no shop and no provider.

## What a shop record holds

| Field | Notes |
| --- | --- |
| Name, date of the facts (`asOf`) | Required. |
| Kind | **Fabrication shop** (makes a part to order; the default, and what every earlier record is read as) or **Hardware store** (sells over the counter). |
| City or region, location | The location is a latitude and longitude. |
| Website, email, phone, services, notes | Only `http` and `https` addresses are kept. |
| Supplies | What a store sells or stocks, in your words: fasteners, bearings, small motors. |
| Pickup | **Yes**, **No** or not stated, with a note for the hours. Not stated is never read as yes. |
| Valid until | Optional. |
| Lead time in days, pieces per order | Ranges. |
| Delivery | A flat charge, a charge per straight-line km and days in transit. |
| Machines | Process, catalog materials, largest part, minimum wall, smallest hole, tolerance held, and setup, per-hour and per-piece prices. |

Anything left empty is **not stated**, which is never read as a pass or as zero. Figures past their valid-until date give no estimate. Figures with no end date are marked old after 90 days.

## Location and distance

Set **Your location** by typing a latitude and longitude, or press **Use my location** to let the browser say once. The button asks the device only when pressed, takes one reading and rounds it to about 100 m. It is not offered in the desktop app: the shell registers no permission handler and there is no verified way to ask the operating system there, so type the point instead. The location is kept in the workspace folder, never in a shop pack, a CSV or any other export.

Distance is the great circle between the two points, so roads are longer. It follows the project's [unit system](units.md): km in metric, miles in US customary, in the list, the map, the reasons a shop is ruled out and the **Within** limit (typed in either unit). The charge per distance a shop records is stored per km and shown per mile in US customary. **Show** filters the list to fabrication shops or hardware stores. No geocoding service is used.

## The map

[Sourcing](sourcing.md) draws the shops around you as a diagram: you at the centre, each shop at its distance and compass direction (north up), rings at round distances. It is made from the coordinates in this directory. No map library, tile, font or script is loaded and no request is made, so it works with no network. A shop with no place listed is named apart, not pinned. Pins are numbered in the list beside the map, and two shops too close to tell apart are drawn side by side with a line back to the true spot.

## Import and export

**Import…** reads a JSON shop pack or a CSV. A file is taken whole or not at all, with the line or field that is wrong. Where it holds a shop you already have (same identity), you choose whether to replace yours. Imported records are marked as imported until you save them.

- **JSON shop pack**: `{"format": "mechaflow-cad.shop-pack", "schema_version": "1.0", "shops": [...]}`. Fields are those of `Shop` in `src/shops/schema.ts`. A missing `id` is made from the name. Unknown fields are refused.
- **CSV**: one row per machine; `kind` (`fabrication` or `hardware`), `supplies`, `pickup` (`yes` or `no`) and `pickup_hours` are columns of the shop; rows with the same `shop_id` (or, without one, the same `shop_name`) are one shop. `shop_name` and `as_of` are required columns. Lists (`services`, `materials`) are separated by semicolons. `process` and `materials` take identities or names. **CSV template** (**Export CSV** once there are shops) gives every column.

`tests/fixtures/shops/synthetic-shops.json` and `synthetic-hardware-store.json` are made-up test data. No business in them exists, and their phone numbers are in the fictional 555-01xx range.

## Matching a part to shops

[Sourcing](sourcing.md) shows what `matchShops` in `src/shops/match.ts` finds. For a custom part with a [process](process-rules.md) and a built solid it returns each shop as `match`, `unknown` or `excluded`, with reasons:

- **Who is asked**: only fabrication shops. A hardware store is not matched to a custom part.
- **Capability**: the shop's machine is held to the part's process rules with the shop's own limits in place of the profile's (size, wall, hole), plus material. Where a shop states no limit, a warning the part already has stays open as `unknown`.
- **Order**: tolerance, quantity, distance and lead time, for what the sourcing record asks.
- **Design warnings** that no choice of shop settles (overhangs, sheet thickness, draft and the like) are returned apart from the shops.
- **Estimate** (`estimate.ts`): setup, machine time or price per piece, and delivery (or, when the order is [picked up](sourcing.md#pick-up-or-deliver), no delivery charge), as ranges with their date. Print time comes from the [print estimate](3d-printing.md); other processes need hours per piece from the user.

A match is a reason to ask the shop, not a promise that it will make the part.

## Sourcing records

`PartSourcing` (quantity, tolerance, greatest distance, longest lead time, machine hours and a pinned shop, by part `definitionId`) is what a project needs of the shops, with `neededWithinDays` for the whole build. [Sourcing](sourcing.md) edits it. A null quantity follows the number the design places.

## Where it is kept

| File | What |
| --- | --- |
| `shops/directory.json` in the workspace folder | Your shops and location, shared by every project |
| `sourcing/plan.json` in a project folder | That project's sourcing records; included in its export bundle |

Neither is part of a part or assembly document, so the [document format](document-schema.md) does not change.

## Buy and make

The bill of materials (**Standard parts** > **Materials**) lists **Buy** (standard parts, priced from the library) apart from **Make** (your own parts, with their process and material). Its CSV says which is which.

## Screenshots

[Directory](screenshots/shops-directory.png), [machines](screenshots/shops-machines.png), [phone width](screenshots/shops-narrow.png), [buy and make](screenshots/shops-materials.png), [offline map with contacts, pick up or deliver and kind filter](screenshots/sourcing-shop-map.png). The shops shown are the synthetic test data.
