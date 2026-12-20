# Sourcing

**Sourcing** in the 3D workspace's command bar answers where to have a design's parts made, what to buy instead, and what to send a shop. It works from the [shop directory](shop-directory.md) and the standard parts library, on this computer. Every price and lead time is an estimate from figures you recorded, with their date. Nothing is a quote, and nothing is sent anywhere unless you turn on [Find nearby stores online](#where-to-buy), which is off by default and sends only a rounded location.

It asks about one design (every custom part it places, and those modeled for its tree but not placed yet) or about one part.

## Make or buy

What the custom parts would come to at the shops they would go to now, beside what the standard parts come to at their recorded list prices. A figure that leaves something out says how much.

## Shops ranked for this design

Every shop, ordered by how many of the parts it can make, then how many to ask about, then by **Rank by** (lead time, price or distance). Each shows one order of everything it might take.

Each card shows how to reach the shop up front: **Call** and **Email** links (a `tel:` and a `mailto:` link, made only from a number or an address that looks like one) with **Copy** beside each, and its website. Under them are the shop's kind (fabrication shop or hardware store), what it supplies, whether it offers pickup, its delivery charge and days in transit, and its distance. A shop with nothing recorded says so. A hardware store is shown but not matched to custom parts: it sells over the counter. Stock and prices are never implied: call to confirm.

### Pick up or deliver

The **Pick up / Deliver** switch changes the figures. Delivered, a shop's lead time includes its days in transit and an order includes its delivery charge. Picked up, both are left out and the estimate says you make the trip, with the distance. A shop that says it does not offer pickup is marked and listed after those that do; one that has not said is left where it is and is not called a pickup shop.

### Shop map

**Your location**, typed or **Use my location** (see [location](shop-directory.md#location-and-distance)), puts the shops on an offline map: distance and direction from you, no network, no map data. **Show** narrows the map and the cards to fabrication shops, hardware stores, and the electronics or electrical suppliers you keep. Choosing a shop in the list beside the map marks it on the map and on its card.

**Needed within, days** is when the whole build is needed. It is a lead time limit on every part, on top of each part's own.

## Where to buy

For the standard parts a design places, and the wire and connectors of its wiring, **Where to buy** (after **Standard parts to buy**) says what kinds of store may sell each kind of part and lists the nearest stores in your [shop directory](shop-directory.md) of those kinds, nearest first, each with its phone, email and website and *call to confirm*:

| Part | May be sold at |
| --- | --- |
| Screws, nuts, washers | hardware stores, home-improvement stores, trade suppliers |
| Pins | hardware stores, trade suppliers |
| Threaded inserts | trade suppliers, electronics suppliers, hardware stores |
| Blind rivets | hardware stores, home-improvement stores, trade suppliers |
| Die springs | trade suppliers |
| Shaft couplings | trade suppliers, electronics suppliers |
| Bearings | trade suppliers, hardware stores |
| Extrusions | trade suppliers, electronics suppliers |
| Ball plungers | trade suppliers |
| Motors | trade suppliers, electronics suppliers (a stepper or servo is rarely a hardware-store item) |
| Controller boards, stepper drivers, DC-DC converters | electronics suppliers |
| Power supplies, relays | electronics suppliers, electrical suppliers |
| Emergency stops | electrical suppliers, electronics suppliers, trade suppliers |
| Limit switches | electronics suppliers, electrical suppliers, hardware stores |
| Fuses | electrical suppliers, hardware stores, electronics suppliers |
| Wire | electronics suppliers, electrical suppliers, hardware stores |
| Connectors | electronics suppliers, electrical suppliers |

**Wire and connectors** come from the wiring (see [wiring and electronics](wiring-electronics.md#the-harness-as-things-to-buy)): wire by gauge and colour with its cut length in the project's units, and connectors by type and pin count. They join the standard parts in this list and in **Materials** in the Standard parts panel, where they are marked *Not priced* (the library has no wire or connector prices) and the CSV carries them as `harness` rows, wire in metres. Wire for a run with no route yet cannot be cut to length and is not counted; the list says so.

This is guidance about where to ask. It never says a store has a part, how many, or what it costs: no list here knows. A store you keep as a hardware store, an electronics supplier or an electrical supplier counts as that kind, and a note that its supplies mention the part is shown as your own note.

**Find nearby stores online** in the same section fills the directory from OpenStreetMap when you ask. It is off until you turn it on; it says what is sent and to whom, offers your location rounded to about 10 km or about 1 km, and shows the five requests exactly as they will be made before any is. What it finds is marked **Unverified**, with its source and the day, and is editable. See [Finding stores online](shop-directory.md#finding-stores-online) for what is sent, how the service's usage policy is followed, and what it does not do.

## Shops for custom parts

For each part, the [matcher](shop-directory.md#matching-a-part-to-shops) puts shops that can make it first, then those to ask, ordered by **Rank by**. The reasons a shop is unsure or ruled out are shown; **What it rests on** has the rest, with the lines of the estimate. The shop's phone, email and website are on the card above it.

**What you need** (pieces, tolerance, distance, lead time and, for processes the app cannot time, machine hours each) and the shop you **Choose** are saved in the project as [sourcing records](shop-directory.md#sourcing-records). Pieces left empty follows the number the design places.

## One shop for several parts

Where giving one shop several parts would make the whole plan cheaper or sooner than it is now, the view says so, with both figures. **Choose** pins those parts to it.

- Delivery is counted once for each shop. Setup is counted once for each different part, even where a shop records it per order, so a batch never looks cheaper than the figures support.
- A saving is claimed only when every part on both sides has a price and both count delivery alike. Overlapping ranges are pointed out.
- A shop's largest order applies to the parts together.

## Quote packets

**Quote packet** saves a ZIP for one part, for the parts a shop might take, or for all of them. You attach it to your own message to the shop.

| File | What |
| --- | --- |
| `README.txt` | The request in words, with what is still undecided |
| `parts.csv`, `request.json` | The same as a table and as data |
| `<part>/<part>-drawing.pdf`, `.dxf` | The [2D drawing](drawings.md), with its tolerances and notes |
| `<part>/<part>.step` | The exact solid |
| `<part>/<part>.stl` | Printed parts, standing as set up; also imported shapes with no exact geometry |

Each part states its material, process and print settings, quantity, general and asked tolerance, surface texture, notes and when it is needed. It carries the part’s [process label](fabrication.md), the same code as on its drawing, with what the label says of heat treatment, finish and marking, and the drawing’s own finish and heat treatment notes beside it. A packet holds no shop, price, estimate or location.

## Provider adapters

`src/sourcing/providers.ts` is the seam for anything that would send something out. Every provider says in `sends` what leaves this computer and where it goes, and is off until the user turns it on. No quoting service is connected, and none is needed. The one built-in adapter is the optional [store lookup](shop-directory.md#finding-stores-online), `osmStores.ts`. The seam for a quoting service:

```ts
interface QuoteProvider {
  id: string; name: string;
  sends: string;   // what leaves this computer and where it goes
  requestQuote(packet: QuotePacket, signal?: AbortSignal): Promise<unknown>;
}
```

The rules an adapter is held to:

- **Opt-in.** `askProvider` sends nothing for a provider the user has not turned on. Show `sends` before offering the switch.
- **Checked.** The answer is untrusted. `readProviderQuote` wants a reference, a price, a lead time or `null`, and a `validUntil` that has not passed.
- **Quote means quote.** Only an answer that passed is a `ProviderQuote`. Everything else stays an estimate.
- **Never required.** Ranking, batching and packets work with no provider. Keys come from the user at run time and are never stored in a project or the repository.

A store lookup is a `StoreLookupProvider`: the same `id`, `name` and `sends`, an `attribution` line, `describe(request)` (the requests, exactly, for the user to read) and `lookupStores(request, signal)`. Its request holds a point that is already rounded and the kinds of store, so the exact location cannot reach it. `askStoreProvider` sends nothing for a provider that is off, and `readNearbyStores` checks what comes back: a record that is not usable is dropped, and what passes is a `NearbyStore` dated today, which `src/shops/lookupShops.ts` turns into an unverified directory record.

Ordering and payment are out of scope.

## Code

`src/sourcing/`: `parts.ts` (what a design needs), `rank.ts` (ordering, orders, batching), `packet.ts` (quote packets), `providers.ts`, `osmStores.ts` (the OpenStreetMap lookup), `NearbyStores.tsx`, `WhereToBuy.tsx` and `soldAt.ts` (store types for each part), and `SourcingView.tsx`. `src/shops/`: `ShopMap.tsx` and `mapLayout.ts` (the map), `ShopContact.tsx`, `LocationControl.tsx`.

Screenshots at 1440x900: [where to buy electronics, wire and connectors](screenshots/sourcing-where-to-buy-electronics.png) and [Materials with the wiring's wire and connectors](screenshots/standard-parts-materials-wire.png). The suppliers shown are the synthetic test data. The budget rate: [not entered](screenshots/checks-budget-rate.png) and [entered](screenshots/checks-budget-pass.png), in [checks](checks.md).
