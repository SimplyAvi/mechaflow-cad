# Hand assist

A hand assist helps a person whose fingers are stuck closed to open their hand. A constant-force spring on the back of the forearm pulls a tension cable back toward the elbow for each finger, and that holds the fingers open. The wearer closes the hand by gripping against the springs, and when they let go the springs open it again. Nothing is powered: there is no motor, no battery and no sensor. The cables run from a ring on each finger over the back of the hand and the back of the wrist to the springs, so nothing crosses the palm the hand grips with.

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

Each finger wears two rings:

- **First ring:** on the first bone, with an eyelet the cable runs through.
- **Middle ring:** on the middle bone. The cable is tied to it.

From the middle ring the cable runs back, all of it on the back of the hand and arm:

- through the first ring's eyelet and over the knuckles, on the linings' tongues;
- into a channel under the back-of-hand piece's cover;
- up through a **bridge** at the wrist end of the back-of-hand piece;
- over the back of the wrist;
- into its own slot in the spring housing on the back of the forearm piece, where it is tied to the axle its spring's coil turns on.

The springs pull every cable back toward the elbow, so the fingers are held straight. To close the hand the wearer pushes the fingers closed against the springs, which pays cable out and rolls each coil toward the wrist. Letting go, the springs take the cable back and open the fingers.

The wrist moves the cables too. Bending it down lengthens the path over its back and draws cable from the springs; raising it shortens the path. A relaxed hand's fingers also curl as the wrist rises, so the springs must hold them open there as well.

The bridge holds the cables off the back of the wrist. The design picks the lowest bridge, up to 24 mm, that keeps every cable at least 2 mm above the back of the wrist as it bends down 30°. For a median hand that is about 11 mm.

The spring housing starts up to 30 mm into the forearm piece from its wrist end and runs toward the elbow, so each coil's travel stays on the piece.

Each cable is the library's HMPE cable (`cable-amsteel-blue-7-64`). The **Back-of-hand piece** proposal gives each finger's cut length, including 40 mm at each end for the splices.

## The pieces

| Piece | What it is | Material |
| --- | --- | --- |
| Finger rings | A first and a middle ring on each finger, and a thumb ring strapped to the back-of-hand piece to hold the thumb out of the way. They print standing on end, with no support. | The cuff shell's |
| Ring linings | A soft sleeve in every ring. A lip at the knuckle end stops it against the ring, and a bead at the other end snaps past the ring's edge. A middle ring's lining runs on over the middle knuckle as a tongue, so the cable never lies on skin. They print standing on the bead with no support: the lip's underside is a cone the ring's edge seats on, and the tongue rises from the lip no flatter than that cone. | TPU, as the cuff liner |
| Back-of-hand piece | A shell over the back of the hand and round its little-finger edge, ending at the knuckles and stopping short of the palm. It carries the cable channel and, at its wrist end, the bridge. Like the forearm piece, it needs support where the printing check marks overhangs. | The cuff shell's |
| Cable cover | Snaps over the channel after the cables are laid in, so a cable can be replaced. | The cuff shell's |
| Back-of-hand lining | A soft lining under the shell, held by hook-and-loop dots, with a tongue over each knuckle that the cable lies on. It needs support where the printing check marks overhangs. | TPU |
| Forearm piece | The cuff's shell and the spring housing on its back, printed as one part. The housing has a slot along the back for each finger's coil, and the cable comes in through a hole in the slot's end wall at the wrist end. It prints lying down with the opening up; the housing then needs support where the printing check marks overhangs. The cuff's soft liner stays separate so it comes out to wash. | The cuff shell's |
| Coil axles | One per finger: the cable is tied to it and the spring's coil turns on it. | The cuff shell's |
| Constant-force springs | One per finger, from the library (McMaster-Carr 1845N1, N2 or N4: 0.89, 1.78 or 3.56 N). Each coil slides into its slot from the open elbow end, and its strip hooks round the slot's floor there. A worn one slides out and a new one slides in. | Bought |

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

- All nine ring linings together are a few grams of TPU, which the **Finger ring linings** proposal gives. That is a few cents at a typical $20 to $30 a kilogram of filament.
- The back-of-hand lining is well under a dollar.

So a worn lining can simply be reprinted rather than washed again.

## Checks

The section shows each figure with a plain pass or fail and where its limit comes from:

| Check | Passes when |
| --- | --- |
| Springs open the hand | Each spring opens its finger by itself, from the wrist bent down 30° to raised as far as given (20° unless changed), counting the guides' friction and the relaxed wrist's own pull on the fingers. |
| Effort to close the hand | Closing the hand against the springs takes no more than the wearer's grip at a middle ring (3 N unless changed). The wearer holds that for as long as the hand stays closed. |
| Cable strength | The worst tension, while the wearer closes the hand, is within the cable's breaking load, less its splices and a safety factor. |
| Skin under the middle rings, the first rings, the knuckles' tongues and the middle knuckles' tongues | The pressure while the wearer holds the hand closed against the springs is within 50 mmHg, the limit for an orthosis worn under 8 hours. |
| Skin under the hand piece | The press of the back-of-hand piece is within 33 mmHg at rest and within 50 mmHg while the hand is held closed. |
| Pull on a finger at rest | The spring pulls a finger with at most 200 g (1.96 N), the most for a steady pull: it pulls all the time the assist is worn. |
| Skin at rest | The springs press the skin under a middle ring with at most 33 mmHg, the limit for all-day wear. |
| Joints stay in their range | A stuck hand's closed pose and the wrist raise given are inside MyoHand's joint ranges (the finger middle joint widened to 100° and the wrist to 70° up, from the American Academy of Orthopaedic Surgeons' joint motion chart; MyoHand's own wrist stops at 45°, past which the wrist's pull is held at its 45° figure). |
| Nothing passes through the skin | Over every pose from the wrist bent down 30° to raised, no cable lies more than 0.5 mm inside the lifelike skin of a finger. The check measures the cable; the ring linings and the back-of-hand lining are made to the skin and held to it by `fit.test.ts`. The cup and the table are checked in the cup grab. |
| Cables clear the back of the wrist | From the wrist bent down 30° to raised, every cable runs at least 2 mm above the back of the wrist. |
| Nothing in the palm | The back-of-hand piece stays above the palm's edges, and the channel the cables cross the hand in lies inside it. |
| Spring travel | Each coil's travel fits its strip, and the spring lasts its rated 13,000 cycles. The section shows how many months that is at the grasps a day given (100 unless changed). |

The pressure and finger-pull limits come from Brand and Hollister, *Clinical Mechanics of the Hand*, 3rd ed., 1999, as quoted by Punsola-Izard et al., [J Clin Med 2023;12(8):2855](https://doi.org/10.3390/jcm12082855).

A failing check says by how much, and what would change it: a lighter spring that still opens the hand, or, when there is none, that a clinician should judge whether it can be worn.

### The wrist's own pull on the fingers

A relaxed hand's fingers curl as the wrist rises, because the finger tendons run over it. Raising a relaxed MyoHand's wrist 40° curls the middle finger's knuckle 12° and its middle joint 14° beyond where they rest with the wrist level. The springs have to beat that on top of the stuck finger's stiffness.

`src/measure/hand/myoPull.json` is a table of that pull for each finger and wrist angle, read from MyoHand with muscles relaxed (`scripts/hand-assets/passive-pull.py`, MuJoCo 4.2.0, run once; the app does not load MuJoCo). `src/measure/hand/wristPull.ts` looks it up and turns the torque on a finger's knuckle and middle joint into the tension the cable must add, over the knuckle radii the cable bends round, scaled to the hand's size. It is up to about 0.2 N on the middle finger at a 20° raise and next to nothing on the others, and is added wherever the springs must hold the hand open. It comes from a healthy hand: a stuck-closed hand pulls harder, which this does not count.

The pull that straightens a finger is a setting, to be measured on the person with the wrist level: the stuck finger's stiffness alone, since the wrist's own pull is added from the table. A finger is taken to start opening at half of it. Until it is measured it starts at 2 N, a relaxed stroke hand's, and the **Springs open the hand** check names that source:

- Binder-Markey, Murray and Dewald ([Front Neurol 2021;12:687624](https://doi.org/10.3389/fneur.2021.687624), figure 3A) measured about 10 to 15 N·cm at the four fingers' knuckles together, with the wrist level and the knuckles straight. The stroke hands and their unaffected hands measured alike. Read from the figure and split evenly, that is about 0.03 N·m a finger.
- The cable runs about 15 mm above the median sample hand's knuckle (12.6 mm on the smallest, 16.2 mm on the largest). Torque over that height is the cable's pull, 2 N, the same rule that turns the wrist's own pull into cable tension.

At 2 N only the 3.56 N spring opens any sample hand, and it fails the grip, the pull on a finger and the skin on each (see [the sample hands](#the-sample-hands)). The wearer's grip at a middle ring is a setting too (3 N unless changed), to be measured with a spring scale hooked under the middle ring as the finger closes.

The spring is chosen by the design unless one is picked: the lightest of the three that opens the hand, which is the easiest to close and the gentlest at rest. When none opens it, the strongest is used and the checks say what follows.

## When the hand is too stiff for the springs

If no spring in the library opens the hand, **Springs open the hand** fails and says how far short the strongest falls, for example a hand that needs 12 N to straighten. A spastic finger can be far stiffer: Shi et al. ([Front Bioeng Biotechnol 2020;8:592637](https://doi.org/10.3389/fbioe.2020.592637)) measured about 0.55 N·m at a severely spastic index knuckle, over 30 N at the cable. The springs pull all the time, so the strongest also fails the pull on a finger and the skin checks. If the wearer's grip cannot close the hand against the springs, **Effort to close the hand** fails.

The figures stay on show so the gap is plain, for a clinician to judge what follows. Nothing powered is offered in its place: the hand assist never adds a motor, a sensor or [wrist control](wrist-control.md).

## The sample hands

`src/measure/hand/handAssist.sample.test.ts` measures three sample arms from their photos, gives them the cuff and the hand assist, builds every part in the kernel, and plays the cup grab for a wearer whose grip can close the hand.

At the starting pull, 2 N, every one of them fails the same seven checks: the effort to close the hand, the pull on a finger at rest, and the five skin checks under the rings and at rest. Only the 3.56 N spring opens them, so closing takes about 4.2 to 4.3 N against a 3 N grip, a finger is pulled with about 3.2 N at rest, and the skin under a middle ring sees 145 to 272 mmHg while the hand is held closed.

A simulated wearer whose finger is looser, 0.4 N, a fifth of the published figure, is what the gate's journeys type to reach the parts:

| Hand | Size | With a 0.4 N finger | What follows |
| --- | --- | --- | --- |
| `arm-01` | small | Fails: skin under the middle rings, the first rings and the middle knuckles while the hand is held closed, and skin at rest. Its rings bear on so little skin that even the lightest spring presses too hard. | No wearer figure helps: it needs a spring lighter than the library's 0.89 N. |
| `arm-12` | median | All checks pass: 0.89 N springs with about 0.2 N to spare, up to 1.1 N to close the hand, 0.8 N on a finger at rest, up to 47 mmHg on the skin while closed and 27 mmHg at rest, springs lasting about 4 months. | Nothing. |
| `arm-24` | large | All checks pass. | Nothing. |

A stiff hand, one that needs 12 N to straighten a finger, fails **Springs open the hand** on any of them.

## The cup grab

**Play the cup grab** plays a simulated person wearing the hand assist on their forearm and hand. There is no upper arm and no torso. The bar over the view names each step, shows that nothing is powered, and can pause, replay or jump to a step:

1. **Worn:** the person wearing it, its pieces named (the forearm piece, the constant-force springs, the cables, the finger rings and their linings, and the thumb strap).
2. **Reach:** the springs hold the fingers open as the wrist rises and the arm moves past the cup and onto it.
3. **Grip:** the wearer pushes the fingers closed against the springs until they meet the cup; the cables pay out and the coils roll toward the wrist.
4. **Lift:** the wearer keeps gripping, and the fingers hold the cup as the arm lifts it.
5. **Let go:** the cup goes back down, the wearer relaxes the grip, and the springs pull the cables back and open the fingers.
6. **Linings:** off the hand, the ring linings and the back-of-hand lining come out and go back in.

Each coil rolls along its slot by the cable its finger and the wrist pay out. The cup is placed so that nothing passes through it on the way. As the wearer grips, each finger closes until a bone would meet the cup and stays there, so no bone passes through the cup or the table at any moment.

The play moves pieces only. It draws no forces on the skin and saves nothing.

## Updating

The section says when the hand, the cuff or a figure has changed since the hand assist was made. **Update hand assist** then remakes, in one step, what changed:

- A remade part keeps its component.
- A spring housing and end cap from an earlier standard, which sat on the cuff's shell, are taken out: the forearm piece holds the springs now.
- A piece whose part is unchanged but whose place moved, as when the hand's sizes change, is moved.
- A part edited by hand is kept unless replacing it is confirmed.

## Code

| What | Where |
| --- | --- |
| The hand from its two sizes, posed | `src/measure/hand/handShape.ts` |
| Where every ring, guide, the bridge and the spring housing go, and each cable's path | `src/measure/hand/device.ts` |
| The cable tables, figures and checks | `src/measure/hand/assist.ts` |
| The relaxed wrist's pull on the fingers, and the skin clearance | `src/measure/hand/wristPull.ts`, `src/measure/hand/myoPull.json` and `src/measure/hand/skin.ts` |
| Where the lifelike skin is under each piece | `src/measure/hand/fit.ts`, from `src/measure/hand/skinSections.json` |
| The parts, the proposals and updating | `src/measure/hand/parts.ts` |
| The cup grab's steps | `src/measure/hand/sim.ts` |
| What the 3D view draws | `src/measure/hand/view.ts` and `src/measure/hand/HandLayer.ts` |
| The panel section and the play bar | `src/measure/hand/HandAssistSection.tsx` and `src/measure/hand/HandAssistBar.tsx` |
| Tests | `src/measure/hand/hand.test.ts`, `src/measure/hand/handAssist.sample.test.ts` and `src/measure/hand/fit.test.ts` |

## Fitted to the lifelike skin

The pieces are made to the lifelike hand's skin, not to an assumed oval (`src/measure/hand/fit.ts`). `scripts/hand-assets/sections.mjs` cuts the base mesh across each finger bone at 21 places and across the palm every 4 mm, and `skinSections.json` keeps each cut as the skin's distance from the bone's axis in 24 directions (36 across the palm). `fit.ts` scales those cuts to the measured hand the way the skin itself is scaled, so a piece sized from them lies on the skin drawn.

- **Rings.** A ring's bore is the smallest circle about its bone that holds the skin along the ring, plus the lining and its ease. A finger wider than it is deep, or bulging over a joint, sets it by its widest. The earlier standard used the mean of the finger's width and depth, which let the skin pass 3 to 5 mm into a lining on the three sample hands (`fit.test.ts` fails with it).
- **Back-of-hand piece and its lining.** Its oval is as wide and deep as the skin along the piece, measured in the piece's own turned frame, and grows by however far a corner of the skin stands past it. The skin of the hand is no longer drawn squeezed onto the oval, except on the thumb's side of the palm.
- **Cable over the knuckles.** The cable bends round each joint at the skin's height over its centre plus the tongue, read from the same cuts, where it was a share of the palm's assumed depth.

The first rings start past the web between fingers (39% of the bone on), so a first ring is round the finger and not the web. Each finger's first ring has its own place, which `fit.test.ts` holds at least 0.2 mm from the next finger's first ring through the cup grab. The middle rings still overlap their neighbours by about 7 mm from half closed to closed, a known gap. Not changed: the joints' places (the hand model's shares of its length and breadth), the wrist's axis and the middle rings' places along their bones. The check that the skin stays out of the linings runs against the skin posed by the view's own skinning, through the wrist and the fingers of the cup grab (`fit.test.ts`), counting every vertex a ring's bone moves most when the finger is straight, and only vertices it moves by at least 90% where the finger bends. Skin beside a ring's joint end can still press up to 1.2 mm in from a quarter closed, a known gap. Nearer a joint the skin is blended with the next bone's and gathers when the joint bends, and no ring spans that.
