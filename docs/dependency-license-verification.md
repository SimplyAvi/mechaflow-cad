# Dependency License Verification

Every GitHub project, CAD library, hardware reference design, data file, and tool adapter must pass license review before MechaFlow CAD adopts it as a dependency or mirrors its assets.

This checklist is required even when a repository claims to be open source.

## Required review record

For each candidate, record:

- Repository URL.
- Exact commit SHA, release tag, or downloaded artifact hash.
- All license files found at the root and in subdirectories.
- License metadata reported by GitHub or package manifests.
- File types planned for import, such as CAD, STEP, STL, KiCad, WireViz, URDF, images, docs, or code.
- Whether commercial use, redistribution, and modification appear allowed.
- Any reciprocal, attribution, notice, patent, trademark, export, noncommercial, or no-derivatives restrictions.
- Third-party vendored content and submodules.
- Reviewer name and date.

## GitHub review workflow

1. Inspect the root `LICENSE`, `COPYING`, `NOTICE`, `README`, package manifests, and repository license metadata.
2. Search subdirectories for additional license files:

   ```bash
   find . -iname 'license*' -o -iname 'copying*' -o -iname 'notice*'
   ```

3. Check CAD, PCB, image, datasheet, and generated folders for separate notices. Hardware assets sometimes use a different license from code.
4. Inspect submodules and vendored third-party files. Review them independently.
5. Check issue tracker or release notes for licensing disputes if the project is unfamiliar.
6. Confirm that required tools can run locally or in cheap worker containers without paid runtime dependencies.
7. Document the result in the catalog entry or integration decision record.

## Compatibility guidance

- MIT, BSD, Apache-2.0, MPL-2.0, LGPL, GPL, AGPL, and CERN OHL variants can be open source, but obligations differ.
- Strong reciprocal licenses may be acceptable for open hardware references, but the catalog must call out obligations clearly.
- Noncommercial, no-derivatives, source-available-only, personal-use-only, and trial licenses are not acceptable as required runtime dependencies.
- Manufacturer datasheets and engineering standards often permit reading but not redistribution. Link to them and store derived advisory metadata only when permitted.
- If the license does not clearly cover CAD or electronics files, mark the entry `uncertain` and do not mirror assets.

## Adoption gate

A dependency or design may become a required runtime dependency only when:

1. The exact license is known.
2. Required notices can be preserved.
3. Commercial use is allowed or the project explicitly accepts the restriction.
4. Required runtime use is free and open source.
5. Hosting and worker costs fit the cheap-hosting plan.
6. Security review confirms it does not require secrets in code or committed config.

If any answer is unclear, keep the candidate optional or mark it `uncertain` in the catalog. Handoff data, demos, and adapter stubs must carry that uncertainty forward instead of translating it into `ready-for-import` language.

## Review records

### `@techstark/opencv-js` (photo measuring)

- Repository: <https://github.com/TechStark/opencv-js>, a WebAssembly build of <https://github.com/opencv/opencv>.
- Artifact: npm `4.12.0-release.1`, `sha512-LtTaph9v/HqLPXEg3m1xs2h7QJh10pUpuDT0nj8g77lelWnTwwQrehtd+fXElLOdrkqc4Fea6Z/sJBvEJLYPfw==`; OpenCV 4.12.0.
- Licences: the package and OpenCV are Apache-2.0. The build information inside the WebAssembly lists FlatBuffers (Apache-2.0), Protocol Buffers (BSD-3-Clause) and zlib (zlib); OpenCV's sources also carry FLANN (BSD), SoftFloat (BSD-3-Clause) and FDLIBM notices. Built with non-free algorithms off.
- Imported: one JavaScript file, loaded only when measuring [from photos](measuring.md#measuring-from-photos); the first ten patterns of `DICT_4X4_50` are also printed on the marker sheet.
- Commercial use, redistribution and modification: allowed, keeping the notices, which ship in `public/licenses/opencv.txt` and are linked from Help. No reciprocal or noncommercial terms.
- Runs locally, needs no account, key or paid service.
- Reviewed 2026-12-19 by a MechaFlow CAD coding agent.

### MakeHuman base mesh (lifelike simulated whole body)

- MakeHuman: <https://github.com/makehumancommunity/makehuman>, commit `a8bc2d54ff0ac92e78ff71431b1023eda42bf482`, assets under CC0 1.0 (`LICENSE.ASSETS.md`; its code is AGPL-3.0 and none of it is used). Read: `makehuman/data/3dobjs/base.obj` (body group), `makehuman/data/rigs/default.mhskel`, `default_weights.mhw`.
- Imported: only derived data, built by `scripts/body-assets/build.mjs` into `public/body/skin.bin` and `src/body/lifelike/body.json`. The notice ships in `public/licenses/lifelike-body.txt` and is linked from Help.
- Commercial use, redistribution and modification: allowed, with no conditions.
- Runs locally, needs no account, key or paid service.
- Reviewed 2026-12-25 by a MechaFlow CAD coding agent.

### MyoHand bones and MakeHuman skin (lifelike simulated hand)

- MyoHand: <https://github.com/MyoHub/myo_sim>, commit `5cd36ee4d823bced6cbd7c02424458ed0fefb2b2`, Apache-2.0 (repository `LICENSE`, covering its meshes). Read: `myo_sim/models/arm/assets/myoarm_r_chain.xml` and the STL meshes it names (29 bones, 23 joints, 39 muscle-tendon units not used).
- MakeHuman: <https://github.com/makehumancommunity/makehuman>, commit `a8bc2d54ff0ac92e78ff71431b1023eda42bf482`, assets under CC0 1.0 (`LICENSE.ASSETS.md`; its code is AGPL-3.0 and none of it is used). Read: `makehuman/data/3dobjs/base.obj` (body group), `makehuman/data/rigs/default.mhskel`, `default_weights.mhw`.
- Imported: only derived data, built by `scripts/hand-assets/build.mjs` into `public/hand/skin.bin`, `public/hand/bones.bin` and `src/measure/hand/myoHand.json`. Notices ship in `public/licenses/lifelike-hand.txt` and are linked from Help.
- Commercial use, redistribution and modification: allowed; Apache-2.0 asks that the licence and a statement of changes travel with the data, which the notice file does.
- Two ranges are widened from MyoHand's, both from the American Academy of Orthopaedic Surgeons joint motion chart (Green and Heckman, *The Clinical Measurement of Joint Motion*, 1994): the finger middle joint, 90° to 100°, so a stuck-closed middle joint at 95° is in range, and the wrist's extension, 45° to 70°, with the relaxed-wrist pull held at its 45° figure past MyoHand's own stop.
- Runs locally, needs no account, key or paid service.
- Reviewed 2026-12-21 by a MechaFlow CAD coding agent.
- Relaxed-wrist pull table (`src/measure/hand/myoPull.json`): read once by `scripts/hand-assets/passive-pull.py` from the same MyoHand commit with MuJoCo 4.2.0 (Apache-2.0, Google DeepMind, PyPI `mujoco`), muscles at zero activation, gravity off. Only the derived numbers ship; neither MuJoCo nor the script runs in the app. Runs locally, needs no account, key or paid service. Reviewed 2026-12-22 by a MechaFlow CAD coding agent.
- Skin section table (`src/measure/hand/skinSections.json`): cut by `scripts/hand-assets/sections.mjs` from the MakeHuman base mesh skin (`public/hand/skin.bin`, CC0 1.0), as each finger bone's and the palm's cross-sections. Only the derived numbers ship; the script runs offline, needs no account, key or paid service. Reviewed 2026-12-22 by a MechaFlow CAD coding agent.

### MakeHuman base mesh and default skeleton (lifelike simulated whole body)

- MakeHuman: <https://github.com/makehumancommunity/makehuman>, commit `a8bc2d54ff0ac92e78ff71431b1023eda42bf482`, the same source and commit as the lifelike hand's skin; assets under CC0 1.0 (`LICENSE.ASSETS.md`; its code is AGPL-3.0 and none of it is used). Read: `makehuman/data/3dobjs/base.obj` (body group: 13,380 vertices), `makehuman/data/rigs/default.mhskel` (163 bones) and `default_weights.mhw`.
- Imported: only derived data, built by `scripts/body-assets/build.mjs` into `public/body/skin.bin` (418 KB) and `src/body/lifelikeBody.json`, which records the source, its commit and the files read. The notice ships in `public/licenses/lifelike-body.txt` and is linked from Help.
- Commercial use, redistribution and modification: allowed, with no conditions; the notice says what was changed.
- Runs locally, needs no account, key or paid service; the script reads a checkout made beforehand and nothing is fetched when the app runs.
- Reviewed 2026-12-25 by a MechaFlow CAD coding agent.
