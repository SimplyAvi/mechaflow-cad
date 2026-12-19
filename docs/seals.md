# Seal grooves

**Seal groove** (Features, under **Remove material**) cuts a groove for an O-ring or a cord gasket and checks that it seals. Choose where it goes and what seals in it; the depth, width and limits come from the cited standard and move when the seal changes.

## Where it goes

- **A flat face**: a face seal. The groove is a circle, or for cord a rounded rectangle, centered at U and V on the face. A round groove for a ring takes the diameter that seats the ring against the wall the pressure pushes it to (its outside at the outer wall for pressure from inside, its inside at the inner wall for pressure from outside, where a metric ring is stretched 2%), unless you type one. Cord takes the diameter you give.
- **A shaft or a bore**: a radial seal, a given distance from either end of the round face to the middle of the groove. A new groove takes the ring that fits the diameter until you choose a size. AS568 steps are coarse, so some diameters have no size of a given thickness within the usual fit; the check then says so.

The kernel refuses a groove that runs off the face or the end of the round face, has no whole wall on either side, breaks out of a wall, crosses another cut, would be closed over by material so that no ring could be fitted (under a boss or arm, or round a face that is only part of a circle, such as a rounded corner), or would split the part. A groove may sit flush against a shoulder, which is then its wall. A groove is not copied by patterns or Mirror.

## What seals in it

| Seal | Sizes | Groove and limits from |
| --- | --- | --- |
| AS568 O-ring | every dash from -004 to -475 | Parker O-Ring Handbook ORD 5700: table 4-2 (sizes), design charts 4-3 (face) and 4-2 (static radial), sections 3.3 (stretch) and 3.7 (gland fill) |
| Metric O-ring | thickness 1.8, 2.65, 3.55, 5.3 or 7 mm, any inside diameter | Trelleborg O-Rings and Back-up Rings catalog, June 2024, after ISO 3601-2: table 23 (groove), figure 18 (compression), section B.2.3 (stretch) |
| Cord gasket | the same thicknesses and the inch ring thicknesses, cut to the groove | the same, by thickness |

The figures are in `data/standard-components.seed.json` with each document's URL and the date it was read; both also appear in the [reference index](reference-index.md). `src/library/seals.ts` reads them. A document stores only which seal a groove is for (`as568` and the dash, or the metric or cord size), never its groove.

How the published figures are used:

- A Parker face groove takes the middle of the chart's depth and width bands; a radial groove the low end of them, with half the least diametral clearance as the gap. The narrower vacuum and gas width is named in the panel.
- A Trelleborg groove takes the table's depth and width with no gap. Its compression limits are read from the curves of figure 18 to the nearest half percent, and lie on a straight line between the plotted thicknesses.
- Parker and Trelleborg allow different squeeze, so each groove is judged against its own maker's range.

The **gap** is the room between this part and the one it seals against, so the groove is cut shallower than the published gland depth by it. Depth, width, gap and both squeeze limits can be typed over; a blank field follows the standard, so one squeeze limit can be typed and the other left to move with the seal. The ring chosen or suggested for a shaft or bore is the one that fits the depth and gap as typed.

## The check

The panel shows each limit as you type, and Checks carries one row for each groove, **Pass** or **Fail** with the margin in percentage points and what to change:

| Limit | What it is |
| --- | --- |
| Squeeze | the ring's thickness less the depth and gap, over its thickness |
| Gland fill | the ring's section over the groove's section, at most 90% |
| Stretch over a shaft | the groove floor over the ring's inside diameter: 0 to 5% for AS568, 2 to 8% for metric |
| Squeeze into a bore groove | the ring's outside over the groove floor: 0 to 5%, 3% over 250 mm |
| Face groove wall | a ring under internal pressure up to 2% larger than the outer wall; under external pressure the inner wall up to 3% larger than the ring, and for a metric ring at least 1% larger |

Under 20 mm inside diameter the makers allow a wider range without naming a figure, so a ring that small outside the usual stretch still reads Fail, and the check says so. A metric ring suggested for a shaft is stretched at least 3%, so it stays clear of the 2% minimum.

A groove also has to stay whole. When a later cut, hole, pattern, boss, revolve, loft or groove cuts into its walls or floor, or fills or covers it, Checks reads **Fail** and names that feature. Rounding or chamfering the groove's own edges does not count as breaking it.

For cord the panel also gives the length to cut, measured along the groove.

Everything is at **nominal sizes**. Tolerances, surface finish, material, temperature, fluid and the pressure that would need a back-up ring are not judged, and the groove's corner radius is given but not modeled. Flat sheet gaskets are not offered: no cited groove or compression standard for them is recorded here. Rings are not listed in the bill of materials.

On a [2D drawing](drawings.md) a groove is called out as a groove with its seal, not as the holes and bosses its walls would otherwise read as: with both wall diameters and the depth on a face, the floor diameter and width round a shaft or bore (where one of its walls, or the face it is flush with, is dimensioned to place it), and the width, depth and both corner radii for a rectangle (where its outer walls, or the centers of its round ends, are dimensioned to place it). Its faces are also left out where hole and shaft sizes are compared, and a groove in a screw hole's bore does not count as another wall for the screw's shear planes, with its edges rounded or not.
