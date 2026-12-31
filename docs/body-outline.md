# Designing for a person: the body outline

A new design starts by asking who it is for. **Design for a person** shows a body outline and asks which parts of the body the design is for. **Standard robotics** keeps the [workflow it always had](workspace.md#starting-a-design). The two are separate, so a wearable for a forearm is not drawn in a workspace full of robot arms, and a robot arm is not asked for a person.

The outline is a picker, not a medical model.

## The outline

The figure (`src/body/BodyOutline.tsx`) stands in a circle and a square, the way the Vitruvian figure is drawn. Its proportions are the standard ones of Drillis and Contini as Winter gives them, as shares of standing height (`src/body/proportions.ts`): the shoulder is 0.818 of the height, the elbow 0.63, the wrist 0.485, the upper arm 0.186 long, the forearm 0.146, the hand 0.108. The square's side is the height and the circle is about the navel.

There are thirteen parts to pick: head and neck, shoulder, upper arm, elbow, forearm, wrist, hand and fingers, chest and back, hip, thigh, knee, lower leg, and foot and ankle (`src/body/regions.ts`). Point at a name and that part lights on the figure, on both sides of the body. Click the figure, or a name in the list, to pick a part, and click it again to drop it: as many parts as the design wraps or moves can be picked. Clicking the person's right forearm picks the right forearm, and the figure lights every part picked on that side. **Forearm, wrist and fingers** picks the wrap most asked for, round the forearm and onto the fingers, in one click. **Continue** goes on once at least one part is picked, and **Back to the body** comes back with the picks kept.

## How the person is sized

- **Forearm, wrist, hand and fingers** offer **Measure their arm** (the [photo and tape measuring](measuring.md) of the side picked) or **Try a simulated arm** (only the 12 [simulated arms](sample-arms.md) of that side; the man's arm of average length and girth is a left arm, so on the right the arm offered first is named for what it is, the nearest to average). This is offered when any part picked is one of these. The design is named for every part picked, from the head down ("Left forearm, wrist and hand and fingers"), and keeps the arm's side. When the hand and fingers or the wrist are picked, the design then leads on to the [hand assist standard](hand-assist-standard.md): once the forearm is measured, **Continue the hand assist standard** in Measurements opens it, and the person panel and **Hand standard** on the Assembly tab open it again.
- **The shoulder, elbow and forearm together** also offer **Try a simulated arm**: the arm is taken at its true sizes and the [arm assist standard](arm-assist-standard.md) opens. A design that takes in the shoulder and elbow keeps the arm layout and its motors, which a design for the forearm, wrist or hand alone does not.
- **The hip with the thigh, knee or lower leg** also offer **Try a simulated wearer** under the standing height: the simulated wearer nearest that height wears the passive suit on the [lifelike simulated body](lifelike-body.md) and the [hip assist standard](hips-assist-standard.md) opens. The suit is worn on both legs, so the design it starts is for both legs ("Both-side hip, thigh and knee") whichever side is named, and the dialog says so when one leg is named.
- **Every other part** is sized from the standard proportions at a standing height, 175 cm unless changed (50 to 250 cm). Each length is listed once however many parts share it (the forearm and wrist list the forearm, elbow to wrist, and the hand, wrist to fingertip). The sizes are lengths only: how round a part is has to be taken by hand, and the screen says so. The height can be changed later in the panel, and Undo takes it back.

A side is asked for the arms and a side for the legs, each **Left**, **Right** or **Both**, whenever a part of that limb is picked (**Which arms?** and **Which legs?**, radios as the measure page's **Which arm**); the head and neck and the chest and back alone do not ask. So one design can hold one arm, two arms, one leg, two legs or the whole body. A click on the figure picks a part on the side clicked, and a click on the other side of a limb already picked adds that side, so the limb is for both (legs that start as both, below, take a click on either side as on both); the design is then named "Both-side forearm", "Left forearm, right hip and knee" and so on. With both arms the arm assist standard and the hand assist standard have a **Which arm** choice and are run once for each arm on its own sizes, with a simulated arm taken for each. A side left unnamed, as when the parts are picked from the list, is the right, except the legs of a design for the hip with the thigh, knee or lower leg, which start as **Both**: the hip assist suit is worn on both legs whichever side is named.

## What a design for the forearm, wrist or hand leaves out

A design for the forearm, wrist or hand shows the simulated body and what it wears. Unless it also takes in the shoulder and the elbow, which is a whole-arm design that keeps the Layout and is taken through the [arm assist standard](arm-assist-standard.md), the arm **Layout** (its links, pulleys, cables and motors in the view, the Layout panel and the lift readout) is not offered: the Layout command and the Link, Envelope and Cable tools are unavailable, with the reason on hover, and **Draw the layout** is not on the empty design. A design for any other part (head, shoulder, upper arm, elbow, chest, leg or foot) and every design under standard robotics keep the Layout unchanged. The arm layout code is what a whole-arm design uses, and it is separate from the finger tension cables that open and close the fingers (`hidesArmLayout` in `src/body/person.ts`).

## What the design keeps

An assembly keeps `person` (`regions`, `arms`, `legs`, `heightMm`) as described under [Person](document-schema.md#person). It is saved with the design, round-trips through export and import, and is absent from every design started under standard robotics.

The **For a person** panel, opened from the chip in the view, shows the figure with every part picked lit, the sizes from the proportions (once the arm is measured, its sizes are in Measurements and only the other parts are listed), the standing height, the tools that fit and how the Checks are narrowed. Anything placed for the person belongs on this body, so the figure stays beside the design.

## Which checks are listed

See [Checks for a person](checks.md#checks-for-a-person).
