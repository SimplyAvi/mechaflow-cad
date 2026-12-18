# Narrated walkthrough video

A script that is also a test: it builds a robot arm in the real app, one approved step at a time, and records it in four episodes (Design, Prove, Wire, Make). Each step is `{ id, narration, actions, expected result }`. The words are in [`e2e/video/script.json`](../e2e/video/script.json); the actions and checks are in `e2e/video/design.ts`, `prove.ts`, `wire.ts` and `make.ts`. The order of the episodes is the order of the keys in `script.json`, and the episodes are numbered from it. A step whose expectation fails stops the take and leaves a screenshot in `<out>/failures/`.

The Design episode goes from the start screen and a first sentence to a modeled base plate: a project with a purpose (the box that says every part will be 3D printed stays unticked), the charter accepted, the part breakdown proposed and accepted, then a look over the Plan tab. The plan glance (`S05b`) says what the tab counts, which is the count the Prove episode counts against, with how many parts are standard parts to buy and how many are made, and scrolls down the wrist, the gripper and the electronics as the words reach them. Last, the base plate is sketched, extruded and given a hole.

The Prove episode is assembly-first: place, anchor, drag and mate the parts, then put the gripper in the arm's hand, and check that it holds. A second motor goes on the upper arm for the elbow. The tool flange, body, pinion and two jaws are modeled as plain printed bars and the SG92R servo comes from the library; they are mated (flange to forearm, body to flange, servo to body fastened, the pinion revolute, a slider for each jaw following the pinion), the pinion is turned and previewed to open and close both jaws, and the grasp point is set between them. The grip check then fails the small servo against the 1 kg payload with plain pads (36 N needed on each jaw, 5.36 N given), still fails it with rubber pads, names the MG996R, and passes once that servo is fastened to the body. Then the arm is moved and exploded, the fit check compares all eleven parts and the assembly is exported, the plate is analyzed, and the motor check is read on both joints: the shoulder needs 6.09 N·m with the payload held at the 500 mm stated reach, which is longer than the 292 mm to the grasp point and says so, and fails direct, passes through 30:1, and the elbow, which reads only its own distance to the grasp point, passes through 10:1. The bill of materials, the screws and the bolted joint follow, the one fit failure the bigger screw causes is fixed, and last the part is printed and drawn. The first screws are M5 and a review changes them to M6, which is why the fit check fails once on camera. The figures narrated in Prove are asserted by the step checks, so a change to the gripper, the weights or the checks stops the take until the words and the checks agree again.

The Wire episode puts the electronics in the arm, wires them, and judges them. It starts from the plan's electrical group, models the electronics plate (260 by 150 by 6 mm, four holes), chooses the ten library parts for their nodes, fastens them to the plate and adds its screws, which counts 20 of the plan's planned parts. **Wire the arm** then joins the supply, fuse, stop, relay, drivers, motors, servo, end stops and controller in one step (26 wires, 67 pins wired, 17 left alone with their reasons, none open), and the wires are read with their gauge and the source of each current. The cables are then checked against the exact solids of the parts: the straight runs between boards are flagged where they go down through the plate, the servo's cable is flagged where it runs through the upper arm link, and no hole is offered for it because it runs along the link, so it needs a waypoint (the film says that routing is still to do). The elbow motor's cable already goes through the hole cut in that link for the screw. The wire heat of the 24 V trunk is estimated at 6.5 A and again at 10 A, where it asks for an opening or a sleeve. Then the checks of the electronics: the voltage and pin rules (a servo on the 24 V net fails, undo passes), the power budget of both rails and the fuse against its thinnest wire (a 22 AWG wire fails, 20 AWG passes), the two drivers (each fails bare and passes once a heat sink is said), and the stop in the power path (present, then taken out, then undone), advisory and never saying safe. Autosave is shown by reloading with unsaved changes. The figures narrated in Wire are asserted by the step checks.

The Make episode justifies the arm and finds who makes it. A decision reads "Chosen by you, not analyzed" until a linked check passes, and the electronics are decided the same way: the gripper's servo rests on the grip check and the jaw travel check (the MG996R gives twenty newtons on each jaw against the eighteen the payload needs), the 24 V supply on its power budget and the fuse check, and the elbow's driver on its driver check, each read as Backed by analysis only while the checks it links pass. The Learning switch is shown on a second decision, and the parts' own pages list what the assembly says about them: the upper arm link's, and, read beside the assembly because a bought part has no document to open, the servo's and the driver's. Materials lists the bought parts with the wire and connectors from the wiring, and the stated budget of 300 euros is Not checked until the film enters a rate (a dollar ten to the euro, the film's own number and not today's), after which the priced parts are set against $330 and the row reads "within budget so far" yet stays Not checked while planned standard parts are not placed and priced. Last come the shops on the offline map with their contacts, a made-up electronics supplier and electrical supplier added so Where to buy names them for the boards, drivers, supply, wire and connectors, the optional store lookup (which now asks for electronics suppliers too, its answer made up), the fabrication lookup, the quote packet and the project bundle, and the car coda. The figures narrated in Make are asserted by the step checks, so a change to the electronics, the checks or the prices stops the take until the words and the checks agree again.

No video, audio or model weights are committed. Everything below is regenerated.

## Run it as a test

```
npm run video:check
```

This runs every step without recording or waiting for narration. It needs what the [acceptance gate](validation.md#design-acceptance-gate) needs, plus Gmsh and CalculiX on `PATH` ([part solver](part-solver.md)) and PrusaSlicer ([slicing](slicing.md)). It uses ports 4790 and 4791, so it can run beside the gate.

## Make the video

Also needed: `ffmpeg`, and for the voice an Apple Silicon Mac with a native arm64 Python 3.12 virtual environment (Python 3.14 cannot build spaCy, and an Intel conda Python cannot install MLX) holding `mlx-audio "misaki[en]" soundfile pip "torch==2.8.0"`. The pins are needed: misaki downloads its spaCy model with pip, and torch 2.16 has no `torch.jit.script`, which curated-transformers needs. The voice is [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0), downloaded on first use.

```
export VIDEO_OUT=video-out                                  # where the media goes
python scripts/video/narrate.py --out "$VIDEO_OUT"          # 1. speak every line
npm run video                                               # 2. record; a step lasts as long as its line, and its result stays up
node scripts/video/prusaslicer.mjs --out "$VIDEO_OUT"       # 3. the slicer clip (macOS, see below)
node scripts/video/assemble.mjs --out "$VIDEO_OUT"          # 4. 1-design.mp4, 2-prove.mp4, 3-wire.mp4, 4-make.mp4 and .srt
```

`VIDEO_EPISODES=wire,make` records only those episodes (a name that is not an episode stops the run). A later episode starts from the project as the one before it left it, saved in `<out>/storage/`, so the Wire episode needs `<out>/storage/prove.json` from an earlier run.

The recording is headless, 1440x900, with a drawn pointer and click rings; nothing appears on screen.

Step 3 is the exception. It opens the recorded slice in PrusaSlicer's G-code viewer, steps through its layers and views with key presses sent to that process alone, captures that window alone with `screencapture`, and closes it. The terminal needs screen-recording and Accessibility permission, and the screen must be awake and unlocked: on a locked screen the viewer has no window to capture and the step stops. The viewer runs on a settings folder of its own under `<out>/prusaslicer/`, so your presets and account are untouched and there is nothing to sign in to. Without the permissions, skip the step: the episodes assemble without the clip.

## Changing it

- **Words:** edit `script.json`, then run steps 1, 2 and 4. Only changed lines are spoken again. Read the narration against the screen: figures and claims must match what is shown, and estimates must be called estimates.
- **Your own voice:** put `<out>/own-voice/<step id>.wav` next to the output and run step 1. It is used in place of the synthetic line, and the step is held for as long as it lasts.
- **The plan's size:** the number of planned parts the episodes say, and how many of them are standard and how many are made (the Design episode names them, the Prove episode counts against the total), are read from the arm template by `e2e/video/plan.ts`; a test (`src/library/electronicsPlan.test.ts`) fails if the narration says another number or leaves out a part the plan glance shows, so change the words when the template changes.
- **A step:** give it an entry in `script.json` and an `actions` and `check` pair under the same id. Reuse the helpers in `e2e/journeys/shared.ts`.

Sharp edges:

- The shop list is made-up test data (`tests/fixtures/shops/synthetic-shops.json`); the narration says so.
- The optional store lookup is answered inside the page by a stub (see `S28b` in `make.ts`), so no request reaches the real service while filming; the stores it adds are made up, marked unverified, and removed again at the end of the step.
- Solver results live only in the open page, so the Make episode's report lists the study as not solved.
