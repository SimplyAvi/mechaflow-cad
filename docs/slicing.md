# From the model to a printer

**Export STL or 3MF** on an open part builds its mesh, checks it and saves it. Where [PrusaSlicer](slicer-evaluation.md) is installed, the same panel opens the part in it or slices it. G-code preview and printer control are not part of MechaFlow.

## The mesh

The solid is meshed again for export, to within a tenth of the layer height on curves (never coarser than 0.02 mm), or 0.01 mm for a part not set up for printing. The shell and liner of a [forearm cuff](measuring.md) are meshed to within 0.05 mm instead: they are curved all over, and a finer mesh of a full-length cuff can take longer than the kernel is given. Vertices closer than 0.0001 mm are joined.

A part set up for printing is stood with its build direction up, turned about it only if it does not fit the printer as modeled, and centred on the bed. Otherwise it is written as modeled. A part with a feature that cannot be built is not exported.

- **3MF** states `millimeter` as its unit. The mesh keeps the model's axes, and the build item's transform stands it on the bed.
- **STL** has no unit and no placement: the coordinates are millimetres, already standing.

## Mesh check

The mesh is **watertight** when no edge borders a hole, and **manifold** when also no edge joins more than two triangles and no two surfaces touch at a point. Triangles must face the same way across every edge and enclose a positive volume. The panel gives the volume and how far it is from the exact solid's. Surfaces that pass through each other are not looked for.

## Which way up

**Print setup and checks** compares the part standing along each of its axes, and any direction it is already set to: whether it fits, the area and space needing support, the area on the bed, and layers, time and cost. The order is fits first, then least support, widest footing and fewest layers. Strength is not ranked: a print is weaker across its layers, so check a loaded part in its [study](3d-printing.md#in-a-study).

The checks themselves, including wall thickness, are [process rules](process-rules.md).

## PrusaSlicer

The local Python service calls it, so opening and slicing need the backend (`pip install -e .`, then `npm start`) on the same computer. Without the service or without PrusaSlicer the panel says so; the files still save.

PrusaSlicer is found on `PATH` or where its installer puts it. The service asks it for its version (`--help`) and keeps the answer until the program changes. A launch that takes longer than 30 seconds or cannot start gives no version that time; the next status read or slice asks again. After three launches without an answer it is not asked again until the program is replaced or the service restarts, so one that hangs on `--help` stops slowing every status read and slice; slices still run, without a version.

| Variable | Meaning |
| --- | --- |
| `MECHAFLOW_PRUSASLICER` | The program to use instead. If it is missing, no other is tried |
| `MECHAFLOW_SLICER_CONFIG` | A configuration exported from PrusaSlicer (**File > Export > Export Config**) |

**Open in PrusaSlicer** hands it the STL. Choose the printer and filament there. On Linux this needs a display.

**Slice** is for FDM parts. It passes the layer height, infill, supports and, from the printer profile, the build volume, nozzle, overhang limit and filament density, and reports PrusaSlicer's print time, filament and layers. What happens to the G-code depends on the configuration:

- **Without `MECHAFLOW_SLICER_CONFIG`** the figures are an estimate at PrusaSlicer's default speeds. No G-code is offered, because it would have no start code or temperatures for your printer.
- **With it** the printer and filament come from your file, only the layer height, infill and supports come from the part, and the G-code can be downloaded. Check that the file is for that printer and material.

One part is sliced at a time, for up to five minutes. The service keeps the last ten runs under `MECHAFLOW_ARTIFACT_DIR`.

### What the service accepts

These routes start a program on the computer, so they answer only requests from that computer, addressed to it by a loopback name or the configured host, from the app's own [origin](backend.md), with a JSON body. The body holds a name, a binary STL and numbers; no setting is passed through as text.
