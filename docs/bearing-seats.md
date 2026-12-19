# Bearing seats

**Bearing seat** (Features, Remove material) cuts the seat a standard deep groove ball bearing sits in: a bore with a shoulder in a flat face, or a journal turned on the end of a round shaft. Which one is made follows from what is clicked or chosen under **Where it goes**.

A seat stores which bearing it is for, which ring turns under the load and where it sits, never its sizes. Changing the bearing changes the bore or journal, the shoulder, the fits, the load check and the drawing with it.

## Where the sizes come from

The bearing's bore `d`, outside diameter `D`, width `B` and static load rating `C0` are the ones of the [library bearing](standard-parts.md) of the same basic designation, so a seat and the bearing placed in it cannot disagree. The rest is in [`data/standard-components.seed.json`](../data/standard-components.seed.json) under `bearingSeats`:

| Figure | From |
| --- | --- |
| Shaft and housing shoulder diameters and smallest ring chamfer, per bearing | [NSK rolling bearings, E126h](https://www.nsk.com/common/data/ctrgPdf/bearings/e126h.pdf) (625, 608), NSK product pages for the [6000ZZ](https://www.oss.nsk.com/6000zz-dgbb-sr.html) and [6200](https://www.oss.nsk.com/6200-dgbb-sr.html) |
| Fit classes and their limits | [NSK fits and tolerances, E9010c](https://www.nsk.com/content/dam/nsk/common/catalogs/ctrgPdf/bearings/e9010c.pdf) |
| Static equivalent load `max(Fr, 0.6 Fr + 0.5 Fa)` | [NSK rolling bearings, E126h](https://www.nsk.com/common/data/ctrgPdf/bearings/e126h.pdf) |
| Largest pure axial load, `0.25 C0` for bores up to 12 mm and `0.5 C0` above | [SKF deep groove ball bearings](https://www.famcocorp.com/uploads/product/Bearing/SKF/Ball-Bearing/Deep-Groove/SKF-Deep-Groove-Ball-Bearings-Catalog.pdf) |

Seats are offered for the 625, 608, 6000 and 6200. A shielded or sealed variant takes the same seat as its basic designation.

## The fits

| Under the load | Journal | Bore |
| --- | --- | --- |
| The shaft turns (inner ring) | js5 | H7 |
| The housing turns (outer ring) | h6 | M7 |

These are NSK's classes for ball bearings of these sizes under light loads, on steel shafts and in iron or steel housings. A light alloy part usually needs a tighter fit, and a printed one rarely holds the limits at all: print a test piece first. The solid is modeled at the nominal size; the class is written on the [drawing](drawings.md).

## A bore

The bearing drops in flush with the face, `B` deep at `D`, onto a shoulder with a bore of the housing shoulder diameter through it, or to a depth measured from the face. It is placed and dimensioned from edges as a [hole](frontend.md) is, and can be dragged.

It is refused where nothing would be left to hold the bearing: the part is no thicker there than the bearing is wide, a wider hole is already there, or the depth is no more than `B`. It is also refused where no wall would be left round the bearing, as on a round boss no wider than `D`.

## A journal

The end of the round face is turned to `d` for the bearing's width, and the step is its shoulder. Where the shaft is wider than the largest shoulder the bearing's shield allows, a collar of that diameter, 1 mm long, stands between the bearing and the shaft. That collar is MechaFlow's choice, not a published size.

**From the end** leaves the journal running that far past the bearing, so a [ring groove](shafts.md#retaining-ring-groove) can go in it to hold the bearing. **Start from the other end** swaps ends.

It is refused on a shaft no thicker than the bearing's bore, where the seat leaves none of the round face for a shoulder, where a hole in the shaft is too wide to leave any journal, and where anything past the chosen end is wider than the bearing's bore, so the bearing could not slide on. A chamfered or rounded end is still an end, and so is one with a narrower stub.

## Will it hold?

The panel asks, when wanted, for the radial and axial loads, and judges at the project's required safety factor. The same rows are in [Checks](checks.md).

- **Bearing static load:** the equivalent load against `C0`.
- **Bearing axial load:** against its largest pure axial load.
- **Seat pressure:** the radial load over `D × B` in a bore, `d × B` on a journal, against the part's yield strength. Where another feature has cut the bore or journal short, only the length left unbroken from the shoulder counts.
- **Shoulder pressure:** the axial load over the ring of the shoulder the bearing's ring touches, inside its chamfer.
- **Shoulder shear:** in a bore, the shoulder pushed out: `π × D ×` the unbroken material behind it `× 0.577 ×` yield.

The part's yield strength is its material's (across the layers where it is printed), or one you state; with neither, the seat is **Not checked**. The seat and shoulder are the ones the finished part has. Where either does not go all the way round, because the bore breaks out of the part or another feature cuts into it, both are **Not checked**. A shaft too thin to reach the smallest shoulder the inner ring needs **Fails** with or without a load. A shoulder holds the bearing one way only, and a passing axial load says so. The verdict stays with the panel's buttons, in view while the fields scroll.

**Not counted:** bearing life, speed, misalignment, fatigue, shock, the press or clearance the fit itself gives, and the shaft's own strength.

## When the bearing changes

Choose another bearing in the panel and the seat is recut for it. In an assembly, a seat joined to a library bearing of another designation is a **Note** in Checks and on the mate, and **Review: make the … seat for the … bearing** puts that one change in the review queue. Where a part has several seats on one axis, the seat meant is the one nearest the bearing, and a bearing that stands on a plain length of shaft or in a plain bore that suits it is not read against a seat elsewhere on the axis. The part is first built with that bearing in the seat, and the change is offered only if every feature still builds and every bearing seat is left whole. So it is not offered where the part has no room for that bearing: too little material behind a bore's shoulder or round its outside, or a shaft too thin, too short, too wide past its end or hollowed too wide.

A seat adds nothing to the bill of materials: place the bearing from Standard parts.

## Not here

Angular contact, roller, needle and thrust bearings, bushings, seals, locknuts, and two bearings preloaded against each other. A snap ring groove in a bore (DIN 472) is a [ring groove](shafts.md#retaining-ring-groove).
