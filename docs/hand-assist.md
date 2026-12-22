# Hand assist

A hand assist helps a person whose fingers are stuck closed to open and close their hand with their own wrist. Raising the wrist opens the fingers and lowering it lets them close. Nothing is powered: there is no motor, no battery and no sensor. Tension cables run from a ring on each finger, through guides in padded pieces, to constant-force springs on the [forearm cuff](measuring.md#forearm-cuff). The springs keep the cables taut, and the wrist does the work.

It covers the hand, the wrist and the fingers only. The whole-arm features (links, motors, [wrist control](#when-the-wrist-is-not-enough)) are separate designs.

It is a design draft, not a medical device. A clinician must check fit, skin and joint movement before anyone wears it.

The [hand assist standard](hand-assist-standard.md) is the repeatable way to make one for a person: seven steps from their measurements to the exported parts, each saying what it decided and why, with the same design every time for the same inputs. This page is what it makes.

## Starting

Open **Measure arm** on an assembly with a measured arm and accept its forearm cuff. The springs sit on the cuff's shell. Under **Hand assist**, type the hand's two sizes, or take a sample arm's with one click:

- **Length**, from the wrist crease to the tip of the middle finger (120 to 260 mm).
- **Breadth**, across the knuckles of the four fingers (55 to 130 mm).

They are saved with the measured arm (`hand` in the [document schema](document-schema.md)). The hand's bones, their widths, where the thumb sits and how far a stuck finger curls are worked out from these two sizes, from average adult proportions (`src/measure/hand/handShape.ts`).

The hand and forearm are drawn lifelike, bones under a skin, by [the lifelike hand](lifelike-hand.md); "Show bones" makes the skin see-through.

**Propose hand assist** adds five proposals to review:

1. Finger rings.
2. Their linings.
3. The back-of-hand piece and its cable cover.
4. The back-of-hand lining.
5. The spring housing and springs.

A lining can only be accepted after what it lines. Once accepted, the hand assist shows on the see-through hand and the cuff in the 3D view.

## How the wrist works it

Each finger wears two rings:

- **First ring:** on the first bone, with an eyelet the cable runs through.
- **Middle ring:** on the middle bone. The cable is tied to it.

From the middle ring the cable runs back:

- through the first ring's eyelet and over the knuckles;
- into a channel under the back-of-hand piece's cover;
- round the little-finger edge of the hand;
- out through a **keel** under the heel of the hand;
- across the palm side of the wrist;
- into its spring's bore in the housing on the underside of the cuff, toward the little finger.

The palm side of the wrist stretches as the wrist rises, so the path across it grows longer:

- **Wrist up:** the longer path pulls cable from the fingers, and they straighten.
- **Wrist down:** the path shortens and gives the cable back. The stuck fingers close on their own, and each spring takes up its cable's slack.

The keel holds the cables away from the wrist's axis. That distance is their lever, so it sets how much cable moves per degree of wrist. The design picks the shallowest keel, from 0 to 30 mm, that opens every finger by the wrist raise given. For a median hand that is about 0.7 mm of cable per degree.

The housing sits up to 30 mm into the cuff, leaving 110 mm of the cuff past it, so the coils' travel stays on the shell.

Each cable is the library's HMPE cable (`cable-amsteel-blue-7-64`). The **Back-of-hand piece** proposal gives each finger's cut length, including 40 mm at each end for the splices.

## The pieces

| Piece | What it is | Material |
| --- | --- | --- |
| Finger rings | A first and a middle ring on each finger, and a thumb ring strapped to the back-of-hand piece to hold the thumb out of the way. They print standing on end, with no support. | The cuff shell's |
| Ring linings | A soft sleeve in every ring. A lip at the knuckle end stops it against the ring, and a bead at the other end snaps past the ring's edge. A middle ring's lining runs on over the middle knuckle as a tongue, so the cable never lies on skin. They print standing on the bead with no support: the lip's underside is a cone the ring's edge seats on. | TPU, as the cuff liner |
| Back-of-hand piece | A shell over the back of the hand and round its little-finger edge, ending at the knuckles. It carries the cable channel and the keel. Like the cuff, it needs support where the printing check marks overhangs. | The cuff shell's |
| Cable cover | Snaps over the channel after the cables are laid in, so a cable can be replaced. | The cuff shell's |
| Back-of-hand lining | A soft lining under the shell, held by hook-and-loop dots, with a tongue over each knuckle that the cable lies on. It needs support where the printing check marks overhangs. | TPU |
| Spring housing, end cap and coil axles | A bore for each finger's coil, bonded to the cuff shell, with an end cap screwed on after the coils go in. | The cuff shell's |
| Constant-force springs | One per finger, from the library (McMaster-Carr 1845N1, N2 or N4: 0.89, 1.78 or 3.56 N). Each coil turns on an axle the cable is tied to, and its strip clips over the far end of the housing. | Bought |

Every lining is its own part, and its thickness is in the fit: a ring is made round its lining, with 0.3 mm of ease so the lining slides in.

## Linings

Every lining comes out:

- a finger ring's lining pushes out from the bead end;
- the back-of-hand lining peels off its hook-and-loop dots;
- the cuff's liner lifts out through the open top.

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
| Wrist up opens the hand | Every finger is fully open by the wrist raise given (35° unless changed). |
| Wrist effort to open | The torque the wrist must lift while opening, counting the relaxed wrist's own pull on the fingers, is within the effort given (1 N·m unless changed). |
| Cable strength | The worst tension while opening is within the cable's breaking load, less its splices and a safety factor. |
| Joints stay in their range | A stuck hand's closed pose and the wrist raise given are inside MyoHand's joint ranges (the finger middle joint widened to 100° and the wrist to 70° up, from the American Academy of Orthopaedic Surgeons' joint motion chart; MyoHand's own wrist stops at 45°, past which the wrist's pull is held at its 45° figure). |
| Nothing passes through the skin | Over every pose from the wrist at rest to raised, no cable lies more than 0.5 mm inside the lifelike skin of a finger. The check measures the cable; the ring linings and the back-of-hand lining are made to the skin and held to it by `fit.test.ts`. The cup and the table are checked in the cup grab. |
| Skin under the middle rings, the first rings and the knuckle tongues | The pressure while the hand is pulled open is within 50 mmHg, the limit for an orthosis worn under 8 hours. A ring too small for the pull says what pull it can take. |
| Skin under the hand piece | The press of the back-of-hand piece is within 50 mmHg. |
| Pull on a finger at rest | The spring alone pulls a finger with at most 200 g (1.96 N), the most for a steady pull. |
| Springs alone keep it closed | The springs alone pull less than half of what starts to open a finger, so the hand stays closed until the wrist rises. |
| Skin at rest | The springs alone press the skin under a middle ring with at most 33 mmHg, the limit for all-day wear. |
| Spring travel | Each coil's travel fits its strip, and the spring lasts its rated 13,000 cycles. The section shows how many months that is at the grasps a day given (100 unless changed). |

The pressure and finger-pull limits come from Brand and Hollister, *Clinical Mechanics of the Hand*, 3rd ed., 1999, as quoted by Punsola-Izard et al., [J Clin Med 2023;12(8):2855](https://doi.org/10.3390/jcm12082855).

### The wrist's own pull on the fingers

A relaxed hand's fingers curl as the wrist rises, because the finger tendons run over it. Raising a relaxed MyoHand's wrist 40° curls the middle finger's knuckle 12° and its middle joint 14° beyond where they rest with the wrist level. The cable has to beat that on top of the stuck finger's stiffness.

`src/measure/hand/myoPull.json` is a table of that pull for each finger and wrist angle, read from MyoHand with muscles relaxed (`scripts/hand-assets/passive-pull.py`, MuJoCo 4.2.0, run once; the app does not load MuJoCo). `src/measure/hand/wristPull.ts` looks it up and turns the torque on a finger's knuckle and middle joint into the tension the cable must add, over the knuckle radii the cable bends round, scaled to the hand's size. It is about 0.5 N on a median hand's middle finger (0.65 N on a large hand's) and next to nothing on the ring finger, and is added to the opening pull at every step of the opening. It comes from a healthy hand: a stuck-closed hand pulls harder, which this does not count.

The pull that straightens a finger is a setting (1.2 N unless changed), an assumption to be checked on the person with the wrist level: the stuck finger's stiffness alone, since the wrist's own pull is added from the table. A finger is taken to start opening at half of it.

The spring is chosen by the design unless one is picked: the strongest of the three whose pull at rest the fingers and the skin take.

## When the wrist is not enough

If the wrist cannot open the hand within the effort given, the **wrist effort** check fails. The section then says so and offers **Open Wrist control**, the wrist-motion-sensor option. A stiff hand or a weak wrist can do this, for example a hand that needs 12 N to open with a wearer who can lift 0.3 N·m.

The figures stay on show so the gap is plain. The hand assist never adds a motor by itself.

## The sample hands

`src/measure/hand/handAssist.sample.test.ts` measures three sample arms from their photos, gives them the cuff and the hand assist, builds every part in the kernel, and plays the cup grab:

| Hand | Size | At the starting settings | What fixes it |
| --- | --- | --- | --- |
| `arm-01` | small | Fails: skin under the middle rings (66 mmHg), the first rings (64 mmHg) and the middle knuckles (61 mmHg) at a 1.2 N pull. | A 0.8 N pull. |
| `arm-12` | median | All checks pass: about 0.8 mm of cable per degree, up to 3.9 N of cable tension, 0.37 N on a finger at rest, up to 44 mmHg on the skin, 0.89 N springs lasting about 4 months. | Nothing. |
| `arm-24` | large | All checks pass. With a wrist that raises only 25° it fails: wrist reach, open only at 30°. | A 40° wrist raise. |

## The cup grab

**Play the cup grab** plays a simulated person wearing the hand assist on their forearm and hand. There is no upper arm and no torso. The bar over the view names each step, shows that nothing is powered, and can pause, replay or jump to a step:

1. **Worn:** the person wearing it, its pieces named (the finger rings and their linings, the cables, the back-of-hand piece, the springs, the cuff and the thumb strap).
2. **Wrist up:** the cables pull, and the stuck fingers straighten.
3. **Reach:** the wrist stays up, so the hand stays open as the arm moves past the cup and onto it.
4. **Wrist down:** the cables give back, and the fingers close until they meet the cup.
5. **Lift:** the fingers hold the cup as the arm lifts it.
6. **Hold.**
7. **Linings:** off the hand, the ring linings and the back-of-hand lining come out and go back in.

Each finger's closure comes from its cable: the wrist sets how far it can close, and the cup stops it. The cup is placed so that nothing passes through it on the way. As the wrist goes down, each finger closes until a bone would meet the cup and stays there, so no bone passes through the cup or the table at any moment.

The play moves pieces only. It draws no forces on the skin and saves nothing.

## Updating

The section says when the hand, the cuff or a figure has changed since the hand assist was made. **Update hand assist** then remakes, in one step, what changed:

- A remade part keeps its component.
- A piece whose part is unchanged but whose place moved, as when the hand's sizes change, is moved.
- A part edited by hand is kept unless replacing it is confirmed.

## Code

| What | Where |
| --- | --- |
| The hand from its two sizes, posed | `src/measure/hand/handShape.ts` |
| Where every ring, guide, the keel and the housing go, and each cable's path | `src/measure/hand/device.ts` |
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

The first rings start past the web between fingers (39% of the bone on), so a first ring is round the finger and not the web. Each finger's first ring has its own place, which `fit.test.ts` holds at least 0.2 mm from the next finger's first ring through the cup grab. The middle rings still overlap their neighbours by about 7 mm from half closed to closed, a known gap. Not changed: the joints' places (the hand model's shares of its length and breadth), the wrist's axis, the keel's holes and the middle rings' places along their bones. The check that the skin stays out of the linings runs against the skin posed by the view's own skinning, through the wrist and the fingers of the cup grab (`fit.test.ts`), counting every vertex a ring's bone moves most when the finger is straight, and only vertices it moves by at least 90% where the finger bends. Skin beside a ring's joint end can still press up to 1.2 mm in from a quarter closed, a known gap. Nearer a joint the skin is blended with the next bone's and gathers when the joint bends, and no ring spans that.
