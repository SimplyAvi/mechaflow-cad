# Hand assist

A hand assist helps a person whose fingers are stuck closed to open their hand. A constant-force spring on the back of the forearm pulls a tension cable back toward the elbow for each finger, and that holds the fingers open. The wearer closes the hand by gripping against the springs, and when they let go the springs open it again. Nothing is powered: there is no motor, no battery and no sensor. The cables run from a ring on each finger over the back of the hand and the back of the wrist to the springs, so nothing sits in the palm the hand grips with or under the wrist it rests on.

It covers the forearm, the wrist and the fingers only. A design for the forearm, the wrist or the hand offers no motor: the whole-arm features (links, motors, [wrist control](wrist-control.md)) are separate designs.

It is a design draft, not a medical device. A clinician must check fit, skin and joint movement before anyone wears it.

The [hand assist standard](hand-assist-standard.md) is the repeatable way to make one for a person: seven steps from their measurements to the exported parts, each saying what it decided and why, with the same design every time for the same inputs. This page is what it makes.

## Starting

Open **Measure arm** on an assembly with a measured arm and accept its [forearm cuff](measuring.md#forearm-cuff), opening along the palm side: the springs go on the cuff's back. A cuff that opens along the back offers **Open the cuff along the palm side** first. Under **Hand assist**, type the hand's two sizes, or take a sample arm's with one click:

- **Length**, from the wrist crease to the tip of the middle finger (120 to 260 mm).
- **Breadth**, across the knuckles of the four fingers (55 to 130 mm).

They are saved with the measured arm (`hand` in the [document schema](document-schema.md)). The hand's bones, their widths, where the thumb sits and how far a stuck finger curls are worked out from these two sizes, from average adult proportions (`src/measure/hand/handShape.ts`).

The hand and forearm are drawn lifelike, bones under a skin, by [the lifelike hand](lifelike-hand.md); "Show bones" makes the skin see-through.

**Propose hand assist** adds five proposals to review:

1. Finger rings.
2. Their linings.
3. The back-of-hand piece and its cable cover.
4. The back-of-hand lining.
5. The forearm piece and constant-force springs.

A lining can only be accepted after what it lines. The forearm piece takes the place of the cuff's shell. Once accepted, the hand assist shows on the see-through hand and the forearm in the 3D view.

## How it works

Each finger wears one ring, on its middle bone and three quarters of its length, with an eyelet on top that the cable is tied to.

From the middle ring the cable runs back, all of it on the back of the hand and arm:

- up over a **small pulley** at the tip of a **tine**, which stands out over the finger from the back-of-hand piece's cover, 13 mm above the middle ring's tie and nine tenths of the way out from the knuckle;
- back under the tine into a channel under the cover;
- up through a **bridge** at the wrist end of the back-of-hand piece, under a second small pulley;
- over the back of the wrist;
- through the end wall of its own slot in the spring housing on the back of the forearm piece, over a **pulley** that its spring's strip pulls toward the elbow, round it, and back out through a second hole in the end wall, where its end is spliced into an eye too wide to pull back through.

The tine gives the cable its leverage. Held up at the tine's tip, the cable pulls the middle ring nearly square to the finger, so it turns the knuckle with a lever of about 50 to 60 mm with the finger straight and 37 mm or more as it closes, on the median sample hand. A cable lying over the knuckle had 18 to 26 mm, and 12 to 16 mm where it wrapped the bent knuckle. The longer the lever, the lighter the spring that holds a stiff finger straight. As the finger closes, the cable lies over the middle knuckle on the middle ring lining's tongue.

The springs pull every cable back toward the elbow, so the fingers are held straight. Because the cable runs round the pulley and back, the coil travels half as far as the cable and pulls it with about half its force: the two legs share the pull, and the bearing passes 98% of the tension round it, from The Crosby Group's sheave efficiency table. The longer lever makes each finger pay out about a third more cable than a cable lying over the knuckle did, and without the pulley the coils would run past the forearm piece on three of the four sample hands. To close the hand the wearer pushes the fingers closed against the springs, which pays cable out and rolls each coil toward the wrist. Letting go, the springs take the cable back and open the fingers.

Each small pulley is a 683ZZ ball bearing (3 mm bore, 7 mm outside, 3 mm wide) on a 3 by 8 mm hardened dowel pin pressed through the printed cheeks either side of it: at the tine's tip the tine is a fork round it, and in the bridge a fork stands over the cable's hole. Each hole for a pin is a pin hole made for that dowel, as the Hole tool makes one, in both cheeks, so the pin's row in Checks reads the two cheeks it goes through. The load stated on the holes is the most both legs of the cable are allowed, about 2 kN, which does not change with the spring chosen, across the two planes either side of the pulley, so each row passes. The joint itself shows one plane, as the bought pulley between the cheeks has no hole, and the row says so. Rolling, each passes 98% of the tension round it, as the pulley at the spring does. That figure is from The Crosby Group's table for sheaves many times the rope's width; for a 7 mm pulley under a 2.8 mm cord it is not measured, and the small sample hand's skin at rest passes on it with 31.6 of 33 mmHg, about 1.4 mmHg to spare. Where the cable bends with no pulley under it, as on the tongues and into the channel, it slides, at a friction coefficient of 0.1. A cable that slid round the tine's tip and the bridge, as HS-4's did, lost so much of the spring's pull there that the small sample hand needed the strongest spring, which pressed its skin past the limits. The small pulleys are 7 mm across, two and a half times the cord's 2.8 mm; how fast the cord wears bent round so small a pulley is not counted, a known gap.

The wrist moves the cables too. Bending it down lengthens the path over its back and draws cable from the springs; raising it shortens the path. A relaxed hand's fingers also curl as the wrist rises, so the springs must hold them open there as well.

The bridge holds the cables off the back of the wrist. The cables cross it at the lowest height, up to 24 mm, that keeps every cable at least 2 mm above the back of the wrist as it bends down 30°, and no lower than the walls round their holes need, 6.6 mm. For a median hand they cross at 7.5 mm. Over each cable a fork on the bridge stands about 5.6 mm taller than that, to hold a small pulley: 13.1 mm on a median hand, the figure the standard's step and the wrist check give. The forks stand too close together for an 8 mm pin to go in from the side, so each pin goes in with its pulley from the wrist end, set over to one side along a slot in that cheek, and is then pressed across into the other cheek. The slot is closed toward the hand, the way the cable pulls the pulley.

The spring housing starts up to 30 mm into the forearm piece from its wrist end and runs toward the elbow, so each coil's travel stays on the piece. Each finger has a flat lane, as wide as its pulley with the cable over both sides and as tall as the pulley on its plate. A lane's floor follows the shell, raised by the least number of millimetres, from 3 to 9, that keeps every cable above the middle of the back of the wrist with the wrist bent down 60°; raising it costs height under a coat sleeve. The coils do not move: they sit fixed in pockets at the lanes' ends, two staggered rows, and a printed lid wraps over the lanes and the four pockets, the whole length of the housing.

Each cable is the library's HMPE cable (`cable-amsteel-blue-7-64`). The **Back-of-hand piece** proposal gives each finger's cut length, including 40 mm at each end for the splices.

## The pieces

| Piece | What it is | Material |
| --- | --- | --- |
| Finger rings | A middle ring on each finger, with the eyelet its cable is tied to, and a thumb ring to hold the thumb out of the way, strapped over the back of the web between the thumb and the index finger to the back-of-hand piece's edge above the thumb's side. They print standing on end, with no support. | The cuff shell's |
| Ring linings | A soft sleeve in every ring. A lip at the knuckle end stops it against the ring, and a bead at the other end snaps past the ring's edge. A middle ring's lining runs on over the middle knuckle as a tongue, so the cable never lies on skin. They print standing on the bead with no support: the lip's underside is a cone the ring's edge seats on, and the tongue rises from the lip no flatter than that cone. | TPU, as the cuff liner |
| Back-of-hand piece | A shell over the back of the hand and round its little-finger edge, ending at the knuckles and stopping short of the palm. It carries the cable channel and, at its wrist end, the bridge, with a fork over each cable's hole for a small pulley and a pin hole through both cheeks, slotted in one so the pin goes in from the wrist end. Like the forearm piece, it needs support where the printing check marks overhangs. | The cuff shell's |
| Cable cover | Snaps over the channel after the cables are laid in, so a cable can be replaced. A tine stands out over each finger from its knuckle end, its tip a fork round a small pulley, with a hole through both cheeks for the pulley's pin. It prints standing on its wrist end with no support: no face that looks down leans more than 40° from upright, and over each pin hole a roof comes to a point up the build. | The cuff shell's |
| Back-of-hand lining | A soft lining under the shell, held by hook-and-loop dots. It prints with no support. | TPU |
| Forearm piece | The cuff's shell and the spring housing on its back, printed as one part. The housing has a flat lane along the back for each finger's pulley, a pocket for its coil at the lane's elbow end, and two holes in the lane's end wall at the wrist end: the cable comes in through the upper one and goes out through the lower one, where its spliced eye holds it. It prints lying down with the opening up; the housing then needs support where the printing check marks overhangs. The cuff's soft liner stays separate so it comes out to wash. | The cuff shell's |
| Pulley carriers | One per finger: a flat plate that slides along the lane, with a peg the pulley's bearing presses onto; the spring's strip clips to its elbow end. It prints lying flat. | The cuff shell's |
| Coil lid | One part that wraps over the four lanes and the coil pockets and snaps onto the housing once the coils are in. | The cuff shell's |
| Pulley bearings | One per finger, a 683ZZ ball bearing from the library (3 mm bore, 7 mm outside), whose outer ring the cable runs round. | Bought |
| Small pulleys | Two per finger, at its tine's tip and in the bridge: a 683ZZ ball bearing from the library (3 mm bore, 7 mm outside, 3 mm wide), whose outer ring the cable runs round. | Bought |
| Small pulleys' pins | One per small pulley, a 3 by 8 mm hardened dowel pin from the library, pressed through the printed cheeks either side. | Bought |
| Constant-force springs | One per finger, from the library (McMaster-Carr 1845N1, N2 or N4: 0.89, 1.78 or 3.56 N). Each coil sits fixed in its pocket, its strip running along the lane's floor to the pulley's carrier. A worn one is changed with the lid off. | Bought |

Every lining is its own part, and its thickness is in the fit: a ring is made round its lining, with 0.3 mm of ease so the lining slides in.

## Linings

Every lining comes out:

- a finger ring's lining pushes out from the bead end;
- the back-of-hand lining peels off its hook-and-loop dots;
- the cuff's liner lifts out through the cuff's opening.

Washing:

- Wash them by hand in warm water with mild soap after each day's wear.
- Rinse well and let them dry fully before wearing them again.
- Keep a second set to wear while one dries.

TPU takes sweat and soap and dries quickly.

Replace a lining that cracks, stays smelly after washing, loses its snap or leaves the skin red. With daily wear, plan on about every 3 months. This is a starting guide, not a clinical figure.

Replacing one is cheap:

- All five ring linings together are a few grams of TPU, which the **Finger ring linings** proposal gives. That is a few cents at a typical $20 to $30 a kilogram of filament.
- The back-of-hand lining is well under a dollar.

So a worn lining can simply be reprinted rather than washed again.

## Checks

The section shows each figure with a plain pass or fail and where its limit comes from:

| Check | Passes when |
| --- | --- |
| Springs open the hand | Each spring opens its finger by itself, from the wrist bent down 30° to raised as far as given (20° unless changed), counting the friction where the cable bends and the relaxed wrist's own pull on the fingers. It says the cable's lever over the knuckle, with the finger straight and the least as it closes. |
| Effort to close the hand | Closing the hand against the springs takes no more than the wearer's grip at a middle ring (3 N unless changed). The wearer holds that for as long as the hand stays closed. |
| Cable strength | The worst tension, while the wearer closes the hand, is within the cable's breaking load, less its splices and a safety factor. |
| Skin under the middle rings and the middle knuckles' tongues | The pressure while the wearer holds the hand closed against the springs is within 50 mmHg, the limit for an orthosis worn under 8 hours. |
| Skin under the hand piece | The press of the back-of-hand piece is within 33 mmHg at rest and within 50 mmHg while the hand is held closed. |
| Pull on a finger at rest | The spring pulls a finger with at most 200 g (1.96 N), the most for a steady pull: it pulls all the time the assist is worn. |
| Skin at rest | The springs press the skin under a middle ring with at most 33 mmHg, the limit for all-day wear. |
| Joints stay in their range | A stuck hand's closed pose and the wrist raise given are inside MyoHand's joint ranges (the finger middle joint widened to 100° and the wrist to 70° up, from the American Academy of Orthopaedic Surgeons' joint motion chart; MyoHand's own wrist stops at 45°, past which the wrist's pull is held at its 45° figure). |
| Nothing passes through the skin | Over every pose from the wrist bent down 30° to raised, no cable lies more than 0.5 mm inside the lifelike skin of a finger. The check measures the cable; the ring linings and the back-of-hand lining are made to the skin and held to it by `fit.test.ts`. The cup and the table are checked in the cup grab. |
| Cables clear the back of the wrist | From the wrist bent down 30° to raised, every cable runs at least 2 mm above the back of the wrist. |
| Nothing in the palm or under the wrist | The back-of-hand piece stays above the palm's edges, and the channel the cables cross the hand in lies inside it. Every cable along its whole run, every small pulley and its pin, the channel's cover, the bridge, the spring housing, each spring and the pulley it pulls stay above the middle of what they lie over (the finger, the hand, the wrist or the forearm), from the wrist bent down 60° to raised 70° with the fingers straight, half closed and closed. The thumb strap never runs under the palm. |
| Spring travel | Each coil's travel fits its strip, and the spring lasts its rated 13,000 cycles. The section shows how many months that is at the grasps a day given (100 unless changed). |

The pressure and finger-pull limits come from Brand and Hollister, *Clinical Mechanics of the Hand*, 3rd ed., 1999, as quoted by Punsola-Izard et al., [J Clin Med 2023;12(8):2855](https://doi.org/10.3390/jcm12082855).

A failing check says by how much, and what would change it: a lighter spring that still opens the hand, or, when there is none, that a clinician should judge whether it can be worn.

### The wrist's own pull on the fingers

A relaxed hand's fingers curl as the wrist rises, because the finger tendons run over it. Raising a relaxed MyoHand's wrist 40° curls the middle finger's knuckle 12° and its middle joint 14° beyond where they rest with the wrist level. The springs have to beat that on top of the stuck finger's stiffness.

`src/measure/hand/myoPull.json` is a table of that pull for each finger and wrist angle, read from MyoHand with muscles relaxed (`scripts/hand-assets/passive-pull.py`, MuJoCo 4.2.0, run once; the app does not load MuJoCo). `src/measure/hand/wristPull.ts` looks it up as the torque on a finger's knuckle and middle joint, scaled to the hand's size, and the design turns it into the tension the cable must add over its lever about each joint. It is up to about 0.07 N on the middle finger at a 20° raise and next to nothing on the others, and is added wherever the springs must hold the hand open. It comes from a healthy hand: a stuck-closed hand pulls harder, which this does not count.

A finger's stiffness at its knuckle is a setting: the torque that holds the stuck finger's knuckle straight with the wrist level. It starts at 0.03 N·m, a relaxed stroke hand's (Binder-Markey, Murray and Dewald, [Front Neurol 2021;12:687624](https://doi.org/10.3389/fneur.2021.687624), figure 3A, read from the figure: about 10 to 15 N·cm at the four knuckles together, split evenly), to be measured on the person: the stuck finger's own, since the wrist's own pull is added from the table. The design turns it into the pull the cable must give at every pose, over the cable's lever about the knuckle there. A finger is taken to start opening at half of it. The wearer's grip at a middle ring is a setting too (3 N unless changed), to be measured with a spring scale hooked under the middle ring as the finger closes. Both are shown and typed in the project's [units](units.md): N·m and N, or lbf·in and lbf in US customary, in the arm panel and in the hand assist proposal's values and edit form alike. A proposal saved before [document version](document-schema.md) 2.54 names N·m and N in its labels and shows its figures in them until it is edited or proposed again. The design keeps them in N·m and N, so a figure left as it was, or edited and put back as it was shown, moves no number and no design code. The checks give a typed figure back as it was typed, 1 lbf as 1 lbf, where rounding it in newtons first would read 0.989 lbf. In US customary each field's range is shown to three figures, and a figure typed as one end of it is taken as that end.

The spring is chosen by the design unless one is picked: the lightest of the three that opens the hand, which is the easiest to close and the gentlest at rest. When none opens it, the strongest is used and the checks say what follows. Each spring is named by its pull in the project's [units](units.md), 0.89, 1.78 or 3.56 N, or 0.2, 0.4 or 0.8 lbf in US customary, in the arm panel's list and in the hand assist proposal's value and edit form alike. The proposal keeps the one picked under its name in newtons, so a change of units never changes the spring.

## When the hand is too stiff for the springs

If no spring in the library opens the hand, **Springs open the hand** fails and says how far short the strongest falls, for example a severely spastic finger, about 0.55 N·m at the knuckle (Shi et al., [Front Bioeng Biotechnol 2020;8:592637](https://doi.org/10.3389/fbioe.2020.592637)). The springs pull all the time, so the strongest also fails the pull on a finger and the skin checks. If the wearer's grip cannot close the hand against the springs, **Effort to close the hand** fails.

The figures stay on show so the gap is plain, for a clinician to judge what follows. Nothing powered is offered in its place: the hand assist never adds a motor, a sensor or [wrist control](wrist-control.md).

## The sample hands

`src/measure/hand/handAssist.sample.test.ts` measures three sample arms from their photos, gives them the cuff and the hand assist, builds every part in the kernel, and plays the cup grab:

| Hand | Size | At the starting settings | What fixes it |
| --- | --- | --- | --- |
| `arm-01` | small | All checks pass: 1.78 N springs with about 0.04 N to spare, up to 0.73 N to close the hand, 0.81 N on a finger at rest, up to 49 mmHg on the skin while closed and 32 mmHg at rest, springs lasting about 4 months. | Nothing. |
| `arm-12` | median | All checks pass: 1.78 N springs with about 0.15 N to spare, up to 0.81 N to close the hand, 0.81 N on a finger at rest, up to 33 mmHg on the skin while closed and 21 mmHg at rest, springs lasting about 4 months. | Nothing. |
| `arm-24` | large | All checks pass. | Nothing. |

A severely spastic finger, 0.55 N·m at the knuckle, fails **Springs open the hand** on any of them.

## The cup grab

**Play the cup grab** plays a simulated person wearing the hand assist on their forearm and hand. There is no upper arm and no torso. The bar over the view names each step, shows that nothing is powered, and can pause, replay or jump to a step. With reduced motion turned on in the system, it waits at its start and only its slider and steps move it, as **Preview motion** does:

1. **Worn:** the person wearing it, its pieces named (the forearm piece, the constant-force springs, the cables, the finger rings and their linings, and the thumb strap). The names are on the back of the arm, where the pieces are: turned to the palm side, the view leaves out the names it would show through the arm.
2. **Reach:** the springs hold the fingers open as the wrist rises and the arm moves past the cup and onto it.
3. **Grip:** the wearer pushes the fingers closed against the springs until they meet the cup; the cables pay out and the carriers move toward the elbow, drawing strip off the coils.
4. **Lift:** the wearer keeps gripping, and the fingers hold the cup as the arm lifts it.
5. **Let go:** the cup goes back down, the wearer relaxes the grip, and the springs pull the cables back and open the fingers.
6. **Linings:** off the hand, the ring linings and the back-of-hand lining come out and go back in.

Each pulley's carrier moves along its lane by half the cable its finger and the wrist pay out, drawing the strip off its fixed coil. The cup is placed so that nothing passes through it on the way. As the wearer grips, each finger closes until a bone would meet the cup and stays there, so no bone passes through the cup or the table at any moment.

The play moves pieces only. It draws no forces on the skin and saves nothing.

## Updating

The section says when the hand, the cuff or a figure has changed since the hand assist was made. **Update hand assist** then remakes, in one step, what changed:

- A remade part keeps its component.
- A spring housing and end cap from an earlier standard, which sat on the cuff's shell, are taken out: the forearm piece holds the springs now.
- Springs made to HS-3 turned on axles: each axle is taken out, and a carrier and a pulley bearing are added for each coil.
- A back-of-hand piece made to HS-4 turned its cables in an eyelet at each tine's tip and a hole in the bridge: its cover and shell are remade with the small pulleys' forks and pockets, and a small pulley and its pin are added at each tine and in the bridge. Its middle rings and their linings are remade longer.
- A piece whose part is unchanged but whose place moved, as when the hand's sizes change, is moved.
- A part edited by hand is kept unless replacing it is confirmed.

## Code

| What | Where |
| --- | --- |
| The hand from its two sizes, posed | `src/measure/hand/handShape.ts` |
| Where every ring, tine, small pulley, the bridge, the spring housing and each coil's carrier and pulley go, each cable's path and its lever over the knuckles | `src/measure/hand/device.ts` |
| The cable tables, figures and checks | `src/measure/hand/assist.ts` |
| The relaxed wrist's pull on the fingers, and the skin clearance | `src/measure/hand/wristPull.ts`, `src/measure/hand/myoPull.json` and `src/measure/hand/skin.ts` |
| Where the lifelike skin is under each piece | `src/measure/hand/fit.ts`, from `src/measure/hand/skinSections.json` |
| The parts, the proposals and updating | `src/measure/hand/parts.ts` |
| The cup grab's steps | `src/measure/hand/sim.ts` |
| What the 3D view draws | `src/measure/hand/view.ts` and `src/measure/hand/HandLayer.ts` |
| The panel section and the play bar | `src/measure/hand/HandAssistSection.tsx` and `src/measure/hand/HandAssistBar.tsx`; the wearer's figure fields, shared with the standards' steps, in `src/measure/hand/wearerFigures.ts` |
| Tests | `src/measure/hand/hand.test.ts`, `src/measure/hand/handAssist.sample.test.ts`, `src/measure/hand/fit.test.ts` and `src/measure/hand/HandAssistSection.test.tsx` |

## Fitted to the lifelike skin

The pieces are made to the lifelike hand's skin, not to an assumed oval (`src/measure/hand/fit.ts`). `scripts/hand-assets/sections.mjs` cuts the base mesh across each finger bone at 21 places and across the palm every 4 mm, and `skinSections.json` keeps each cut as the skin's distance from the bone's axis in 24 directions (36 across the palm). `fit.ts` scales those cuts to the measured hand the way the skin itself is scaled, so a piece sized from them lies on the skin drawn.

- **Rings.** A ring's bore is the smallest circle about its bone that holds the skin along the ring, plus the lining and its ease. A finger wider than it is deep, or bulging over a joint, sets it by its widest. The earlier standard used the mean of the finger's width and depth, which let the skin pass 3 to 5 mm into a lining on the three sample hands (`fit.test.ts` fails with it).
- **Back-of-hand piece and its lining.** Its oval is as wide and deep as the skin along the piece, measured in the piece's own turned frame, and grows by however far a corner of the skin stands past it. The skin of the hand is no longer drawn squeezed onto the oval, except on the thumb's side of the palm.
- **Cable over the middle knuckle.** The cable bends round the middle knuckle at the skin's height over its centre plus the tongue, read from the same cuts, where it was a share of the palm's assumed depth.

The middle rings overlap their neighbours by about 7 mm from half closed to closed, a known gap. Not changed: the joints' places (the hand model's shares of its length and breadth), the wrist's axis and the middle rings' places along their bones. The check that the skin stays out of the linings runs against the skin posed by the view's own skinning, through the wrist and the fingers of the cup grab (`fit.test.ts`), counting every vertex a ring's bone moves most when the finger is straight, and only vertices it moves by at least 90% where the finger bends. Skin beside a ring's joint end can still press up to 1.2 mm in from a quarter closed, a known gap. Nearer a joint the skin is blended with the next bone's and gathers when the joint bends, and no ring spans that.
