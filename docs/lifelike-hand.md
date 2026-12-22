# Lifelike simulated hand

The forearm and hand drawn in the 3D view, the cup grab and the hand assist standard are a simulated person, not a free body diagram: MyoHand's bones under a MakeHuman skin, both fitted to the measured hand and forearm. It moves the way the cable formulas move it, with the relaxed wrist's own pull on the fingers added from a table read from MyoHand ([the hand assist](hand-assist.md#the-wrists-own-pull-on-the-fingers)); there is no musculoskeletal engine in the app.

- **Skeleton.** 29 bones from MyoHand, scaled per bone to the measured finger segment lengths and breadths and the hand's palm, and per section along the forearm to the measured oval. The left hand mirrors the right.
- **Skin.** The base mesh's hand and forearm, bound to those bones with four weights per vertex, so knuckles, creases and nails move with the joints. Posing is linear-blend skinning on the CPU each time the hand is set (`src/measure/hand/lifelike.ts`).
- **Show bones.** A checkbox in the Measure panel and a button on the cup grab bar make the skin see-through over the bones.
- **Pose.** The app still bends each finger about the hand's y axis by `CLOSED_DEG` (`handShape.ts`); MyoHand's own axes tilt up to 28° from it and are not used. The stuck-closed shares sit inside MyoHand's ranges, the finger middle joint's widened to 100° (`myoJoints.ts`, sources in `docs/dependency-license-verification.md`).
- **Assets.** `public/hand/skin.bin`, `public/hand/bones.bin` and `src/measure/hand/myoHand.json` are generated; rebuild them with `node scripts/hand-assets/build.mjs --myo <myo_sim clone> --makehuman <makehuman clone>` at the commits recorded in the manifest.
