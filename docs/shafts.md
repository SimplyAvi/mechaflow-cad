# Shafts: keyways and retaining ring grooves

A shaft is an ordinary part. **New shaft** (in the document bar) makes a 20 mm low-carbon steel shaft, 100 mm long, lying along X: a circle sketch with a diameter dimension and an extrusion, both changed like any other. A keyway and a ring groove go on any round shaft, however it was modeled, and along any round bore.

Both features store a reference to a standard part and where it sits, never its sizes. The sizes are read from the cited tables in [`data/standard-components.seed.json`](../data/standard-components.seed.json) by the diameter of the shaft or bore as it is built, so changing the diameter changes the key, the keyseat, the ring and the groove with it. Where the standard has nothing for a diameter, the feature says so and is not built.

| Table | From |
| --- | --- |
| DIN 6885 parallel keys, for diameters over 6 mm up to 110 mm: section, keyseat depths in shaft and hub, lengths | [Fasten.it](https://fasten.it/en/norms/norm/din_6885-1) (the 1968 edition, since withdrawn; its sizes agree with current charts) |
| ASME B17.1 square keys, for diameters over 5/16 in up to 4-1/2 in | [Noramark](https://www.noramark.com/resources/charts/keyway-dimensions/) |
| DIN 471 external retaining rings, 3 mm to 100 mm: ring, groove, edge margin and load capacities | [AMES](https://amesweb.info/Fasteners/Retaining-Ring/Circlips-External-Shafts-Metric.aspx) |
| DIN 472 internal retaining rings for bores, from 8 mm: the same figures | [AMES](https://amesweb.info/Fasteners/Retaining-Ring/Circlips-Internal-Bores-Metric.aspx) |
| Cold drawn key steel, yield strength by thickness | [Roymech, EN 10277-2](https://roymech.org/Useful_Tables/Matter/Steel_Data/Steel-10277.html) |
| Shear yield as 0.577 of tensile yield | [von Mises yield criterion](https://en.wikipedia.org/wiki/Von_Mises_yield_criterion) |

## Keyway

Choose the shaft or bore from the list or click it in the view, then the standard (DIN 6885, or ASME B17.1 where the part is shown in inches), rounded or square ends (form A or B) and the length. On picking a surface the length starts at the longest standard one that fits and is no more than one and a half diameters; where the surface is interrupted, no longer than it needs to bear on as much of it. **Turned** rotates the keyway about the axis from the top.

- **On a shaft** the keyseat starts a stated distance from one end of the round face (**Start from the other end** swaps ends) and is as deep as the standard tables. A B17.1 keyseat floor is half the key below the chord the key's width makes.
- **In a bore** the hub's keyseat runs the whole length of the bore.

A surface that a groove has split in two is still picked and measured as one.

## Retaining ring groove

Choose the shaft or bore: a shaft takes the DIN 471 ring for its diameter and a bore the DIN 472 one. The ring gives the groove's diameter and width, and the distance from the end starts at the least its standard allows. The diameter must be one the table lists (within 0.01 mm). A bore's groove is cut out into the wall, and is refused where the wall is too thin to stay whole round it.

## Will it hold?

Each panel asks, when wanted, for the load, and says **Pass** or **Fail** with the weakest limit and how many times the load it takes. The same rows appear in the [Checks](checks.md) panel with each limit's share. A load passes only if, times the project's required safety factor, it is within every limit.

**Key**, under a torque `T` on a diameter `d`, so a force `2T/d` at the surface. `l` is the key's straight length (length less width for form A, the length for form B). Only what lies on the round surface counts, not what crosses a gap in it, such as a ring groove or the space between the two ears of a hinge. For a keyway in a bore it is no more than the bore's length, so a key longer than its hub is judged over the hub; where along the bore the key sits is not known, so it is taken to sit where the most of it bears. For a keyway in a shaft the hub's length is not known: the hub is taken to cover the whole straight length. `b` is the key's width:

- shear: `0.577 × Re(key) × b × l`;
- shaft keyseat bearing: `l ×` the depth the key bears on in the shaft `× min(Re(key), Re(shaft))`;
- hub keyseat bearing: the same with the hub.

The key's yield strength is the chosen key steel's for its height, or one you state. The strength of the part the keyway is in is its material's yield strength (across the layers where it is printed), or one you state; with neither, the keyseat is **Not checked**. The other side's strength is only what you state: without it a passing key is marked **Pass - read first**.

**Ring**, under an axial load: the DIN 471 or DIN 472 capacity of the ring, against a sharp-edged face or a chamfered one (up to the chamfer listed), and of the groove, which is the published figure at a 200 MPa yield point scaled to the yield strength of the part it is cut in. The published capacities hold no safety factor; the project's is applied. A groove closer than the edge margin to either end of its round surface, or to a gap or another groove already in it, **Fails**, with or without a load.

**Not counted:** a hub shorter than the key where the keyway is in the shaft, the shaft's own strength in torsion and bending, the stress raised by a keyseat or groove, fatigue, shock, reversing loads, a key's load-bearing length limit on long keys, and rings on spinning shafts above their rated speed.

## Buying them

An assembly's bill of materials lists one key for each keyway in a placed shaft, and one ring for each groove, sized once the part is built. A hub's keyseat takes its shaft's key, so it adds none: where the shaft is a bought part, such as a motor's, no key is listed, so check that it comes with one. Keys and rings have no list price and are not placed as components. **Where to buy** says what kind of store may sell them.

## Not here

Woodruff and tapered keys, splines and E-clips. A journal for a bearing is a [bearing seat](bearing-seats.md), and the end a jaw coupling goes on is a [coupling end](standard-parts.md#inserts-rivets-springs-and-couplings).
