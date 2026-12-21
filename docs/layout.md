# Layout

A layout is a machine drawn before its parts are: links as lines, joints as points and envelopes as boxes, all sized in the document's units. It belongs to an assembly, sits beside the assembly's parts and is never required. Any number of joints and motors can be drawn, moved and taken away at any time, and every change undoes.

**Lay out a machine** on the start screen opens a new assembly with the Layout panel open, the Link tool in hand and the view from the front. In any other assembly, **Layout** on the Assembly tab opens the panel.

## Starters

A starter is a machine already drawn, to change as you like. The industrial arm is the first: a fixed bay for the electronics, and a column that turns, pitches at the shoulder, elbow and wrist and carries a gripper envelope. It chooses no motors, so how many there are, and where, is the designer's to decide, as is every joint: points, links and envelopes are moved, renamed, added and deleted like any others, at any time, and every step undoes.

- **Drag** its card from the **Starters** section of the Layout panel into the view. It is shown, with what each joint needs, as it is carried, and lands where it is dropped on the floor.
- **Add** takes it in hand without dragging: click the floor where it goes, or move it with the arrow keys (10 mm, 1 mm with Shift) and press Enter or **Place**. Escape or **Cancel** lets it go.
- **Use a starter** on the start screen, then **Industrial pick-and-place**, opens a design with its requirements, its proposed part plan and this drawing already in it. One Undo takes the drawing back.

A starter is sized to the design's reach requirement, or drawn for 800 mm; the electronics bay keeps its size and its place on the floor beside the base. An edit or another command puts a starter in hand away. A second one stands clear of the first. Its links and envelopes stand for the matching groups of the part plan where the design has one. Starters are data: the `starter` of a template in `data/system-templates.json`, read by `src/precision/systemTemplates.ts`.

## Drawing

| Tool | What a click does |
| --- | --- |
| Select | Picks a point, link, envelope or cable. |
| Link | Starts a link, then ends it; further clicks carry the chain on. Where links meet end to end a turning joint is placed, whichever way they are drawn. The first point of a drawing is fixed to the ground. |
| Envelope | Stands a box, for a motor bay, a battery, a payload or anything else that takes up room. |
| Cable | Picks the points a cable runs through, in order. Enter or **Finish cable** ends it; the first and last points are its [anchors and the middle ones its pulleys](#tension-cables). The panel lists the points to pick by keyboard. |

With any tool a point is dragged to reshape the machine, and the reach and torques follow while it moves. The machine's reach, stretched out, heads the list of joints whatever is selected. Escape steps back one thing: the drawing in progress, then the tool, then the selection. Picking a mate, setting a range or placing a part takes the pointer until it is done; choosing a layout tool ends any of them.

The panel does the same by keyboard: **Add a link**, **Add anchor point**, and fields for every point's name, position, joint (rigid, or turning or sliding on X, Y or Z) and fixing, every stand-in's size and mass, and every [cable's](#tension-cables) tension, material, pulleys and anchors. A link's length changes about its end nearer the ground. The stand-ins list is the plan of the machine and can be reordered.

In a design with a [part tree](document-schema.md#system-tree), its groups are listed there too until they are drawn. **Draw** adds a link that stands for the group and takes its name, and **Group in the part plan** gives a group to a stand-in already drawn. Renaming either renames both, and a part turned from the stand-in is planned in that group, so there is one plan.

## Motors and parts

- A motor dragged from **Standard parts** onto a joint mounts there, its shaft along the joint's axis; servos are motors too. **Mount** beside a suggested motor in the panel puts it in the same place. A joint has one motor, so another takes its place.
- Any other part dropped on a joint is moved by it and counts in its load. It is mated to the motor there or to the link that leads to the joint, and any part or motor with nothing yet to mate to, anywhere along the machine, is held where it is drawn until there is. Motors and envelopes standing on a joint stay on its ground side.
- A part already in the assembly goes to a joint the same way: drag it there. A motor dragged from one joint to another keeps its gear ratio and its wiring, and then drives the joint it is on. Anywhere but over another joint, dragging a mounted part tries the joint that moves it, as before, and one no joint moves stays put, anchored or not, with what is mated to it; Delete takes it off. An anchored part stays put until it is unanchored. With a layout drawn, the first part placed is not anchored by itself, since the layout says what is fixed. A part held by a mate made by hand moves as that mate lets it, and a stand-in's part stays on its stand-in.
- Mounted parts move with their point. Dragging a joint to test it moves the parts and not the drawing: the figures are still for the machine as drawn, with every mate made by hand at its zero or the nearest value its limits allow, and the joint stays where it was dragged when the drawing changes. A part left with nothing under it goes back to where it is drawn and is held there. Unticking **Fixed to the ground** leaves the joints already made as they are, with their limits and drive, though nothing is worked out for them until a point is fixed again. A layout mate that is deleted stays off, and a part that is anchored or unanchored by hand stays so. Renaming a joint renames its mate.
- A motor or part that fills a node of the part tree stays part of its proposal, so **Undo accept** still takes it and its layout mates away. Accepted again, it stands on its joint as that is drawn by then, in place of any motor mounted there since.
- **Turn into part** starts a part from a stand-in: its outline as a dimensioned sketch, extruded to its thickness, in the material set for the link (printed PLA by default) until another is chosen on the part. The part is linked to the stand-in. Lengthening a link moves the far end of the part's outline by the same amount and leaves the rest of the part as it was drawn; if that edit cannot be rebuilt, the part is left alone.
- A part updates where it is placed as it is edited. Library parts stay at the revision recorded when they were placed.

## What each joint needs

The panel gives each turning joint the torque it must hold, and each sliding joint the force, from the drawing as it is now. It is the same rough static estimate as [motor torque](motor-torque.md) makes for a mated joint, with these differences:

- A link without a part or a stated mass is weighed from its size as solid PLA, or as the [hollow tube](#hollow-links) and the material set for it, and the panel says which. An envelope without a part is weighed only when its mass is stated.
- A mass stated for a stand-in still counts after **Turn into part**, at the middle of the stand-in, and changing it still changes the torque. The part's own estimate never replaces it; only a measured weight entered for the part does, and the panel then says so. The stated mass is not recorded as the part's weight, so the assembly's weight still uses the part's own figure. Without a stated mass, the part's own weight counts.
- [Tension cables](#tension-cables) across a joint pull on what it carries. Each is taken as drawn and with the load held level on the drawn side, with friction either way, and the worst is used, so a cable can lower or raise a joint's torque. The joint is held both with the payload and without it, since a cable or counterweight set for the payload can be the worse load empty-handed. A slack cable changes nothing.
- A turning mate made by hand at a joint, on its axis and either at its point or on something standing there, such as its motor, adds what it turns and everything that hangs from that. A part only fastened to the motor does not turn and is not counted.
- A slider or planar mate is taken at the [worst place of its travel](motor-torque.md#slides-the-worst-of-their-travel), not where it has been dragged to, and every arm is also worked out [lifting for a person](motor-torque.md#lifting-for-a-person).
- The angle range, limits and turning speed are those of the mate the mounted motor drives when that mate is at this joint, otherwise those of the joint's own mate.
- The payload, cycle time and reach come from the design's requirements. The payload is held at the [grasp point](gripper.md) where the part that holds it stands on the layout, and then only by the joints that carry that part; otherwise at the farthest point carried. A longer stated reach is used for the base joint.

A joint is not worked out, and says why, when nothing connects it to a fixed point, when it is held from both sides, or when nothing hangs from it.

A mounted motor is judged at its gear ratio (1:1 when dragged in, the suggested ratio when mounted from the list, and editable beside the joint; it is the same ratio as under **What it drives** in Standard parts) against the project's required safety factor. While something it carries has no mass it is **Not checked**, since the total is only a floor. Where none is mounted, or it is not known to hold, the panel lists library motors that would carry the joint. The [motor check](motor-torque.md), in the Checks panel and under **What it drives**, asks the same of a joint of the layout, from these figures. A motor mounted on a joint with nothing mated there yet shows them as **Not checked**, since there is no joint to record it against.

## Hollow links

A link is a solid bar of its width and thickness until its **Section** is set to **Tube**: a round tube, given by its outside diameter and a wall, with a wall of half the diameter being a solid rod. **Made of** chooses its material from the material table; without one it is printed PLA. A tube is weighed as its section, length and material's density, in place of the bar, so the joints beyond it and the [lifting figures](motor-torque.md#lifting-for-a-person) carry the lighter link. A mass stated for the link still counts instead, as for any stand-in. The bar's width and thickness are kept, so setting the Section back to **Bar** gives the same bar again. A tube is bought as stock, so it has no printed part to turn into, and a link that already has a part keeps its section and material: the part's own material is what counts, and the panel shows it.

**Strength.** A tube is checked as a beam held at the end nearer the ground. The bending moment there is the one the joint at that end has to hold, worked out the same way (the design's own case or a person lifting, whichever is more, with the [tension cables](#tension-cables) counted), about the horizontal axis square to the link. The stress is that moment over the tube's section modulus. It passes when the stress times the project's safety factor is no more than the yield strength of the material, or its tensile strength where the table has no yield figure. A material with no strength figure is not judged. The result is shown under the link and as a row in [Checks](checks.md). Only bending is counted: the pull of a cable along the link, twisting, buckling and the joints or fittings at its ends are not, and a link that stands upright, where weight loads it in line, is not worked out. It is a screening estimate: a tube from a maker with no published strength still needs a test.

**Lightest wall.** For a tube, **Lightest wall** finds the thinnest wall, in tenths of a millimetre and no thinner than 0.5 mm, at the same outside diameter and material, that still passes at the project's safety factor, with the link's own weight at each wall counted. It says what the tube then weighs against now, and **Use** sets it. Where the joints count a stated mass or a part instead of the tube, it says the saving does not change the machine's weight. It says so when not even a solid rod holds, and when the wall now is too thin it shows the heavier wall that holds. A wall at the 0.5 mm floor means the load is not what limits it, and that denting is not checked. The same search for a [cuff shell](measuring.md#shell-strength) is in the Measure panel.

## Tension cables

A cable is a tendon, or tension wire: it starts at one point, runs over the points between and is anchored at the last. There can be any number of them, so a joint can be held or driven by cables with a smaller motor, or none. Select one to set it up.

**What it is made of.** Choose one under **Cable**, or under **Tension cables** in [Standard parts](standard-parts.md#tension-cables) with **Use this cable**; the diameter, breaking strength and construction are copied into the drawing with the library version. Either figure can be typed over, or a cable of your own described, and the panel says whether each figure is from its cited source or as you entered it.

**What it runs over.** Each middle point is a ball-bearing pulley unless set to a bushed pulley or a fixed guide. A pulley with no diameter is a point; with one, the cable runs tangent to its rim, and **Pass the other side of this pulley** takes it round the other way. A pulley on a turning joint turns on the joint's axis. The wrap angle of each is read from the drawing, and the view draws the cable and its pulleys that way. Anchors and pulleys can each state what they hold.

**Tension and friction.** The stated tension is at the first point. A ball-bearing pulley passes on 98% of it and a bushed one 96% (The Crosby Group's sheave efficiencies); a fixed guide passes on e^(-μθ) over the wrap angle θ, with μ 0.1 for HMPE braid on steel (Samson) and 0.4 for other cable (nylon on steel, dry, Engineering ToolBox). Every one of these can be typed over. Friction acts either way, depending on which end is driving, so the highest and lowest tension along the cable are both taken.

**Loads.** Each anchor carries the tension of its run, and each pulley the vector sum of the runs on both sides. A cable that comes back to a point adds its visits, and where several cables share a point their forces are added, with friction acting whichever way is worse in each.

**Strength.** The highest tension times the design factor is compared with what the cable holds at its end fittings. Both default to Wescon Controls' figures for push-pull and tension cables: a design factor of 5, and fittings that hold 80% of the breaking strength. The project's safety factor is used instead where it is higher. A steel rope's pulleys are compared with the diameters Wescon gives for its construction (7×7: at least 28 times the cable, 42 recommended; 7×19: 18 and 24); no figure is applied to HMPE braid or other cable. Where the diameter of a steel rope or of its pulley is not given, the result says that the size is not checked. A rated load stated for an anchor or pulley is compared, at the project's safety factor, with this cable's load there or that of all the cables on it, whichever is more. Where several cables state one for the same point, the lowest is used for all of them. The result shows on the cable, and as a row in [Checks](checks.md) whose **Show me** selects it.

**Joints.** Each joint a cable crosses gets the torque or force it needs with the cable counted, both here and in the motor check. For a turning joint the panel also gives the tension that would hold it with no motor in the pose it is drawn in (with any slide beyond it at its worst place), carrying its payload or, where a person [lifting](motor-torque.md#lifting-for-a-person) asks more, 25 lb and the person's arm, taken at its first point with the other cables as stated, with a button to set it, rounded up to the figure shown; it says so when a cable pulls the wrong way for that. This is for that one pose and load, not a worst case: in any other pose, or without that load, the motor makes up the difference, and the joint's torque above still covers the worst pose. While something the joint carries has no mass, the panel and the check name it and say that only what has been weighed is counted. No such figure is given for a sliding joint or one that turns about a vertical axis.

### Winding a cable

A cable can be wound by the motor of a turning joint, on a drum at its first point, so that its tension follows the load instead of being one stated figure. Under **Wound by a motor** in the cable's panel, choose the joint whose motor winds it and the drum's diameter (50 mm to start). A joint winds one cable; choosing it for another lets the first go. It is let go too when the joint stops turning.

- **The tension is what holds the load.** For each thing lifted (the design's own parts and payload, a person lifting 25 lb, and 20 lb) and for what is held with an empty hand and with the load, the tension at the drum is the one that holds the joint it is wound for, in the worst pose, with the other cables across it, friction acting the worse way, and the lever of the cable about the joint. The panel gives it for the case that governs, and the most the motor pulls speeding the move up. That is the tension the cable's strength is judged at, in the cable's panel and in [Checks](checks.md); a stated tension is not used.
- **At its own joint the cable is the motor, not a pull on it.** The joint's torque is worked out without the cable, and its motor is judged through the stage from drum to joint: the lever of the cable about the joint over the drum's radius (a 100 mm pulley on a 50 mm drum is 2:1), and the share of the tension that gets through the pulleys between them (98% for each ball-bearing pulley). A gearbox recorded for the motor comes before that stage, and the joint turns the slower by it. The check says so, and goes out of date if the stage changes.
- **At every other joint it crosses it is a pull** with the tension it holds for that load, so an elbow cable over the shoulder pulley takes torque off the shoulder motor, with the same load in each. Two motors can wind two cables that cross each other's joints: the tensions are worked out round again until they agree.
- **The motor that winds it stands at the drum.** Mounted on the joint it winds, as the motor check asks, its mass is not carried by the joints the cable crosses on its way from the drum: for the study's arm the shoulder motor's 48.9 N·m leaves out the elbow motor. It still counts in what the machine weighs.
- **A cable that pulls the way gravity does** at its own joint cannot hold it; its motor fails and the panel says so.
- **Which side of a pulley the cable passes** decides whether it lifts a joint or loads it. Where a wound cable passes a pulley that turns with a joint, the other side is tried, and when it would change what the joint needs, or let the cable hold a joint it cannot from where it is, the panel and [Checks](checks.md) say which side it passes now, what the joint needs each way, and **Pass over** or **Pass under** sets it. For the study's arm, the elbow cable passing over the shoulder pulley leaves the shoulder motor 48.9 N·m of the 91 N·m the joint needs, and passing under it asks 137 N·m.

Winding is worked out for the pose it is drawn in and the worst level pose, as everything here is; the cable's own length, the drum filling and any motor limit on the cable's speed are not.

## Not done here

- Cable stretch, sag, wear, fatigue and shock loads, how a drum fills or the cable lengthens as it winds, springs, and the length to buy or a parts list line for it. A cable is not checked against the parts it passes through.
- Closed loops of links, and dynamics.
- The motor torque of a screw or rack behind a sliding joint.

The stored form is described in the [document schema](document-schema.md#layout).
