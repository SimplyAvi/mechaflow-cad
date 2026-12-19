# Layout

A layout is a machine drawn before its parts are: links as lines, joints as points and envelopes as boxes, all sized in the document's units. It belongs to an assembly, sits beside the assembly's parts and is never required. Any number of joints and motors can be drawn, moved and taken away at any time, and every change undoes.

**Lay out a machine** on the start screen opens a new assembly with the Layout panel open, the Link tool in hand and the view from the front. In any other assembly, **Layout** on the Assembly tab opens the panel.

## Drawing

| Tool | What a click does |
| --- | --- |
| Select | Picks a point, link, envelope or cable. |
| Link | Starts a link, then ends it; further clicks carry the chain on. Where links meet end to end a turning joint is placed, whichever way they are drawn. The first point of a drawing is fixed to the ground. |
| Envelope | Stands a box, for a motor bay, a battery, a payload or anything else that takes up room. |
| Cable | Picks the points a cable runs through, in order. Enter or **Finish cable** ends it; the middle points are its pulleys. |

With any tool a point is dragged to reshape the machine, and the reach and torques follow while it moves. The machine's reach, stretched out, heads the list of joints whatever is selected. Escape steps back one thing: the drawing in progress, then the tool, then the selection. Picking a mate, setting a range or placing a part takes the pointer until it is done; choosing a layout tool ends any of them.

The panel does the same by keyboard: **Add a link**, **Add anchor point**, and fields for every point's name, position, joint (rigid, or turning or sliding on X, Y or Z) and fixing, every stand-in's size and mass, and every cable's tension. A link's length changes about its end nearer the ground. The stand-ins list is the plan of the machine and can be reordered.

In a design with a [part tree](document-schema.md#system-tree), its groups are listed there too until they are drawn. **Draw** adds a link that stands for the group and takes its name, and **Group in the part plan** gives a group to a stand-in already drawn. Renaming either renames both, and a part turned from the stand-in is planned in that group, so there is one plan.

## Motors and parts

- A motor dragged from **Standard parts** onto a joint mounts there, its shaft along the joint's axis; servos are motors too. **Mount** beside a suggested motor in the panel puts it in the same place. A joint has one motor, so another takes its place.
- Any other part dropped on a joint is moved by it and counts in its load. It is mated to the motor there or to the link that leads to the joint, and any part or motor with nothing yet to mate to, anywhere along the machine, is held where it is drawn until there is. Motors and envelopes standing on a joint stay on its ground side.
- A part already in the assembly goes to a joint the same way: drag it there. A motor dragged from one joint to another keeps its gear ratio and its wiring, and then drives the joint it is on. Anywhere but over another joint, dragging a mounted part tries the joint that moves it, as before, and one no joint moves stays put, anchored or not, with what is mated to it; Delete takes it off. An anchored part stays put until it is unanchored. With a layout drawn, the first part placed is not anchored by itself, since the layout says what is fixed. A part held by a mate made by hand moves as that mate lets it, and a stand-in's part stays on its stand-in.
- Mounted parts move with their point. Dragging a joint to test it moves the parts and not the drawing: the figures are still for the machine as drawn, and the joint stays where it was dragged when the drawing changes. A part left with nothing under it goes back to where it is drawn and is held there. A layout mate that is deleted stays off, and a part that is anchored or unanchored by hand stays so. Renaming a joint renames its mate.
- A motor or part that fills a node of the part tree stays part of its proposal, so **Undo accept** still takes it and its layout mates away. Accepted again, it stands on its joint as that is drawn by then, in place of any motor mounted there since.
- **Turn into part** starts a part from a stand-in: its outline as a dimensioned sketch, extruded to its thickness, printed PLA until another material is chosen. The part is linked to the stand-in. Lengthening a link moves the far end of the part's outline by the same amount and leaves the rest of the part as it was drawn; if that edit cannot be rebuilt, the part is left alone.
- A part updates where it is placed as it is edited. Library parts stay at the revision recorded when they were placed.

## What each joint needs

The panel gives each turning joint the torque it must hold, and each sliding joint the force, from the drawing as it is now. It is the same rough static estimate as [motor torque](motor-torque.md) makes for a mated joint, with these differences:

- A link without a part or a stated mass is weighed from its size as solid PLA, and the panel says which. An envelope without a part is weighed only when its mass is stated.
- A mass stated for a stand-in still counts after **Turn into part**, at the middle of the stand-in, and changing it still changes the torque. The part's own estimate never replaces it; only a measured weight entered for the part does, and the panel then says so. The stated mass is not recorded as the part's weight, so the assembly's weight and the Checks panel still use the part's own figure. Without a stated mass, the part's own weight counts.
- A cable pulls with its stated tension over frictionless pulleys. It is taken as drawn and with the load held level on the drawn side, and the worse of the two is used, so it can lower or raise a joint's torque. The joint is held both with the payload and without it, since a cable or counterweight set for the payload can be the worse load empty-handed. A slack cable changes nothing.
- The payload, cycle time and reach come from the design's requirements. The payload is held at the farthest point carried, or at a longer stated reach for the base joint.

A joint is not worked out, and says why, when nothing connects it to a fixed point, when it is held from both sides, or when nothing hangs from it.

A mounted motor is judged at its gear ratio (1:1 when dragged in, the suggested ratio when mounted from the list, and editable beside the joint; it is the same ratio as under **What it drives** in Standard parts) against the project's required safety factor. While something it carries has no mass it is **Not checked**, since the total is only a floor. Where none is mounted, or it is not known to hold, the panel lists library motors that would carry the joint. These figures are the layout's own: the motor check in the Checks panel still works from the joint a motor is told it drives.

## Not done here

- Cable analysis: stretch, friction, tension needed to keep a cable taut and the strength of the cable and its anchors.
- Closed loops of links, and dynamics.
- The motor torque of a screw or rack behind a sliding joint.

The stored form is described in the [document schema](document-schema.md#layout).
