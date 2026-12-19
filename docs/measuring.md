# Measuring an arm

A forearm typed in from a tape measure, kept as a reference to design around, with printed rings to check it against the person.

**Design draft only.** A clinician must check fit, skin and joint movement before anyone wears something made from these numbers. Stop if it hurts, or if the skin is still red 20 minutes after taking it off. Ask a clinician first if there are numb areas, sores or swelling.

## Starting

**Measure something**, beside the other [starts](workspace.md#starting-a-design), opens an empty assembly with five blank readings. **Measure arm** on the Assembly, Features or Sketch tab opens the measurements of any design, or an empty table if it has none. The design is not changed until something is typed.

## The readings

Each row is one cross-section: how far it is from the wrist crease, the way round it by tape, the width across, and how the width was taken. Five rows from just above the wrist to below the elbow are enough for most forearms. Values are typed in the workspace's units and every keystroke is in the document at once; Undo takes back one field.

The arm has the palm down. Also recorded are which arm, the posture, the date, notes and **marked points** (bony points, sore spots, scars), each a distance from the wrist and one of eight places round the arm. Thumb and little-finger sides need the arm to be chosen.

## What is drawn

Each complete reading fixes an oval of four tangent arcs with exactly that width and that way round, which stays within half a millimetre of an ellipse for forearm proportions. The ovals are blended smoothly along the arm, without overshooting between readings.

Nothing is drawn before the first reading or past the last, and a point out there is listed but not drawn: guessing past a reading was 18 to 61 mm out in tests. A row whose numbers cannot belong to one section (the tape shorter than twice the width, say) is marked and not drawn.

The arm is shown see-through. It is a reference, not a part: it has no weight, is never printed or listed to buy, and cannot be picked or mated. **Show the arm in the view** hides it in the open design only.

## Test rings

**Make test rings** puts one ring at each complete reading: the inside is the reading's oval with no padding, the wall 2.4 mm, 10 mm long, open on top over 70% of the width so it can be slipped on. Each is an ordinary part (a sketch and an extrusion, PETG, FDM, standing on its end), so it can be opened, edited and exported as [3MF or STL](3d-printing.md). From a part document the rings go into a new assembly that holds a copy of the measurements.

Print them, slip them on, and correct the table where one is tight or loose. **Update test rings** remakes the rings whose readings changed, adds rings for new readings and removes those of removed ones. A ring edited by hand is replaced or removed only if you say so: a change to its name, shape, material, print setup or drawing counts, and so does one made in the ring's own document that the assembly has not been updated to.

## Before anyone wears it

A design that holds a measured arm is worn, once a reading, a marked point, the posture or a note is in it: the part itself or, for an assembly, every part of your own in it, wherever else in the project that part is used. Standard parts and screws are not. A test ring is worn too, and so is any assembly with a worn part in it. **Remove measurements** ends it for the design they were taken in, but not for a ring, nor for a copy or library part already marked as worn (below): that mark stays. The note above shows under the document tabs while a worn design is open.

No file of a worn part is made until **A clinician will check this before anyone wears it** is ticked, under the note. The tick is asked wherever one can leave as something to make:

| Export | The file carries |
| --- | --- |
| [3MF and STL](3d-printing.md), and the slicer | The note in the 3MF description, a short one in the STL header and the first line of text G-code. Binary G-code has no room for it, and the panel says so |
| [2D drawing](drawings.md): PDF, DXF, SVG | The note on the sheet |
| [Assembly STEP](assembly-fit.md) | The note as a comment. With only bought parts in the assembly the file still carries it, but the tick is not asked for |
| [Quote packet](sourcing.md) | The note on the drawing, in the part's notes and in the STEP file |

Lists of what to buy and wire do not make anything worn, so they carry the note without asking for the tick:

| Export | The file carries |
| --- | --- |
| Materials CSV, from **Standard parts** | The note as the last row, under Name |
| Harness materials CSV, from the [wiring panel](wiring-electronics.md) | The note as the last row |
| WireViz harness YAML | The note as a comment |

The [rationale report](design-rationale.md), on screen, printed and as Markdown, opens with the note and the worn designs it covers. It is not something to make, so it does not ask for the tick.

The tick is saved with the design it was given in (the part, or the assembly for STEP and a quote packet) for the shapes ticked, so a changed or new part is asked about again. It records that the user was told, not that a clinician has signed anything. Downloading the design itself, or a project bundle, does not ask and puts no note in the file: the note shows when the design is opened. So that it still does, a copy that leaves its measurements behind is marked as worn, and so are the parts of your own that a worn assembly uses, in every copy that leaves the project. The mark is not a change to the part: a marked and an unmarked copy of one version count as the same, and the one kept takes the mark. A mark on the copy inside any assembly of the project makes the part itself worn too.

## Privacy

Body measurements are health information. They are saved in the document, in this project, like the rest of the design. A copy that leaves the project carries them only if the user ticks **Include body measurements**, which is unticked each time:

- **Download** (browser) and **Export…** (desktop) ask when the document holds measurements.
- **Export bundle** asks when any saved document in the project holds them.

The readable [folder copies](part-libraries.md) and parts saved to your own library never carry them. Parts shaped from the measurements, such as test rings, are part of the design and still show those sizes. The project's own folder and recovery copies hold the measurements: whoever can read the folder can read them.

## Code

`src/measure/`: `armShape.ts` (the ovals and the surface between them), `testRings.ts`, `worn.ts` (what is worn, the clinician tick and the note in files), `share.ts` (what leaves the project), `MeasurePanel.tsx` and `MeasureLayer.ts` (the view). The saved field is `measuredReference` in the [document schema](document-schema.md#measured-reference).
