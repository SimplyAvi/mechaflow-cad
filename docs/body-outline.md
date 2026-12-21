# Designing for a person: the body outline

A new design starts by asking who it is for. **Design for a person** shows a body outline and asks which part of the body the design is for. **Standard robotics** keeps the [workflow it always had](workspace.md#starting-a-design). The two are separate, so a wearable for a forearm is not drawn in a workspace full of robot arms, and a robot arm is not asked for a person.

The outline is a picker, not a medical model.

## The outline

The figure (`src/body/BodyOutline.tsx`) stands in a circle and a square, the way the Vitruvian figure is drawn. Its proportions are the standard ones of Drillis and Contini as Winter gives them, as shares of standing height (`src/body/proportions.ts`): the shoulder is 0.818 of the height, the elbow 0.63, the wrist 0.485, the upper arm 0.186 long, the forearm 0.146, the hand 0.108. The square's side is the height and the circle is about the navel.

There are thirteen parts to pick: head and neck, shoulder, upper arm, elbow, forearm, wrist, hand and fingers, chest and back, hip, thigh, knee, lower leg, and foot and ankle (`src/body/regions.ts`). Point at a name and that part lights on the figure, on both sides of the body. Click the figure, or choose from the list, to pick it. Clicking the person's right forearm picks the right forearm.

## How the person is sized

- **Forearm, wrist, hand and fingers** offer **Measure their arm** (the [photo and tape measuring](measuring.md) of the side picked) or **Try a simulated arm** (only the 12 [simulated arms](sample-arms.md) of that side; the man's arm of average length and girth is a left arm, so on the right the arm offered first is named for what it is, the nearest to average). The design is named for the part and keeps the arm's side. Hand and fingers, and the wrist, then lead on to the [hand assist standard](hand-assist-standard.md): once the forearm is measured, **Continue the hand assist standard** in Measurements opens it, and the person panel and **Hand standard** on the Assembly tab open it again.
- **Every other part** is sized from the standard proportions at a standing height, 175 cm unless changed (50 to 250 cm). The sizes are lengths only: how round a part is has to be taken by hand, and the screen says so. The height can be changed later in the panel, and Undo takes it back.

Parts that come in pairs ask which side; the head and neck and the chest and back do not.

## What the design keeps

An assembly keeps `person` (`region`, `side`, `heightMm`) as described under [Person](document-schema.md#person). It is saved with the design, round-trips through export and import, and is absent from every design started under standard robotics.

The **For a person** panel, opened from the chip in the view, shows the figure with the part lit, the sizes, the standing height, the tools that fit the part and how the Checks are narrowed. Anything placed for the person belongs on this body, so the figure stays beside the design.

## Which checks are listed

See [Checks for a person](checks.md#checks-for-a-person).
