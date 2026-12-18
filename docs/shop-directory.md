# Shop directory

A local list of fabrication shops, hardware stores, electronics and electrical suppliers and services that the user keeps. **Sourcing** in the 3D workspace's command bar, then **Shop directory…**, opens it. Everything in it was typed or imported by the user, or found by a lookup the user turned on: prices and lead times are estimates with a date, and nothing is a quote. MechaFlow contacts no shop. It contacts no provider either, unless the user turns on [Find nearby stores online](#finding-stores-online), which is off until they do.

## What a shop record holds

| Field | Notes |
| --- | --- |
| Name, date of the facts (`asOf`) | Required. |
| Kind | **Fabrication shop** (makes a part to order; the default, and what every earlier record is read as) or **Hardware store** (sells over the counter). |
| City or region, location | The location is a latitude and longitude. |
| Website, email, phone, services, notes | Only `http` and `https` addresses are kept. |
| Supplies | What a store sells or stocks, in your words: fasteners, bearings, small motors. |
| Pickup | **Yes**, **No** or not stated, with a note for the hours. Not stated is never read as yes. |
| Source | Set only on a store a [lookup](#finding-stores-online) found: the service, its entry (`node/123`), the tag it was found under, the day it was fetched, and the day you confirmed it, if you did. Present means unverified until confirmed. |
| Valid until | Optional. |
| Lead time in days, pieces per order | Ranges. |
| Delivery | A flat charge, a charge per straight-line km and days in transit. |
| Machines | Process, catalog materials, largest part, minimum wall, smallest hole, tolerance held, and setup, per-hour and per-piece prices. |

Anything left empty is **not stated**, which is never read as a pass or as zero. Figures past their valid-until date give no estimate. Figures with no end date are marked old after 90 days.

## Location and distance

Set **Your location** by typing a latitude and longitude, or press **Use my location** to let the browser say once. The button asks the device only when pressed, takes one reading and rounds it to about 100 m. It is not offered in the desktop app: the shell registers no permission handler and there is no verified way to ask the operating system there, so type the point instead. The exact location is kept in the workspace folder, never in a shop pack, a CSV or any other export, and it never leaves this computer. The only copy that can is the rounded one a lookup sends if you turn it on (see below).

Distance is the great circle between the two points, so roads are longer. It follows the project's [unit system](units.md): km in metric, miles in US customary, in the list, the map, the reasons a shop is ruled out and the **Within** limit (typed in either unit). The charge per distance a shop records is stored per km and shown per mile in US customary. **Show** filters the list to fabrication shops or hardware stores. No geocoding service is used for this: a typed or device location is the only way to set it.

## The map

[Sourcing](sourcing.md) draws the shops around you as a diagram: you at the centre, each shop at its distance and compass direction (north up), rings at round distances. It is made from the coordinates in this directory. No map library, tile, font or script is loaded and no request is made, so it works with no network. A shop with no place listed is named apart, not pinned. Pins are numbered in the list beside the map, and two shops too close to tell apart are drawn side by side with a line back to the true spot.

## Import and export

**Import…** reads a JSON shop pack or a CSV. A file is taken whole or not at all, with the line or field that is wrong. Where it holds a shop you already have (same identity), you choose whether to replace yours. Imported records are marked as imported until you save them.

- **JSON shop pack**: `{"format": "mechaflow-cad.shop-pack", "schema_version": "1.0", "shops": [...]}`. Fields are those of `Shop` in `src/shops/schema.ts`. A missing `id` is made from the name. Unknown fields are refused. A pack holding a store from OpenStreetMap carries an `attribution` line with its licence, and each such store its `source`.
- **CSV**: one row per machine; `kind` (`fabrication`, `hardware`, `electronics` or `electrical`), `supplies`, `pickup` (`yes` or `no`) and `pickup_hours` are columns of the shop; rows with the same `shop_id` (or, without one, the same `shop_name`) are one shop. `shop_name` and `as_of` are required columns. Lists (`services`, `materials`) are separated by semicolons. `source`, `source_ref`, `source_tag`, `source_fetched` and `source_confirmed` are the columns of a store a lookup found. `process` and `materials` take identities or names. **CSV template** (**Export CSV** once there are shops) gives every column.

`tests/fixtures/shops/synthetic-shops.json`, `synthetic-hardware-store.json` and `synthetic-electronics-suppliers.json` (an electronics supplier that offers pickup and delivery, and an electrical supplier that delivers only) are made-up test data, labelled as such in every name. No business in them exists, and their phone numbers are in the fictional 555-01xx range.

## Matching a part to shops

[Sourcing](sourcing.md) shows what `matchShops` in `src/shops/match.ts` finds. For a custom part with a [process](process-rules.md) and a built solid it returns each shop as `match`, `unknown` or `excluded`, with reasons:

- **Who is asked**: only fabrication shops. A hardware store, an electronics supplier or an electrical supplier sells over the counter and is not matched to a custom part.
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
| `shops/directory.json` in the workspace folder | Your shops, location and the store lookup choice (on or off, how coarsely to round, which server, and the areas already asked about), shared by every project |
| `sourcing/plan.json` in a project folder | That project's sourcing records; included in its export bundle |

Neither is part of a part or assembly document, so the [document format](document-schema.md) does not change.

## Buy and make

The bill of materials (**Standard parts** > **Materials**) lists **Buy** (standard parts, priced from the library) apart from **Make** (your own parts, with their process and material). Its CSV says which is which.

## Screenshots

[Directory](screenshots/shops-directory.png), [machines](screenshots/shops-machines.png), [phone width](screenshots/shops-narrow.png), [buy and make](screenshots/shops-materials.png), [offline map with contacts, pick up or deliver and kind filter](screenshots/sourcing-shop-map.png), [Find nearby stores online, off and saying what it sends](screenshots/sourcing-nearby-stores-off.png), [its results, unverified, in Where to buy](screenshots/sourcing-nearby-stores-found.png), [a store it found in the directory](screenshots/shops-directory-found-store.png). The shops shown are the synthetic test data; the stores a lookup found in those pictures are made up by a stubbed service.

## Finding stores online

**Find nearby stores online**, under **Where to buy** in [Sourcing](sourcing.md#where-to-buy), looks for hardware stores, electronics suppliers and electrical suppliers around you in OpenStreetMap's data. It is **off by default**. Nothing is asked until you turn it on and then press **Find nearby stores**, and the page says what is sent, to whom and in what form, before and after you turn it on.

**What is sent.** One search for each of five kinds of store (hardware stores, home-improvement stores, trade suppliers, electronics suppliers and electrical suppliers), one second apart, to `nominatim.openstreetmap.org`, run by the OpenStreetMap Foundation (or to another server you name under *Advanced*). Each is a plain `GET` with no cookie, account or body, and its address holds only a search area of about 33 km across, centred on **your location rounded** to about 10 km (the default) or about 1 km, and the tag searched (`[shop=hardware]`, `[shop=doityourself]`, `[shop=trade]`, `[shop=electronics]`, `[shop=electrical]`; the last two are OpenStreetMap's tags for electronics shops and for electrical supplies). **The exact location, the design, the parts, the shops and your name are not sent.** The page shows the rounded point beside the exact one it hides, and lists the five addresses exactly as they will be requested. Like any web request it also carries your IP address and, from a browser, the address of the page.

**What comes back.** Nominatim's answer is untrusted: `readNearbyStores` (`src/sourcing/providers.ts`) keeps only named places with a usable position under the tag asked for, drops anything else, keeps links only if they are `http` or `https`, and strips control characters. The nearest 30 to your exact location (worked out here) go into the directory, kept as a hardware store, or as an electronics or electrical supplier when it was found under that tag, and marked as in the *Source* field: **Unverified**, **from OpenStreetMap**, with the day they were fetched and a link to the entry. A phone number, email, website, address or opening hours is written only where OpenStreetMap has it (hours go into the notes, dated, as it wrote them). Pickup, delivery, supplies, prices and stock are never filled in: the data does not know them. You can edit a store like any other; its source stays, and **I confirmed these details myself** turns *Unverified* into *Confirmed by you* with the date. A later lookup refreshes a store you did not change or confirm and leaves the others alone. **Remove unverified stores** takes out the ones nobody has changed or confirmed.

**Never stock or price.** A standard part shows the kinds of store that may sell it (see [Where to buy](sourcing.md#where-to-buy)) and the nearest of your listed stores of those kinds, always with *call to confirm*.

### The service's terms, and how this follows them

Read on 2026-12-17; they may change without notice.

- [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/) asks for: no more than one request a second; a valid Referer or User-Agent that identifies the application; clear attribution; the ODbL share-alike licence; use triggered by an end user, for a moderate number of users; no systematic queries or downloading all the points in an area; no auto-complete; results cached; and a way to switch the service at its request without a software update. It also says its API may be offered only by a deliberate decision of the developer who answers for the policy.
- **Why Nominatim and not Overpass.** The [Overpass API wiki](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances) says the main public server is for the OpenStreetMap community's own queries and that use by websites and apps is strongly discouraged. The other public instances it lists are run by third parties, some outside the OpenStreetMap Foundation, and a lookup built on them would send a location to an operator the user cannot easily inspect. So the lookup uses Nominatim, as a search the user starts.
- **How it follows them.** The lookup is started only by the button, never on a timer or while typing. Its five searches are one second and a tenth apart, each asks for at most 20 results inside a box about 33 km across (a sample of the stores there, not all of them, and not ordered by distance by the service), and nothing is requested twice: the area (the rounded point and precision) is remembered, and a repeat of it within a day is refused with the stores already in the directory shown instead. A search that failed is not remembered, so it can be tried again. A request that is refused (a 403 or 429) is reported in words and not retried. The server address can be changed under *Advanced* to any `https` server that answers like Nominatim, which is how the app can be switched away from the public one without a new version. The data is credited, with a link to its licence, beside every result and in a shop pack holding any of it; a pack or CSV keeps each store's `source`.
- **Identification.** The desktop app puts `User-Agent: MechaFlow-CAD (+https://github.com/SimplyAvi/mechaflow-cad)` on these searches, and on nothing else the window requests (`desktop/request-identity.cjs`). A web page cannot set its own User-Agent, so in a browser the service sees the address of the page as the Referer instead. Opened from `localhost` that does not name the app: use the desktop app, or host your own, if you want to rely on this feature more than occasionally. The name is a generic app name, never a person, and no key or secret is used or needed.
- **Attribution and licence.** Store data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/). A shop pack that holds some says so in its `attribution` field. A few stores copied into your own directory are a small extract, but if you share the pack the licence's share-alike and attribution terms apply to those records.

### What it does not do

It does not show real map tiles (the [map](#the-map) stays offline), does not read stock or prices, and does not search for bearing specialists or other store types than the five above. The two electronics tags were not checked against a live service for this version: a lookup that finds none says so and does not claim there are none. Later, in the same provider seam, another source could be added, such as a commercial places service whose key you would supply at run time.
