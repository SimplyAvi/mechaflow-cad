# Arm photo stand

A stand for [measuring an arm from photos](measuring.md#measuring-from-photos). Your phone sits in a holder that slides into one of three docks until it clicks: above the arm, and to each side looking 30° down. The camera is then about 270 mm from the middle of the arm. Nothing on the stand moves over the person, and the arm is never strapped down.

**Keep the printed sheet under the arm.** The stand is not accurate enough on its own: the app still works out where the phone was from the printed squares. The stand is there so that fewer photos are refused for a bad angle or a moved arm.

It is designed and checked in MechaFlow. None of it has been printed or built yet, and no real photo has been taken with it.

![The stand with the phone in the top dock](screenshots/photo-stand.png)

The colours in the picture and in the saved design only tell the parts apart. Make the cheeks [matte white](#white-cheeks), not green.

## The files

- **The design:** in the project menu choose **Import project bundle…** and pick [`data/examples/arm-photo-stand.mfbundle.json`](../data/examples/arm-photo-stand.mfbundle.json).
- **The print files:** [`docs/samples/photo-stand/`](samples/photo-stand/). Each file name ends with how many to print. To export a part again after changing it, open the part and choose **Export STL or 3MF** ([slicing](slicing.md)).

## Print

PETG, 0.2 mm layers, 20 to 30% infill, no supports. Each file already stands the way it prints. Times are MechaFlow's estimate for one piece; all 15 pieces take about 10 to 30 hours and 360 g of filament.

| Part | Print | Size as printed (mm) | Hours each |
| --- | --- | --- | --- |
| Side dock, right | 1 | 65 × 81 × 64 | 1.6 to 4.8 |
| Side dock, left | 1 | 65 × 81 × 64 | 1.6 to 4.8 |
| Top dock | 1 | 64 × 56 × 18 | 0.7 to 2.2 |
| Phone holder | 1 | 165 × 106 × 21 | 1.5 to 4.5 |
| Phone jaw | 1 | 50 × 19 × 16 | 0.3 to 0.8 |
| Corner gusset | 6 | 40 × 40 × 20 | 0.3 to 1.0 |
| Arm cheek, in [matte white](#white-cheeks) | 4 | 40 × 50 × 24 | 0.5 to 1.6 |

## Buy

Prices are rough, in US dollars, before shipping and tax. Those with a link were read on 2026-12-19; the rest are guesses.

| What | How many | About |
| --- | --- | --- |
| 20 mm slotted aluminium extrusion ("2020"), [610 mm lengths](https://www.adafruit.com/product/1221) | 3 | $22.50 |
| M5 ball plunger, 12 mm long ([Vlier BM5A](https://www.olander.com/items/BM5A)) | 1 | $4.60 |
| [M4 T-nuts](https://www.adafruit.com/product/1158) for 2020 extrusion | 18 (a pack of 50) | $10 |
| M4 socket head screws: 16 of M4 × 10, 2 of M4 × 12 (frame), 2 of M4 × 16 (phone jaw) | 20 | $5 |
| M4 washers and nuts (phone jaw) | 2 of each | $1 |
| Flat board, 5 mm foam board or plywood, 320 × 568 mm | 1 | $8 |
| [Marker sheet](measuring.md#measuring-from-photos) printed on A3 (or Tabloid), matte | 1 | $3 |
| 5 mm EVA foam for the cheeks, [matte white](#white-cheeks); thin foam for the phone lips, any colour | a small sheet of each | $5 |
| Hook-and-loop strip for under the cheeks, white | a short roll | $5 |
| PETG filament, [matte white](#white-cheeks) for the cheeks, any colour for the rest | 360 g | $7 to $15 |

That is about $70 to $80, plus your phone. **Standard parts → Materials** on the open design lists the bought parts it models; the frame screws, T-nuts, foam and strip are not in the model.

You also need a saw for metal, an M5 tap, and a 3 mm hex key.

## Put it together

"Front" is the side the arm rests on; the hand passes under the frame from there. "Left" and "right" are as you see them standing at the elbow end, facing the frame.

1. **Cut the extrusion.** Keep one length whole for the crossbar. Cut each of the other two into 300 mm (an upright) and 270 mm (a base rail). Cut the ends square.
2. **Load the T-nuts.** The ends of the uprights get covered, so slide their nuts in first: in each upright, three in the face toward the arm, one in the front face and one in the back face. Each rail takes two in its top face, and the crossbar four in its bottom face; their ends stay open.
3. **Feet.** Stand each upright on a rail, 60 mm from the rail's back end, so that the longer part of the rail points to the front. Hold it with a gusset in front and one behind, using M4 × 10 screws.
4. **Crossbar.** Lay it across the uprights, its ends flush with their outer faces. Fit a gusset in each inside corner with M4 × 10 screws. The uprights are then 570 mm apart on the inside.
5. **Side docks.** Screw one to the inner face of each upright with two M4 × 10, the groove facing the arm and its closed end toward the back. The bottom of the dock is 105 mm above the bottom end of the upright, and the dock is centred on the upright front to back.
6. **Top dock.** Screw it under the middle of the crossbar with two M4 × 12, groove down and closed end toward the back, 277 mm from each end of the crossbar. The screw heads sink into the floor of the groove.
7. **Base.** Stick the marker sheet on the board with its long side across and its **WRIST END** toward the frame, centred, 15 mm in from the back edge. Lay the board between the rails, pushed against the front faces of the uprights.
8. **Phone holder.** Tap the 4.2 mm hole M5 and screw the ball plunger in from underneath until the ball stands about 1 mm above the sliding tongue. Turn it in further if it clicks too hard. Fit the jaw with the two M4 × 16 screws, washers and nuts under the tray. Stick thin foam on the lips where it will not press a button.
9. **Cheeks.** Face each with matte white 5 mm foam and put hook-and-loop underneath, trimmed so that none shows. They go beside the arm, two just behind the first squares and two just past the last ones, never over a square.

### White cheeks

**Everything that shows on the cheeks must be matte white, like the paper**: the print, the foam and any tape. In a side photo the far cheeks can show just past the arm's edge, where the app looks for white paper. It could take a dark or coloured cheek for part of the arm and make the arm too big, or not find the edge. If you have only coloured filament or foam, cover it with matte white paper or tape.

## Use it

1. Print the sheet at 100% and measure its 100 mm bar once; the app asks for that number.
2. Put the phone in the holder, screen up, pushed against the end stop with its **camera end away from the stop**, so the camera clears the tray and looks down at the arm. Slide the jaw against it and tighten both screws. Check that it is held before the holder goes over an arm. The jaw takes phones 62 to 86 mm wide and up to 12 mm thick, case on.
3. Rest the arm palm down along the middle of the sheet, hand under the frame, and mark the two dots as [measuring](measuring.md#measuring-from-photos) describes. Slide the four [matte white](#white-cheeks) cheeks up to the arm so that it cannot roll. They suit arms about 45 to 110 mm wide. **Never strap the arm down**; the person must be able to lift it out at any time.
4. Slide the holder into the top dock until it clicks, and take the photo. Move it to each side dock in turn, without moving the arm. Use the same zoom for all three, and a timer or remote so that the stand is not knocked.
5. In MechaFlow, **Measure from photos…** reads them as it does any other three.

## What is checked

`src/measure/photo/stand.test.ts` holds the saved design and the print files to this page, with the app's own checks: the holder seats in all three docks with nothing in its way and stops at the end of each groove, the camera lands 270 mm from the arm at each dock's angle, every frame screw hole sits on the slot of an extrusion, and every printed part passes the print rules and exports watertight. The strength of the printed parts, the click and the fit of a real print are not checked.
