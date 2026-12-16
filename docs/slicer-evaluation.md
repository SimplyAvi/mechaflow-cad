# Slicer evaluation

Which open-source slicer MechaFlow hands a printed part to. Evaluated 2026-12-16 on macOS (Apple silicon) for the [slicing adapter](slicing.md).

**Decision: PrusaSlicer.** It is called as a separate program that the user installs. MechaFlow links to none of its code and distributes none of it.

## Candidates

| | PrusaSlicer | OrcaSlicer | CuraEngine |
| --- | --- | --- | --- |
| License | AGPL-3.0 | AGPL-3.0; its README also offers an optional non-free Bambu networking plugin | AGPL-3.0 (the Cura app around it is LGPL-3.0) |
| Evaluated | 2.9.8, run | 2.5.4, run | 5.14.1, source read, not run |
| Command line | The same program as the window: `--export-gcode`, `--load`, `--output`, `--datadir` | The same program as the window: `--slice`, `--load-settings`, `--load-filaments`, `--outputdir` | An engine only, with no window to open a part in |
| Reads | STL, 3MF and others | STL, 3MF and others | STL and OBJ, not 3MF |
| Settings | One flat ini, which can be partial; the window exports the user's own | JSON machine, process and filament presets | Definition files whose computed values the Cura app works out |

## Profile mapping

MechaFlow's print setup holds the build direction, layer height, infill, and a printer's build volume, nozzle and overhang limit.

**PrusaSlicer** takes each as one key in a partial ini: `layer_height`, `first_layer_height`, `fill_density`, `bed_shape`, `max_print_height`, `nozzle_diameter`, `filament_density`, `support_material` and `support_material_threshold`, which is measured from horizontal where MechaFlow measures from vertical. The build direction is already in the mesh. A user who exports their configuration from PrusaSlicer keeps their start G-code and temperatures, and MechaFlow overrides only the design's choices.

**OrcaSlicer** can slice from the command line, but not from settings alone. With none it stopped on a G-code setting check (exit 205). With `--use-relative-e-distances=0 --layer-height=0.2 --sparse-infill-density=30%` it sliced, onto a 200 mm bed with a 100 mm height limit, whatever the part's printer. Real use needs a machine, a process and a filament preset that agree. The presets bundled with 2.5.4 on macOS are packed for each vendor rather than loose JSON files, and its [command line page](https://www.orcaslicer.com/wiki/cli/cli_mode) does not say how one preset's inheritance is resolved.

**CuraEngine** reads each setting's `default_value` from the definition files and does not evaluate the `value` expressions that the Cura app computes from other settings ([CommandLine.cpp](https://github.com/Ultimaker/CuraEngine/blob/main/src/communication/CommandLine.cpp)). `fdmprinter.def.json` has 357 of those. MechaFlow would have to work them out itself to get what Cura would print. It loads STL and OBJ only ([MeshGroup.cpp](https://github.com/Ultimaker/CuraEngine/blob/main/src/MeshGroup.cpp)).

## Behaviour the adapter has to allow for

Observed with PrusaSlicer 2.9.8:

- A part larger than the print volume prints `All objects are outside of the print volume.` and exits with code 0 without writing a file. The adapter takes the written file, not the exit code, as proof.
- With no configuration it assumes a 200 x 200 x 200 mm bed, a cold bed, 0.3 mm layers and start G-code that only homes and lifts. Such G-code is not fit to print, so MechaFlow offers none without the user's own configuration.
- Support has layer heights of its own, so its G-code has more layer changes than the part has layers.
- A configuration can name `post_process` scripts that it runs. The adapter writes only its own numeric settings and never takes configuration from a request.

## What was checked

| Artifact | Release commit | SHA-256 of the macOS download |
| --- | --- | --- |
| [PrusaSlicer](https://github.com/prusa3d/PrusaSlicer) `version_2.9.8` | `9d6d12461f0ac466fa3f923a266a6ba818ef464a` | `5197755e24f3f11d354b8920b95dbaed20049ad4cea70656d2a7f7e98171a2c3` |
| [OrcaSlicer](https://github.com/OrcaSlicer/OrcaSlicer) `v2.5.4` | `74449c731fb5ebcbb13dd950aa2016feef83a76c` | `f66f3cc9879bdbc829a813a7e7890c62b163a28606b17742aa93426630cc7c64` |
| [CuraEngine](https://github.com/Ultimaker/CuraEngine) `5.14.1` | `189a22b361aebdd9b9ff0925546e910814eb3ce4` | built into Cura; not run |

Each repository has one license file at its root. Vendored code and submodules were not reviewed: nothing from any of them enters this repository or a MechaFlow build. Bundling a slicer would need the full [license review](dependency-license-verification.md) and the AGPL's terms met.

The 3MF and STL that MechaFlow writes were read by PrusaSlicer 2.9.8 as manifold meshes in millimetres at the expected size, and its placement of the 3MF matched the STL vertex for vertex. OrcaSlicer and Cura were not tested with MechaFlow's files.
