# Narrated walkthrough video

A script that is also a test: it builds a robot arm in the real app, one approved step at a time, and records it in three episodes (Design, Prove, Make). Each step is `{ id, narration, actions, expected result }`. The words are in [`e2e/video/script.json`](../e2e/video/script.json); the actions and checks are in `e2e/video/design.ts`, `prove.ts` and `make.ts`. A step whose expectation fails stops the take and leaves a screenshot in `<out>/failures/`.

The Prove episode is assembly-first: place, anchor, drag and mate the parts, check that they fit and export the assembly, then analyze the plate, check the motor and the screws, fix the one fit failure the bigger screw causes, and last print and draw the part. The first screws are M5 and a review changes them to M6, which is why the fit check fails once on camera.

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
node scripts/video/assemble.mjs --out "$VIDEO_OUT"          # 4. 1-design.mp4, 2-prove.mp4, 3-make.mp4 and .srt
```

`VIDEO_EPISODES=prove,make` records only those episodes. A later episode starts from the project as the one before it left it, saved in `<out>/storage/`.

The recording is headless, 1440x900, with a drawn pointer and click rings; nothing appears on screen.

Step 3 is the exception. It opens the recorded slice in PrusaSlicer's G-code viewer, steps through its layers and views with key presses sent to that process alone, captures that window alone with `screencapture`, and closes it. The terminal needs screen-recording and Accessibility permission. The viewer runs on a settings folder of its own under `<out>/prusaslicer/`, so your presets and account are untouched and there is nothing to sign in to. Without the permissions, skip the step: the episodes assemble without the clip.

## Changing it

- **Words:** edit `script.json`, then run steps 1, 2 and 4. Only changed lines are spoken again. Read the narration against the screen: figures and claims must match what is shown, and estimates must be called estimates.
- **Your own voice:** put `<out>/own-voice/<step id>.wav` next to the output and run step 1. It is used in place of the synthetic line, and the step is held for as long as it lasts.
- **A step:** give it an entry in `script.json` and an `actions` and `check` pair under the same id. Reuse the helpers in `e2e/journeys/shared.ts`.

Sharp edges:

- The shop list is made-up test data (`tests/fixtures/shops/synthetic-shops.json`); the narration says so.
- Solver results live only in the open page, so the Make episode's report lists the study as not solved.
