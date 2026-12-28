# Narrated videos

A script that is also a test: it builds a robot arm in the real app, one approved step at a time, and records it in four episodes (Design, Prove, Wire, Make), and a few short videos of one feature each (see [Short videos](#short-videos)). Each step is `{ id, narration, actions, expected result }`. The walkthrough's words are in [`e2e/video/script.json`](../e2e/video/script.json); its actions and checks are in `e2e/video/design.ts`, `prove.ts`, `wire.ts` and `make.ts`. A step whose expectation fails stops the take: the log names the step, its expected result and its error, and a screenshot is left in `<out>/failures/`. A page the step left frozen or crashed cannot be pictured; the log then says why after the step's own error, which is still the one the test fails with (`e2e/failed-step-report.gate.ts`).

## Order, numbers and names

Every video belongs to a series, and the series says the order to watch in. [`e2e/video/series.json`](../e2e/video/series.json) lists each series' videos in order, each with a `slug`, a `title` and a one-sentence `summary`. Nothing else decides the order, and nothing is numbered by hand:

- A video's number is its place in its series, from `01`, and it always has two digits.
- Each series' finished videos go in a folder of their own, named after the series: `$VIDEO_OUT/walkthrough/`, `$VIDEO_OUT/arm/`, `$VIDEO_OUT/hand/` and `$VIDEO_OUT/hips/`. So the files of one folder sort in the order to watch them, and 01 of one series never sits beside 01 of another. The working files (narration, raw takes, timelines) stay in `$VIDEO_OUT` itself.
- Its files are `NN-slug.mp4`, `NN-slug.srt` and `NN-slug.png` (the thumbnail), for example `arm/04-hollow-links.mp4`.
- The number is on the thumbnail (large, beside the title, with "video 4 of 5"), it is the cover art of the MP4, it is read aloud over the opening title card ("Video 4 of 5. Hollow links and the lightest wall."), and it is in the file's title and track tags.
- `ORDER.md` is written next to the videos in each series' folder by `scripts/video/order.mjs` (the assembly runs it), and lists that series: number, title, a link, the one-sentence summary and the running time, in order, with the videos not in that folder marked so. Do not edit it; change `series.json`.
- To add a video, add it to the end of its series in `series.json`. To put one between two others, insert it there: the later ones renumber, and `order.mjs --check` (part of `npm run video:check`) names every file that no longer matches its number.

The four series are `walkthrough` (the four episodes, filmed here), `arm` (the five short videos of the light arm: real parts, the motor-wound cable, the weight budget, hollow links, and the arm assist standard), `hand` (the hand assist in simulation) and `hips` (the passive hip assist in simulation). Only `hollow-links` and `arm-standard` of the arm series have their words and actions in this repository so far; the other three are listed so that the numbering and `ORDER.md` are complete, and are rebuilt by the same tools once their words and actions are added to `shorts.json` and `e2e/video/shorts/`.

The arm series' fifth video, `arm-standard` (`e2e/video/shorts/arm-standard.ts`), takes sample arm 12 through the eight steps of the [arm assist standard](arm-assist-standard.md): the body, the cuffs and the hand end, the motors and cables drawn into the layout, the lift readout, the motor check and cable sides, the mass budget, and the pass or fail summary with its design code and the exported parts. MechaFlow can't yet draw a person wearing the finished arm, a battery in the arm, or the whole arm lifting a load, so its opening says so, in a note over the simulated forearm and hand and in the words, for the body, harness, cables along the body and battery, and its closing says so for the whole arm lifting a load. The video never stands a picture in for them. The hand end is shown as the hand assist's cup grab on the simulated forearm and hand, made on the same design out of the film. It reads the `Arm assist standard` and `Hand assist standard` panels and the `Hand assist simulation` bar, so a change to them stops its take.

The hand series' first video, `hand-assist` (`e2e/video/shorts/hand-assist.ts`), opens on the simulated person wearing the assist, from a design made out of the film and zoomed on the worn hand, then turns the view to the palm side, where the palm and the underside of the wrist are clear. It then makes the design again on camera, from a new design for a person's forearm, wrist and fingers to the checks (the photo reading is cut). Every check passes at the standard's starting stiffness, a relaxed stroke hand's, and the springs check names the study it comes from. Then it moves the cup grab by the bar's time slider at the pace of the words: reach with the springs holding the hand open, grip, lift and let go, then the grip again with the bones showing. The second, `hand-readout` (`e2e/video/shorts/hand-readout.ts`), makes the same design out of the film, reads the checks that take the place of a motor's (the springs, the wearer's grip and the skin) at the starting stiffness, with the study that figure comes from, types a much stiffer finger to show the readout failing with nothing powered offered, puts the published figure back, and exports the parts as one ZIP, saved under `$VIDEO_OUT/exports/`. Both read the `Hand assist standard` and `Hand assist simulation` panels, so a change to them stops their takes.

The hips series' first video, `hips-assist` (`e2e/video/shorts/hips-assist.ts`), opens on the middling simulated wearer seated in the passive suit on the [lifelike body](lifelike-body.md), from a design made out of the film: the chest harness, back panel and hip belt, then each elastic cord's route with **See through** on, and that nothing drives it. It then starts the design again on camera from the body outline, and plays each scenario on the overseer's tablet by its time slider at the pace of the words: standing up the natural way (the cords pulling most as the hips leave the seat, never past 160 N, then loose), what that asks of the wearer's own strength, the fitting out of the way of the seat, the hands and a chair's arms, the cords loose for walking (checked from the deepest step, not animated), a knee caught in Steady with the overseer called, the tabs and hooking the cords on sitting back, a cord coming off with its alert open until the repair is signed off, a fall, a smaller wearer's own design and putting it on seated, and training, the passing checks and the clinician's tick. It reads the `Hip assist standard` panel and the `Overseer’s tablet`, so a change to them stops its take.

The Design episode goes from the start screen and a first sentence to a modeled base plate: a project with a purpose (the box that says every part will be 3D printed stays unticked), the charter accepted, the part breakdown proposed and accepted, then a look over the Plan tab. The plan glance (`S05b`) says what the tab counts, which is the count the Prove episode counts against, with how many parts are standard parts to buy and how many are made, and scrolls down the wrist, the gripper and the electronics as the words reach them. The industrial arm [starter layout](layout.md#starters) is then shown as an option: dragged into the view, given a motor on the joint it is dropped on and a tension cable, its wrist deleted, and all of it taken back with Undo. Last, the base plate is drawn by dragging from the origin, dimensioned on its sides with the Dimension tool, pulled to a height with the depth handle and given a hole by clicking its top face, each set to the exact figure.

The Prove episode is assembly-first: place, anchor and drag the parts, then join them by dragging one onto another, pivot hole onto pivot hole for the shoulder and elbow, then put the gripper in the arm's hand, and check that it holds. A second motor is dragged onto the upper arm for the elbow, clear of the shoulder pivot. The tool flange, body, pinion and two jaws are modeled as plain printed bars and the SG92R servo comes from the library; they are mated with the Mate form, for exact values (flange to forearm, body to flange, servo to body fastened, the pinion revolute, a slider for each jaw following the pinion), the pinion is turned and previewed to open and close both jaws, and the grasp point is set between them. The grip check then fails the small servo against the 1 kg payload with plain pads (36 N needed on each jaw, 5.36 N given), still fails it with rubber pads, names the MG996R, and passes once that servo is fastened to the body. Then the arm is moved and exploded, the fit check compares all eleven parts and the assembly is exported, the plate is analyzed, and the motor check is read on both joints: the shoulder needs 6.3 N·m with the payload held at the 500 mm stated reach, which is longer than the 285 mm to the grasp point and says so, but is judged on lifting 25 lb with the person's arm, 67.5 N·m: it fails direct and passes through 300:1, and the elbow, which reads only its own distance to the grasp point, passes through 100:1. The bill of materials, the screws and the bolted joint follow. The first screws are M5 and one review changes them to M6, holes and all, so the fit check passes; turning the shoulder the other way then makes it fail on a real clash, and Undo takes the turn back. Last the part is printed and drawn. The figures narrated in Prove are asserted by the step checks, so a change to the gripper, the weights or the checks stops the take until the words and the checks agree again.

The Wire episode puts the electronics in the arm, wires them, and judges them. It starts from the plan's electrical group, models the electronics plate (260 by 150 by 6 mm, four holes), chooses the ten library parts for their nodes, drags each onto the plate and fixes it, drags the loaded plate against the base plate and adds its screws, which counts 20 of the plan's planned parts. **Wire the arm** then joins the supply, fuse, stop, relay, drivers, motors, servo, end stops and controller in one step (26 wires, 67 pins wired, 17 left alone with their reasons, none open), and the wires are read with their gauge and the source of each current. The cables are then checked against the exact solids of the parts: the straight runs between boards are flagged where they go down through the plate, the servo's cable is flagged where it runs through the upper arm link, and no hole is offered for it because it runs along the link, so it needs a waypoint (the film says that routing is still to do). The elbow motor's cable crosses that link square on, so a hole is offered for review. The wire heat of the 24 V trunk is estimated at 6.5 A and again at 10 A, where it asks for an opening or a sleeve. Then the checks of the electronics: the voltage and pin rules (a servo on the 24 V net fails, undo passes), the power budget of both rails and the fuse against its thinnest wire (a 22 AWG wire fails, 20 AWG passes), the two drivers (each fails bare and passes once a heat sink is said), and the stop in the power path (present, then taken out, then undone), advisory and never saying safe. Autosave is shown by reloading with unsaved changes. The figures narrated in Wire are asserted by the step checks.

The Make episode justifies the arm and finds who makes it. A decision reads "Chosen by you, not analyzed" until a linked check passes, and the electronics are decided the same way: the gripper's servo rests on the grip check and the jaw travel check (the MG996R gives twenty newtons on each jaw against the eighteen the payload needs), the 24 V supply on its power budget and the fuse check, and the elbow's driver on its driver check, each read as Backed by analysis only while the checks it links pass. The Learning switch is shown on a second decision, and the parts' own pages list what the assembly says about them: the upper arm link's, and, read beside the assembly because a bought part has no document to open, the servo's and the driver's. Materials lists the bought parts with the wire and connectors from the wiring, and the stated budget of 300 euros is Not checked until the film enters a rate (a dollar ten to the euro, the film's own number and not today's), after which the priced parts are set against $330 and the row reads "within budget so far" yet stays Not checked while planned standard parts are not placed and priced. Last come the shops on the offline map with their contacts, a made-up electronics supplier and electrical supplier added so Where to buy names them for the boards, drivers, supply, wire and connectors, the optional store lookup (which now asks for electronics suppliers too, its answer made up), the fabrication lookup, the quote packet and the project bundle, and the car coda. The figures narrated in Make are asserted by the step checks, so a change to the electronics, the checks or the prices stops the take until the words and the checks agree again.

Every video opens on a title card over a frame of the video, and the same card is the MP4's cover art, so a player or file browser shows a preview and never a black screen. The step the frame comes from and the card's line are the `cover` of each video in `script.json` or `shorts.json`.

No video, audio or model weights are committed. Everything below is regenerated.

## Run it as a test

```
npm run video:check
```

This runs every step of the episodes and the short videos without recording or waiting for narration, then checks every video already assembled in the series folders under `$VIDEO_OUT`: its name starts with a two-digit number that matches its place in its series, `ORDER.md` is up to date, its opening frame is not black or blank, and it has cover art that is not either. It needs what the [acceptance gate](validation.md#design-acceptance-gate) needs, plus Gmsh and CalculiX on `PATH` ([part solver](part-solver.md)) and PrusaSlicer ([slicing](slicing.md)). It uses ports 4790 and 4791, so it can run beside the gate.

## Make the video

Also needed: `ffmpeg`, and for the voice an Apple Silicon Mac with a native arm64 Python 3.12 virtual environment (Python 3.14 cannot build spaCy, and an Intel conda Python cannot install MLX) holding `mlx-audio "misaki[en]" soundfile pip "torch==2.8.0"`. The pins are needed: misaki downloads its spaCy model with pip, and torch 2.16 has no `torch.jit.script`, which curated-transformers needs. The voice is [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0), downloaded on first use.

```
export VIDEO_OUT=video-out                                  # where the media goes
python scripts/video/narrate.py --out "$VIDEO_OUT"          # 1. speak every line, and the title of every video
npm run video                                               # 2. record the episodes; a step lasts as long as its line
node scripts/video/prusaslicer.mjs --out "$VIDEO_OUT"       # 3. the slicer clip (macOS, see below)
node scripts/video/assemble.mjs --out "$VIDEO_OUT"          # 4. walkthrough/01-design.mp4 ... 04-make.mp4, .srt, .png and ORDER.md; fails on a bad thumbnail
```

`VIDEO_EPISODES=wire,make` records only those episodes (a name that is not an episode stops the run); `node scripts/video/assemble.mjs --only wire,make` assembles only those. A later episode starts from the project as the one before it left it, saved in `<out>/storage/`, so the Wire episode needs `<out>/storage/prove.json` from an earlier run.

The recording is headless, 1440x900, with a drawn pointer and click rings; nothing appears on screen.

Step 3 is the exception. It opens the recorded slice in PrusaSlicer's G-code viewer, steps through its layers and views with key presses sent to that process alone, captures that window alone with `screencapture`, and closes it. The terminal needs screen-recording and Accessibility permission, and the screen must be awake and unlocked: on a locked screen the viewer has no window to capture and the step stops. The viewer runs on a settings folder of its own under `<out>/prusaslicer/`, so your presets are not changed. PrusaSlicer itself reads a saved Prusa Account sign-in from the login keychain even in viewer mode, so a signed-in account is used during this step. Only the script's own code leaves the keychain alone. Before that launch, the script copies the bundled workflows file and raises its version, so 2.9.8 does not download a newer one and crash on a new folder. Without the permissions, skip the step: the episodes assemble without the clip.

## Short videos

A short video is one feature in a few steps, filmed the same way: its words are in [`e2e/video/shorts.json`](../e2e/video/shorts.json) (the same shape as `script.json`, keyed by slug), its actions and checks in `e2e/video/shorts/<slug>.ts`, listed in `e2e/video/shorts/index.ts`. They need no backend.

```
export VIDEO_OUT=video-out VIDEO_SHORTS=hollow-links        # VIDEO_SHORTS: which short videos; default all
python scripts/video/narrate.py --out "$VIDEO_OUT"          # 1. speak every line
npm run video:short                                         # 2. record (VIDEO_RECORD=0 to run the steps as a test only)
node scripts/video/assemble.mjs --series arm --only hollow-links --out "$VIDEO_OUT"   # 3. arm/04-hollow-links.mp4, .srt, .png and ORDER.md
node scripts/video/pace.mjs check "$VIDEO_OUT"/arm/04-hollow-links.mp4                  # 4. longest silence
```

In a step's actions, `sentence(page, n)` waits until the n-th sentence of its narration begins (a moment early), so what the words say is on screen as they are said, and `cut(work)` leaves a long wait, such as a calculation, out of the video without shifting the words against the picture.

## What a video of a device for a person shows

A standing rule from the captain, for every video. A video of anything meant for a person opens on a simulated human body wearing the device, and shows, before any close-up of a part:

- how it attaches: straps, cuffs and padding, and where each rests on the body;
- where the cables run along the body;
- how it is powered: the battery and its wiring, or that it is passive.

Never show motors, links or other parts floating alone as if they were the device. If the app cannot yet draw a body with the device on it, the video says so on screen and in the words, and the person who made it says so in their report; it is not faked with a stand-in picture. A video that only explains a tool (a check, a library, a file format) may start on the tool, and then names the device it is for. The hollow-links short is filmed in the layout and measure views, which have no body, so its first step says aloud and shows in a note over the picture that the app can't draw a body wearing the device yet, and that the view shows only the links and the cuff shell.

## How it sounds

The voice is [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0), voice `af_heart`, its best-graded, at speed 0.96 (about 155 words a minute), run locally with no account. `narrate.py` makes it sound spoken rather than read out:

- Each line is said one sentence at a time, so each has its own rise and fall, with the model's own padding trimmed and a rest of a person's length after it: about a third of a second after a statement, 0.4 s after a question, 0.55 s between paragraphs. Never a long gap inside a line.
- Symbols and units are written out for the voice (`speech_text.py`: "40 mm" is "40 millimetres", "2:1" is "2 to 1", so a time such as "1:40" must be written in words, brackets and colons become the commas a person pauses at) while the captions keep the words as written.
- Every line is brought to the same loudness.
- Beside each `<id>.wav` goes `<id>.json` with when each sentence starts and ends: the captions are exact (one per sentence, on screen exactly while it is said, two lines at most), and a step can do something as a sentence begins.

Write the words the way a person would say them: short sentences (the short videos' tests allow 24 words), contractions ("it's", "doesn't", "isn't"), no brackets, colons, slashes or symbols, no list of items read down, and say a unit as a word. A new line of text starts a new paragraph only if it has a blank line before it.

## No dead air

A video should never sit silent. A step is held while its words last and 0.45 s after, and no longer: `scripts/video/pace.mjs` plans where each step's picture ends from how long its words take and when the screen last changed, so a still screen waiting after the words is cut, a screen still moving after the words is kept until it settles, and a picture that ran out before its words ends on its last frame. The title card is read aloud ("Video 4 of 5 ..."), so the opening is not silent either. Between the words nothing is longer than a sentence's rest.

`node scripts/video/pace.mjs check <video.mp4>...` lists every silence over one second (`--max` changes it), says whether the screen was still or moving while it lasted, and fails if there is one. The assembly prints the longest silence of each video. A silence over a moving screen means the actions outran the words: write more to say about it, or `cut` the wait.

## Changing it

- **Words:** edit `script.json` or `shorts.json`, then run steps 1, 2 and 4. Only changed lines are spoken again. Read the narration against the screen: figures and claims must match what is shown, and estimates must be called estimates.
- **Your own voice:** put `<out>/own-voice/<step id>.wav` next to the output and run step 1. It is used in place of the synthetic line, and the step is held for as long as it lasts. Its captions are spread over the sentences by their length, as it has no sentence marks.
- **Another voice or pace:** `narrate.py --voice <name> --speed <number>`; lines are spoken again when either changes.
- **The plan's size:** the number of planned parts the episodes say, and how many of them are standard and how many are made (the Design episode names them, the Prove episode counts against the total), are read from the arm template by `e2e/video/plan.ts`; a test (`src/library/electronicsPlan.test.ts`) fails if the narration says another number or leaves out a part the plan glance shows, so change the words when the template changes.
- **A step:** give it an entry in `script.json` and an `actions` and `check` pair under the same id. Reuse the helpers in `e2e/journeys/shared.ts`.

Sharp edges:

- The shop list is made-up test data (`tests/fixtures/shops/synthetic-shops.json`); the narration says so.
- The optional store lookup is answered inside the page by a stub (see `S28b` in `make.ts`), so no request reaches the real service while filming; the stores it adds are made up, marked unverified, and removed again at the end of the step.
- Solver results live only in the open page, so the Make episode's report lists the study as not solved.
