# Shop directory

A local list of fabrication shops and services that the user keeps. **Sourcing** on the 3D workspace ribbon, then **Shop directory…**, opens it. Everything in it was typed or imported by the user: prices and lead times are estimates with a date, and nothing is a quote. MechaFlow contacts no shop and no provider.

## What a shop record holds

| Field | Notes |
| --- | --- |
| Name, date of the facts (`asOf`) | Required. |
| City or region, location | The location is a latitude and longitude. |
| Website, email, phone, services, notes | Only `http` and `https` addresses are kept. |
| Valid until | Optional. |
| Lead time in days, pieces per order | Ranges. |
| Delivery | A flat charge, a charge per straight-line km and days in transit. |
| Machines | Process, catalog materials, largest part, minimum wall, smallest hole, tolerance held, and setup, per-hour and per-piece prices. |

Anything left empty is **not stated**, which is never read as a pass or as zero. Figures past their valid-until date give no estimate. Figures with no end date are marked old after 90 days.

## Location and distance

Set **Your location** to sort shops by distance and filter them with **Within … km**. Distance is the great circle between the two points, so roads are longer. No map or geocoding service is used. The location stays in the workspace folder and is in no export.

## Import and export

**Import…** reads a JSON shop pack or a CSV. A file is taken whole or not at all, with the line or field that is wrong. Where it holds a shop you already have (same identity), you choose whether to replace yours. Imported records are marked as imported until you save them.

- **JSON shop pack**: `{"format": "mechaflow-cad.shop-pack", "schema_version": "1.0", "shops": [...]}`. Fields are those of `Shop` in `src/shops/schema.ts`. A missing `id` is made from the name. Unknown fields are refused.
- **CSV**: one row per machine; rows with the same `shop_id` (or, without one, the same `shop_name`) are one shop. `shop_name` and `as_of` are required columns. Lists (`services`, `materials`) are separated by semicolons. `process` and `materials` take identities or names. **CSV template** (**Export CSV** once there are shops) gives every column.

`tests/fixtures/shops/synthetic-shops.json` is made-up test data. No business in it exists.

## Matching a part to shops

[Sourcing](sourcing.md) shows what `matchShops` in `src/shops/match.ts` finds. For a custom part with a [process](process-rules.md) and a built solid it returns each shop as `match`, `unknown` or `excluded`, with reasons:

- **Capability**: the shop's machine is held to the part's process rules with the shop's own limits in place of the profile's (size, wall, hole), plus material. Where a shop states no limit, a warning the part already has stays open as `unknown`.
- **Order**: tolerance, quantity, distance and lead time, for what the sourcing record asks.
- **Design warnings** that no choice of shop settles (overhangs, sheet thickness, draft and the like) are returned apart from the shops.
- **Estimate** (`estimate.ts`): setup, machine time or price per piece, and delivery, as ranges with their date. Print time comes from the [print estimate](3d-printing.md); other processes need hours per piece from the user.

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

[Directory](screenshots/shops-directory.png), [machines](screenshots/shops-machines.png), [phone width](screenshots/shops-narrow.png), [buy and make](screenshots/shops-materials.png). The shops shown are the synthetic test data.
