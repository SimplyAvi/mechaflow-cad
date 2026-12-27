# Sample arms

Twenty-four simulated adult forearms, for trying the [photo measuring](measuring.md#measuring-from-photos) and the [forearm cuff](measuring.md#forearm-cuff) with no arm to hand, and for testing them end to end. **No real arm or photo is involved**: each arm is a set of numbers, and its three photos are drawn by computer.

## Trying one

Where a design starts, choose **Try with a sample arm**, then an arm (or **Start with an average man's arm**). The app makes a design of its own, with the arm's side and marked points, draws the three photos, reads the marker squares and marks the two pen dots. **Next** twice shows what the photos read beside the arm's true sizes; **Fill the table** draws the measured arm, and **Go to the forearm cuff** leads on to the cuff, which is proposed, reviewed and accepted as for any arm. Reloading the page keeps the design and its numbers but not the drawn photos.

**Start the simulated camera**, once the photos are drawn, shows the [live guidance](measuring.md#taking-the-photos-with-the-camera) at work on the same arm. A simulated phone starts out of place, waits while each instruction can be read, moves as it is asked, and is held still where each photo is taken from; the app takes the three photos itself, and they replace the drawn ones. **Back to the drawn photos** stops it. No real camera or photo file can be used with a sample arm, whose true sizes would mean nothing beside them.

## The arms

[`data/sample-arms.json`](../data/sample-arms.json), written by `scripts/generate_sample_arms.py`: 12 female and 12 male, 6 left and 6 right of each, with forearms from 210 to 308 mm long and 225 to 365 mm round.

Sizes are percentiles of length and girth from ANSUR II (Gordon, C. C., et al. (2014), *2012 Anthropometric Survey of U.S. Army Personnel: Methods and Summary Statistics*, NATICK/TR-15/007; [public data](https://www.openlab.psu.edu/ansur2/)). Forearm and hand mass are shares of body mass from de Leva, P. (1996), *Journal of Biomechanics* 29(9), 1223-1230.

What is assumed and not measured by anyone:

- ANSUR II measured soldiers, who are on average fitter and younger than adults at large.
- The forearm girth is the survey's flexed one, a little more than a relaxed arm resting on a table.
- Wrist size and body mass are taken at the same percentile as the girth, and hand size at the same percentile as the length.
- Between the wrist and the widest part the girth follows one assumed taper.
- Every section is an oval, its depth over width rising from about 0.70 at the wrist to about 0.85 near the elbow.

The words in an arm's name are its percentiles among its own sex: a woman's thick arm can be no rounder than a man's slim one.

Each arm has its own skin tone, table colour, sheet size (A3 or Tabloid), lens distortion, photo angles (above, and about 26° to 34° from each side), up to 1 mm of movement between photos, and dot clicks up to 1.5 pixels off.

## Results

Recorded 2026-12-19. Nobody corrected a mark or typed a number: the edges are as the app guessed them, so a line it was unsure of stayed blank.

All 24 arms give a cuff that builds. On every one the Checks panel reads the same: both pieces fit a 220 x 220 x 250 mm printer, both **fail the printing rules for overhangs** (the curved underside needs support, as the proposal says), and skin pressure is **Not checked**.

"Read off" is the worst difference from the true size on the lines read; "drawn off" is the worst difference in girth anywhere along the drawn arm. "Shell stands off" and "liner" are the closest the built solid comes to the true arm: the shell is meant to stand about 3 mm off, and the soft liner to lie on the skin, so a negative figure is how far it presses in.

| Arm | Person's arm | Length / girth (mm) | Lines read | Width read off (mm) | Girth read off (mm) | Girth drawn off (mm) | Cuff, mm from wrist | Shell stands off (mm) | Liner (mm) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| arm-01 | Woman's left arm, very short, very slim | 209.8 / 225 | 5 of 5 | 0.5 | 0.7 | 3.2 | 15-195 | 2.5 | -0.6 |
| arm-02 | Man's right arm, very short, very slim | 244 / 275 | 4 of 5 | 0.4 | 1.1 | 2.5 | 15-150 | 2.9 | -0.3 |
| arm-03 | Woman's right arm, very short, very slim | 218 / 235 | 5 of 5 | 0.3 | 3.0 | 3.0 | 15-195, 1 relief | 2.8 | -0.4 |
| arm-04 | Man's left arm, very short, average girth | 244 / 310 | 5 of 5 | 0.5 | 3.1 | 3.9 | 15-195 | 2.5 | -0.5 |
| arm-05 | Woman's left arm, very short, average girth | 218 / 263 | 5 of 5 | 0.1 | 1.9 | 3.7 | 15-195 | 2.6 | -0.5 |
| arm-06 | Man's right arm, average length, very slim | 267 / 275 | 4 of 5 | 0.6 | 2.4 | 3.3 | 15-150 | 2.9 | -0.3 |
| arm-07 | Woman's right arm, average length, very slim | 240.5 / 235 | 5 of 5 | 0.3 | 2.4 | 2.3 | 15-195, 1 relief | 3.0 | 0.0 |
| arm-08 | Man's left arm, short, slim | 257 / 295 | 5 of 5 | 0.7 | 2.4 | 4.2 | 15-195 | 2.4 | -0.7 |
| arm-09 | Woman's left arm, short, slim | 232 / 251 | 4 of 5 | 0.6 | 0.8 | 1.7 | 15-150 | 2.8 | -0.3 |
| arm-10 | Man's right arm, short, thick | 257 / 324 | 3 of 5 | 0.4 | 3.0 | 4.2 | 15-105 | 2.4 | -0.6 |
| arm-11 | Woman's right arm, short, thick | 232 / 276 | 5 of 5 | 0.5 | 4.7 | 4.4 | 15-195, 1 relief | 2.7 | -0.5 |
| arm-12 | Man's left arm, average length, average girth | 267 / 310 | 5 of 5 | 0.7 | 1.1 | 2.9 | 15-195 | 2.9 | -0.3 |
| arm-13 | Woman's left arm, average length, average girth | 240.5 / 263 | 5 of 5 | 0.5 | 1.6 | 2.7 | 15-195 | 2.8 | -0.4 |
| arm-14 | Man's right arm, long, slim | 278 / 295 | 5 of 5 | 0.6 | 1.6 | 2.1 | 15-195 | 2.9 | -0.3 |
| arm-15 | Woman's right arm, long, slim | 251 / 251 | 5 of 5 | 0.6 | 1.3 | 2.5 | 15-195, 1 relief | 3.0 | 0.1 |
| arm-16 | Man's left arm, long, thick | 278 / 324 | 5 of 5 | 0.3 | 3.6 | 4.0 | 15-195 | 2.9 | -0.4 |
| arm-17 | Woman's left arm, average length, very thick | 240.5 / 296 | 5 of 5 | 0.5 | 2.1 | 3.0 | 15-195 | 2.7 | -0.4 |
| arm-18 | Man's right arm, average length, very thick | 267 / 347.9 | 3 of 5 | 0.4 | 1.2 | 3.3 | 15-105 | 2.7 | -0.4 |
| arm-19 | Woman's right arm, very long, average girth | 268 / 263 | 5 of 5 | 0.4 | 0.9 | 2.3 | 15-195, 1 relief | 3.1 | 0.1 |
| arm-20 | Man's left arm, very long, average girth | 295 / 310 | 5 of 5 | 0.3 | 2.3 | 2.3 | 15-195 | 2.7 | -0.4 |
| arm-21 | Woman's left arm, long, thick | 251 / 276 | 5 of 5 | 0.3 | 2.1 | 2.7 | 15-195 | 2.8 | -0.3 |
| arm-22 | Man's right arm, very long, very thick | 295 / 347.9 | 4 of 5 | 0.6 | 1.1 | 2.7 | 15-150 | 3.0 | -0.2 |
| arm-23 | Woman's right arm, very long, very thick | 268 / 296 | 4 of 5 | 0.4 | 1.5 | 3.4 | 15-150, 1 relief | 2.8 | -0.4 |
| arm-24 | Man's left arm, very long, very thick | 308 / 365 | 5 of 5 | 0.5 | 3.8 | 4.7 | 15-195 | 2.3 | -0.8 |

### Where it falls short

- **Seven arms have blank lines** (02, 06, 09, 10, 18, 22, 23). On each, one edge near the elbow was not found in one of the side photos, and a line needs all six edges. In the app those marks show as "?" to be dragged onto the edge, or the girth is typed from a tape. Left as they are, the cuff covers only what was read: it stops at 150 mm, or at 105 mm for arms 10 and 18, two of the thickest and among the darker against wood.
- **The wrist bone never gets a relief opening.** It is marked 8 mm from the wrist crease, before the first reading at 15 mm, where the cuff starts. The panel says so. The six arms with a ridge of the ulna marked further up get an opening there.
- **Every arm here is an oval, evenly lit, with no hair or sleeve.** Real photos will be worse ([accuracy](measuring.md#accuracy)).

## The tests

`src/measure/sample/arms*.test.ts` take every arm from drawn photos to a filled table and an accepted cuff, and check that the live guidance would take each of its photos. `live.test.tsx` runs the simulated phone over one arm. Building a cuff's solids takes longest, so there only arms 01, 12, 15 and 24 (the smallest, an average one, one with a relief opening and the largest) are built. `SAMPLE_ARMS_ALL=1 npx vitest run src/measure/sample --disableConsoleIntercept` builds all 24 and prints the rows above. The [design acceptance gate](design-acceptance-gate.md) walks one sample arm through the app in a browser, with the simulated phone, and again from its drawn photos to an accepted cuff and the [hand assist](hand-assist.md)'s figures.
