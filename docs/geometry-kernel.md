# Geometry kernel

The 3D workspace builds bosses, revolves, lofts, cuts, holes, keyways, ring grooves, seal grooves, bearing seats, fillets, chamfers, mirrors and patterns as exact B-rep solids with OpenCascade, compiled to WebAssembly and run in a web worker. This page records the F6 spike: what was proved, how faces and edges are named, what it costs and where it stops.

**Result: the approach meets the spike's acceptance**, so the four ribbon commands are enabled.

## How it fits

| Piece | Role |
| --- | --- |
| `src/kernel/evaluate.ts` | Rebuilds a part's features in order, names faces and edges, and returns meshes. Frees every kernel shape before returning. |
| `src/kernel/worker.ts`, `client.ts` | The worker and the renderer's side of it. The worker is given one request at a time, in the order asked, and a worker that dies or hangs (30 s to evaluate, 120 s to load, each counted from when the worker starts on that request) is replaced on the next request. A request waiting behind other parts' builds is not timed while it waits, so a slow computer building many parts does not restart the kernel. |
| `src/kernel/assembly.ts` | One request for a whole assembly: builds each component's exact solid, moves it into place, compares every pair whose boxes meet (`common` volume above 0.5 mm³ is an overlap, touching is not), and writes the STEP file. 120 s limit. |
| `src/precision/useKernel.ts` | Which parts need building, a cache of every solid in use and a few recent ones, and the loading and error states. |

The document stays the source of truth. It stores features and references, never meshes or kernel shapes, so a saved part is rebuilt when it is opened.

A [print file](slicing.md#the-mesh) does not build its part a second time. The worker writes each rebuilt solid out as binary BREP and keeps it (32 MB at most, oldest dropped first), and a print mesh of the same features reads it back, which takes milliseconds and gives the triangles a fresh build would. A print mesh asked while its part is being rebuilt goes to the worker after that build, so it reads the solid the build left and its 30 s limit does not run through the build. A worker that was restarted has nothing kept and builds the part again.

The kernel is downloaded only when it is needed: when a part has a plane, a feature that changes the solid, a revolve, a loft, a second extrusion or a sketch on a face, or when one of those panels opens, or a sketch is started on a solid. A part that is one plain extrusion is drawn without it.

FreeCAD remains the backend's analysis-preparation worker. It does not take part in modeling.

Creating, editing and removing a feature are each one step on the workspace's undo stack. Kernel solids answer the Faces and Edges selection filters with their real B-rep faces and edges, under the same names the feature panels use.

Circles inside a sketch's outline are holes in its extrusion or cut, as in the display mesh, and each hole's wall is named after its circle.

A feature is checked by the kernel before it is added to the document. It must produce one valid solid, a cut, hole, keyway, ring groove, bearing seat or copy must remove material, the whole of a [seal groove](seals.md) must lie in the part, a fillet or chamfer must change the volume, and a thread must fit the hole or shaft it is on. A hole, or a bearing seat's bore, dimensioned from one edge is rebuilt off that edge, and from two where both distances are met (`metadata.holePosition` records one edge by itself, or a list of two), and the place it was built is written back to the part's recorded hole position, as part of the same undo step, so fastener and joint checks read it there; saving waits for that. It fails if an edge is gone, or if the two have become parallel. If a later edit breaks a feature, the rebuild stops there: the tree marks it, says why, and shows the solid as it was before that feature.

## Bosses, revolves, lofts and sketches on faces

The first extrude, revolve or loft of a part makes its solid. Each later one is built the same way, fused to the solid and simplified, so faces that now lie on one surface become one face, named by the earlier feature. It is refused when it does not touch the solid or adds no volume.

A revolve turns its profile about a line of its sketch, out of the sketch plane the way an extrusion would go. The profile must stay on one side of the line. A full turn has no `start` or `end` cap, and an edge lying on the axis sweeps no face.

A loft blends through one outline per sketch with OpenCascade's smooth (B-spline) loft. Circle holes are blended the same way, paired with the next profile's holes so that the total squared distance between centres is least, whatever order they were drawn in, and cut from the result, so every profile needs the same number. Profiles on one plane are refused, as are parallel profiles listed out of order: both give a solid the kernel calls valid but that has no volume or passes through itself. Profiles on planes at angles are not checked for that. When outlines have different numbers of edges, such as a square and a circle, the kernel splits walls to match.

A sketch on a face takes its plane from the solid as it stands at that point of the history: U runs to the right and V up as seen from outside, along the part's own axes, from the part origin dropped onto the face. Caps and straight walls of an extrusion can also be placed without the kernel (`src/precision/planes.ts`), which is what ports and hole callouts use; the rebuild reports where each face sketch ended up.

The revolve preview and its angle handle are a display mesh swept in the page (`src/precision/revolve.ts`), so dragging does not wait for the kernel; the solid is built and checked when the revolve is made.

## Naming faces and edges

A reference has to survive a parameter edit, so it never uses the kernel's own face order.

A **face** is `{featureId, face}`: the feature that made it, and a name within that feature.

| Name | Face |
| --- | --- |
| `start`, `end` | The two caps of an extrusion, of a revolve under a full turn, or of a loft (its first and last profile); the two side walls of a ring groove; `start` alone, the bottom of a keyway on a shaft |
| `side:<sketch entity>` | The wall swept from one sketch line, arc or circle. In a loft, the entity of the profile drawn earliest, so names stay when profiles are reordered or added |
| `wall` | A hole's cylinder, a side wall of a seal groove, or the bore behind a bearing seat's shoulder |
| `bore`, `journal` | Where a bearing bears in its seat. A seat is one profile turned about its axis |
| `shoulder`, `collar`, `step` | What stops the bearing; and, on a shaft wider than the shoulder may be, the collar it is on and the step behind that |
| `seat`, `seat-floor` | A hole's counterbore or countersink, and the flat bottom of a counterbore. Such a hole is one profile turned about its axis |
| `floor` | The bottom of a blind cut or hole, the blind bore behind a bearing seat's shoulder, a keyway in a bore, a ring groove or a seal groove |
| `side-a`, `side-b`, `end-a`, `end-b` | The long walls of a keyway, and its ends on a shaft |
| `blend:<edge>` | The fillet or chamfer surface that replaced that edge |
| `corner` | Where several blends meet |
| `boss` | Fallback for a face joining a boss creates that no history record explains |
| `cut` | Fallback for a face a cut creates that no history record explains |
| `<name>@<copy>.<feature>` | The face named `<name>` in copy number `<copy>` of that cut or hole, made by a pattern or mirror |

OpenCascade's operation history carries each name through later features. A face that is split into pieces gets `#1`, `#2`, ordered by position (X, then Y, then Z). A piece split again gets another number, as in `#1#2`.

Ports name faces the same way. Documents written before 2.6 called the extrusion caps `start-cap` and `end-cap`; both readers rename them to `start` and `end`.

An **edge** is `{faces: [a, b], index}`: the two faces it separates, and its place by position among the edges those two share. Seams, where a curved face meets itself, are not edges.

A **corner**, which a plane can go through, is `{faces, index}`: the faces that meet there, and its place by position among the corners they share.

`EdgeReference` and `FaceReference` are part of the [document schema](document-schema.md). Per-part studies (F8) bind loads and fixtures to `FaceReference`.

## Planes, patterns and threads

A plane feature is worked out in the order of the tree. An offset from a datum plane and a plane through sketch points need no kernel (`src/precision/planes.ts`); an offset from a face and a plane through corners are placed by the kernel, which hands their frames back. A frame is right handed with its normal toward the viewer, so a sketch is never drawn mirrored, and its U and V are measured from the part's origin dropped onto the plane.

A pattern or mirror repeats the tools that cut its sources, not the faces they left, by the transforms in `src/precision/patterns.ts`. A copy therefore follows its source through later edits.

A thread is cosmetic. The kernel checks that the size fits the hole or shaft and returns where to draw it; the solid is unchanged.

## Evidence

`src/kernel/evaluate.test.ts` runs the real kernel that ships, under Node.

| Acceptance | Checked by |
| --- | --- |
| Through-cut and hole on an extruded part | Exact volume, face and edge counts, a watertight mesh whose own volume agrees, on all three datum planes |
| Fillet and chamfer on an edge | Exact volume against the closed form, including a three-edge corner and a hole rim |
| Stable identifiers | The same names after changing depth, hole diameter and sketch dimensions (solved by the sketch solver), and across repeated rebuilds |
| Refusals | A tool that misses, a cut that would split the part, an oversize blend and a missing reference each say why |

`src/kernel/referenceFeatures.test.ts` checks planes, mirrors, patterns, polygons and threads the same way, and `src/precision/referenceFeatures.test.tsx` drives them through the workspace. `src/kernel/loft.test.ts` checks lofts, and the `car.loft` gate step makes and drills one in a real browser.

`src/precision/features.test.tsx` and `bosses.test.tsx` drive the cut, hole, fillet, chamfer, boss, revolve and sketch-on-face flows through the workspace, including undo, redo and face selection, and the `arm.kernel-features` and `arm.boss-revolve` steps of the [design acceptance gate](design-acceptance-gate.md) do it in a real browser against the production build, including a save, a reload and a depth edit.

## Size and load time

Measured on the production build, Apple M4 Pro, Chrome 160, empty cache.

| Asset | Raw | gzip | brotli |
| --- | --- | --- | --- |
| `occt-wasm.wasm` | 21.5 MB | 6.9 MB | 4.8 MB |
| Kernel worker script | 137 kB | 44 kB | 39 kB |

Neither is part of the app's first load. The workspace's own JavaScript and CSS grew by about 34 kB, 10 kB gzipped, for the panels, picking and worker client.

| Connection, brotli | First feature panel usable |
| --- | --- |
| localhost | about 0.1 s |
| 50 Mbit/s | about 0.85 s |
| 10 Mbit/s | about 3.9 s |

After that, applying a feature to a small part takes 35 to 160 ms.

**Serve the `.wasm` compressed.** `vite preview` sends it uncompressed (21.5 MB, about 17 s at 10 Mbit/s); a production host needs brotli or gzip and long-lived caching. The file name carries a content hash.

The kernel needs WebAssembly SIMD, tail calls and exception handling: per upstream, Chrome and Edge 114, Safari 17.2, Firefox 121, or later. Elsewhere the workspace says the kernel cannot run and keeps the document unchanged.

## Licenses

The project is MIT. The spike adds one runtime dependency, pinned to an exact version, and its one transitive dependency.

| Package | License | Notes |
| --- | --- | --- |
| `occt-wasm` 5.27.0 | `(MIT OR Apache-2.0) AND LGPL-2.1-only WITH OCCT-exception-1.0` | Wrapper MIT or Apache-2.0; OpenCascade Technology LGPL-2.1 with the OCCT exception; bundles RapidJSON (MIT) |
| `comlink` 4.4.2 | Apache-2.0 | Installed with `occt-wasm`; not imported, so not in the build |

LGPL-2.1 is compatible with shipping this MIT app because the library stays a separate, replaceable file: a user can rebuild OpenCascade and swap the `.wasm`. The obligations are met by:

- shipping the package's license texts and source notice in `public/licenses/occt-wasm/`, linked from the workspace's Help
- naming Open CASCADE Technology there, which the OCCT exception asks for
- recording the exact source in `SOURCE.txt`: the `occt-wasm` release tag, the OpenCascade commit and the build steps

When upgrading `occt-wasm`, copy its `LICENSE*`, `OCCT*` and `SOURCE.txt` files into that directory again. `src/kernel/licenses.test.ts` fails until they match.

### Review record

The record [dependency license verification](dependency-license-verification.md) asks for. Reviewed 2026-12-16 by the F6 implementation agent.

| | `occt-wasm` | `comlink` |
| --- | --- | --- |
| Repository | https://github.com/andymai/occt-wasm | https://github.com/GoogleChromeLabs/comlink |
| Artifact | npm 5.27.0, tag `v5.27.0`, `sha512-SCLZ4UGf6eddPxf7fodgm+v9d9lodTDm5c3chyzTre6bAXEH48qn6V2QeVnKUeYGyvPl97XYwoBFne5b0Mr/RQ==` | npm 4.4.2, `sha512-OxGdvBmJuNKSCMO4NTl1L47VRp6xn2wG4F/2hYzB6tiCb709otOxtEYCSvK80PtjODfXXZu8ds+Nw5kVCjqd2g==` |
| License files | `LICENSE-MIT`, `LICENSE-APACHE`, `LICENSE_LGPL_21.txt`, `OCCT_LGPL_EXCEPTION.txt`, `LICENSE_RAPIDJSON.txt` | `LICENSE` |
| Imported | JavaScript, type declarations and one `.wasm` | Nothing |
| Commercial use, redistribution, modification | Allowed, with the notices above; changes to OpenCascade stay under LGPL-2.1 | Allowed |
| Vendored content | OpenCascade Technology (fork commit `a9620f61e167ebaef90a15d61d25ebe00a6a8720`), RapidJSON | None |

It needs no paid service, runs entirely on the user's machine and needs no secrets.

### Why this package

`occt-wasm` offers a typed API with operation history, which the naming scheme depends on, and about half the download of `opencascade.js`. `replicad-opencascadejs` (LGPL-2.1-only) was the other candidate; it exposes raw bindings and needs considerably more code for the same work.

It is a young package from a single maintainer. Only `src/kernel/` imports it, so replacing it means rewriting `evaluate.ts`, not the workspace.

## Limits

- One solid per part. Bosses are joined to it, and there is no shell or multi-body.
- A sketch sits on a datum plane, a plane of the part's own or a flat face of the solid. A blind cut from a plane is measured along its normal, or against it, and one from a face into the part; a hole starts on any flat face.
- Patterns and mirrors copy cuts, holes and patterns, not bosses, revolves, lofts, fillets, chamfers, threads, keyways, ring grooves, seal grooves or bearing seats.
- A thread is not cut into the solid, so STEP, STL and 3MF files and the weight show the drilled or turned diameter.
- Faces of a revolved or lofted solid are placed by the kernel only, so ports bound to them keep their saved frames and the hole callouts a [screw change](standard-parts.md#a-screw-and-its-holes) lists read circles and round cuts of the first extrusion only; hole features are listed wherever they are. A later boss that only the kernel can place, or that can no longer be swept, is not known to cover any of those holes, so a hole it covers may still get a callout.
- Imported box and cylinder primitives have no exact solid and cannot be modified.
- Split-face numbers follow position. If an edit moves the pieces past each other, `#1` and `#2` swap.
- Deleting a sketch edge and drawing it again gives it a new identity. Features on the old face report it as missing rather than guess.
- Meshes are tessellated for display, and again more finely for [export](slicing.md#the-mesh). Volume and area come from the exact solid.
