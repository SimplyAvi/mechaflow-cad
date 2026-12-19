# 2D manufacturing drawings

**2D drawing** in the 3D workspace draws the open part for a machinist: orthographic views, a section, a pictorial view, dimensions from datums, a title block and notes, saved as PDF, DXF or SVG. It is a basic drawing after ISO 128 and ISO 129-1. It names the standards it follows and reproduces none of them.

It needs a part with an exact solid: one that has been extruded, revolved or lofted. Standard parts are bought rather than made, so they are not drawn. Assembly drawings, full geometric tolerancing and 3D annotations are not covered.

## What is on the sheet

- **Views.** The front view looks along most of the holes and bosses, else along the extrusion, else across the thinnest side. A view from above goes with it, and a side view only when something is dimensioned there. First angle is the default; third angle moves the views and changes the projection symbol.
- **Section A-A.** One cutting plane through as many hole axes as it can reach, or through the middle of a pocket. A part with nothing inside has no section.
- **Title block.** Part name, [process label](fabrication.md#the-label) (`X` marks what nobody has decided), material, process (`Not decided` until one is), finish, heat treatment, general tolerance class, surface texture, scale (an ISO 5455 step), units, sheet, revision and date. Finish and heat treatment name the [accepted fabrication choices](fabrication.md) unless typed on the drawing, and read `Not specified` when there is neither. Figures are in the document's display units.
- **Sheet.** A4 landscape, or A3 where A4 would have to shrink the part and A3 shows it larger.

## How it is dimensioned

Along each axis the solid has positions: flat faces, hole and arc centers, and the corners of slanted faces. Each is dimensioned once from the datum, which is the lowest position on that axis, or the centerline when the part is round. Datum faces are marked A, B and C. More than three positions along one direction of a view are written as running dimensions from one origin.

Sizes are callouts, given once each:

- holes, grouped when alike, with `THRU` or a depth, and the [counterbore or countersink](standard-parts.md#counterbores-and-countersinks) they start with;
- threaded holes and shafts by their designation (`M5×0.8 THRU`), with the thread length and the drilled diameter when the thread is shorter than the hole;
- the faces a bearing bears in with their fit and the bearing, as `Ø22 H7 × 7 DEEP, 608 SEAT` or `Ø8 js5, 608 SEAT`, and any thread on them ([bearing seats](bearing-seats.md)); a blind bore behind the shoulder is a hole, its depth measured from the face;
- equally spaced holes on a circle about a round part's centerline, as one callout with the circle's diameter in place of positions;
- seal grooves, each with its size and seal ([what is given](seals.md#the-check));
- bosses (diameter), arcs (radius), and the radius or distance of each fillet and chamfer feature.

A depth replaces the position of a blind hole's floor, and an arc tangent to a face is placed by that face and its radius.

## Checks

Because each axis is a tree of dimensions from its datum, the sheet is checked directly:

- **Under-dimensioned:** a position no chain of dimensions reaches, a size left off, or a curved surface with no rule (send the model with the drawing).
- **Over-dimensioned:** a dimension between two positions that others already relate.

A dimension can be left off, another added between any two positions of an axis (for example to chain from a functional face instead of the datum), and a tolerance or fit written after any of them. Missing material, process or tolerance is noted. A part with no process is given no general tolerance class or deburring note by default, since either would assume it is machined.

## What is stored

Only the user's choices are kept, as the part document's [drawing setup](document-schema.md#drawing-setup). Views and dimensions are generated from the solid each time, so they follow the model. A dimension is identified by the faces it runs between; if a face goes away, a dimension added to it is reported and can be removed.

## Exports

| Format | Notes |
| --- | --- |
| PDF | One page at true sheet size, using the built-in Helvetica fonts. Characters outside their encoding are reported and print as `?`. |
| DXF | Release 12. Geometry is at 1:1 in millimetres, so a CAD tool measures the part; the frame and lettering are scaled up to match. Line kinds are on separate layers. |
| SVG | Sized in millimetres. The screen shows the same markup. |

## Code

`src/kernel/drawing.ts` projects the solid with OpenCascade's hidden-line removal and describes its surfaces. `src/drawing/` holds the rest as pure functions: `dimensions.ts` (the rules above), `layout.ts` (the sheet, as plain marks on paper), and `svg.ts`, `pdf.ts` and `dxf.ts`, which write those marks.

A sample for an arm part is in `docs/samples/`: [PDF](samples/elbow-link-drawing.pdf), [DXF](samples/elbow-link-drawing.dxf), [SVG](samples/elbow-link-drawing.svg).
