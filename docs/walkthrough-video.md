# Narrated walkthrough video

A script that is also a test: it builds a robot arm in the real app, one approved step at a time, and records it in four episodes (Design, Prove, Wire, Make). Each step is `{ id, narration, actions, expected result }`. The words are in [`e2e/video/script.json`](../e2e/video/script.json); the actions and checks are in `e2e/video/design.ts`, `prove.ts`, `wire.ts` and `make.ts`. The order of the episodes is the order of the keys in `script.json`, and the episodes are numbered from it. A step whose expectation fails stops the take and leaves a screenshot in `<out>/failures/`.

The Design episode goes from the first sentence to a modeled base plate: a project with a purpose (the box that says every part will be 3D printed stays unticked), the charter accepted, the part breakdown proposed and accepted, then a look over the Plan tab. The plan glance (`S05b`) says what the tab counts, which is the count the Prove episode counts against, with how many parts are standard parts to buy and how many are made, and scrolls down the wrist, the gripper and the electronics as the words reach them. Last, the base plate is sketched, extruded and given a hole.

The Prove episode is assembly-first: place, anchor, drag and mate the parts, check that they fit and export the assembly, then analyze the plate, check the motor and the screws, fix the one fit failure the bigger screw causes, and last print and draw the part. The first screws are M5 and a review changes them to M6, which is why the fit check fails once on camera.

The Wire episode wires the arm. A controller connector goes on the underside of the base plate, and the library motor is wired to it through its own pins. The cable is drawn at its real size and checked against the parts: it fails where the plate has no opening, a pinned point gets a hole proposed and accepted, and the plate's drawing shows the callout. A current entered per wire gives a heat estimate, with its working. Autosave is shown by reloading with unsaved changes.

The Make episode justifies the arm and finds who makes it. A decision reads "Chosen by you, not analyzed" until a linked check passes, the Learning switch is shown on a second decision, and the parts' own pages list what the assembly says about them. Last come the shops on the offline map with their contacts, the optional store lookup, the fabrication lookup, the quote packet and the project bundle, and the car coda.

No video, audio or model weights are committed. Everything below is regenerated.

## Run it as a test

```
npm run video:check
```

This runs every step without recording or waiting for narration. It needs what the [acceptance gate](validation.md#design-acceptance-gate) needs, plus Gmsh and CalculiX on `PATH` ([part solver](part-solver.md)) and PrusaSlicer ([slicing](slicing.md)). It uses ports 4790 and 4791, so it can run beside the gate.

## Make the video

Also needed: `ffmpeg`, and for the voice an Apple Silicon Mac with `pip install mlx-audio "misaki[en]" soundfile` in a virtual environment. The voice is [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0), downloaded on first use.

```
export VIDEO_OUT=video-out                                  # where the media goes
python scripts/video/narrate.py --out "$VIDEO_OUT"          # 1. speak every line
npm run video                                               # 2. record; a step lasts as long as its line, and its result stays up
node scripts/video/prusaslicer.mjs --out "$VIDEO_OUT"       # 3. the slicer clip (macOS, see below)
node scripts/video/assemble.mjs --out "$VIDEO_OUT"          # 4. 1-design.mp4, 2-prove.mp4, 3-wire.mp4, 4-make.mp4 and .srt
```

`VIDEO_EPISODES=wire,make` records only those episodes (a name that is not an episode stops the run). A later episode starts from the project as the one before it left it, saved in `<out>/storage/`, so the Wire episode needs `<out>/storage/prove.json` from an earlier run.

The recording is headless, 1440x900, with a drawn pointer and click rings; nothing appears on screen.

Step 3 is the exception. It opens the recorded slice in PrusaSlicer's G-code viewer, steps through its layers and views with key presses sent to that process alone, captures that window alone with `screencapture`, and closes it. The terminal needs screen-recording and Accessibility permission. The viewer runs on a settings folder of its own under `<out>/prusaslicer/`, so your presets and account are untouched and there is nothing to sign in to. Without the permissions, skip the step: the episodes assemble without the clip.

## Changing it

- **Words:** edit `script.json`, then run steps 1, 2 and 4. Only changed lines are spoken again. Read the narration against the screen: figures and claims must match what is shown, and estimates must be called estimates.
- **Your own voice:** put `<out>/own-voice/<step id>.wav` next to the output and run step 1. It is used in place of the synthetic line, and the step is held for as long as it lasts.
- **The plan's size:** the number of planned parts the episodes say, and how many of them are standard and how many are made (the Design episode names them, the Prove episode counts against the total), are read from the arm template by `e2e/video/plan.ts`; a test (`src/library/electronicsPlan.test.ts`) fails if the narration says another number or leaves out a part the plan glance shows, so change the words when the template changes.
- **A step:** give it an entry in `script.json` and an `actions` and `check` pair under the same id. Reuse the helpers in `e2e/journeys/shared.ts`.

Sharp edges:

- The shop list is made-up test data (`tests/fixtures/shops/synthetic-shops.json`); the narration says so.
- The optional store lookup is answered inside the page by a stub (see `S28b` in `make.ts`), so no request reaches the real service while filming; the stores it adds are made up, marked unverified, and removed again at the end of the step.
- Solver results live only in the open page, so the Make episode's report lists the study as not solved.
