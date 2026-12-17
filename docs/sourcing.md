# Sourcing

**Sourcing** on the 3D workspace ribbon answers where to have a design's parts made, what to buy instead, and what to send a shop. It works from the [shop directory](shop-directory.md) and the standard parts library, entirely on this computer. Every price and lead time is an estimate from figures you recorded, with their date. Nothing is a quote, and nothing is sent anywhere.

It asks about one design (every custom part it places, and those modeled for its tree but not placed yet) or about one part.

## Make or buy

What the custom parts would come to at the shops they would go to now, beside what the standard parts come to at their recorded list prices. A figure that leaves something out says how much.

## Shops ranked for this design

Every shop, ordered by how many of the parts it can make, then how many to ask about, then by **Rank by** (lead time, price or distance). Each shows one order of everything it might take.

Each card shows how to reach the shop up front: **Call** and **Email** links (a `tel:` and a `mailto:` link, made only from a number or an address that looks like one) with **Copy** beside each, and its website. Under them are the shop's kind (fabrication shop or hardware store), what it supplies, whether it offers pickup, its delivery charge and days in transit, and its distance. A shop with nothing recorded says so. A hardware store is shown but not matched to custom parts: it sells over the counter. Stock and prices are never implied: call to confirm.

### Pick up or deliver

The **Pick up / Deliver** switch changes the figures. Delivered, a shop's lead time includes its days in transit and an order includes its delivery charge. Picked up, both are left out and the estimate says you make the trip, with the distance. A shop that says it does not offer pickup is marked and listed after those that do; one that has not said is left where it is and is not called a pickup shop.

### Shop map

**Your location**, typed or **Use my location** (see [location](shop-directory.md#location-and-distance)), puts the shops on an offline map: distance and direction from you, no network, no map data. **Show** narrows the map and the cards to fabrication shops or hardware stores. Choosing a shop in the list beside the map marks it on the map and on its card.

**Needed within, days** is when the whole build is needed. It is a lead time limit on every part, on top of each part's own.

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

None is connected, and none is needed. `src/sourcing/providers.ts` is the seam for a quoting service:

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

Ordering and payment are out of scope.

## Code

`src/sourcing/`: `parts.ts` (what a design needs), `rank.ts` (ordering, orders, batching), `packet.ts` (quote packets), `providers.ts`, and `SourcingView.tsx`. `src/shops/`: `ShopMap.tsx` and `mapLayout.ts` (the map), `ShopContact.tsx`, `LocationControl.tsx`.
