# Hip assist standard (HU-1)

The hip assist standard takes a soft suit worn from the chest to the shanks, with a cable on each leg pulled from the hips up, from a wearer's height, weight and strength to a sized design: its fitting, its cable levers, its pull, its drives and battery, its controller and what that controller does when anything goes wrong. A person who leans forward and lifts their chest gets help straightening the hips and knees to stand up, help sitting back down, and a catch if a knee gives way. Every step says what it decided and why; the same wearer always gives the same design and design code (`HU1-XXXX-XXXX`).

Everything in it is simulated, on the [lifelike simulated body](lifelike-body.md) fitted to the wearer's height and weight. Nothing here is built, bought or tried on anyone. It is a design draft, not a medical device: a clinician must check fit, skin and strength before anyone wears it.

## The suit

- **Chest band** with the **chest unit**: a motion unit that reads the trunk's lean and its turn rate, the **Stop** button, a status light and a buzzer.
- **Back panel**: a flexible strip from the chest band to the belt, 0.5 N·m a degree against slumping forward. It keeps the spine from collapsing and leaves lifting the chest to the wearer's own back and core, so the core stays in use; at the deepest bend it gives about 7.5 N·m of the low back's 80 to 180 N·m.
- **Hip belt**, 130 to 150 mm wide, round the top of the hips. It carries the two drives and the battery at the back and takes both cables' pull down onto the hips.
- **Hip frames**, hinged at each hip outside the thigh, and **knee frames**, hinged at each knee, joined by a telescoping bar. Each has an arc concentric with its hinge.
- **Thigh cuffs** and **shank cuffs**. The shank cuff holds the cable's end on a quick-release.
- **Cables**: a 2.8 mm HMPE cord on each leg, from its drum on the belt, round the hip frame's arc behind the hip, down the outside of the thigh, round the knee frame's arc in front of the knee, to the shank cuff. Pulling it straightens the hip and the knee together, as the Myosuit's cords do (Schmidt et al. 2017). Its length changes by the hip arc's radius times the hip's bend plus the knee arc's radius times the knee's.

## Where it starts

**New design…**, then **Design for a person**, then pick **Hips** together with the **Thighs**, **Knees** or **Lower legs** on the [body outline](body-outline.md), **Continue**. **Try a simulated wearer** opens the standard on the middling simulated wearer. **Hip standard** in the Body group of the Assembly tab, and **Open the hip assist standard** in the person panel, open it again.

The view shows the lifelike body seated in a knee-high chair wearing the suit: the chest band, back panel, belt with its drives and battery, the frames and cuffs, and each cable coloured by its pull. The bar under the view plays each scenario through the controller and is the overseer's tablet: the mode, each cable's pull, the battery and the log, with **Stop**, **Power off** and **Resume** and a fault drill to try.

## The steps

1. **Body and size.** The wearer as the lifelike body at their height and weight, and their leg strength as a share of a healthy older adult's, which a clinician's tests set (the simulated wearers have 70%). Standing up unhelped would take 117 to 125% of their knee strength and about 120% of their hip strength: more than they have. The suit comes in three frame sizes by height (S 1450 to 1650 mm, M 1600 to 1800 mm, L 1750 to 1950 mm).
2. **The fitting.** Each strap's width is the narrowest, in 10 mm steps, that keeps its pressure under 16 kPa, where discomfort starts on the limbs (Kermavnar et al. 2018), with the cables at their cut-off pull and the force taken over half the strap's girth. The thigh and shank cuffs' pull is held under the pull people tolerated there, the mean less one standard deviation (Yandell et al. 2020: shank 702 − 220 N, thigh 867 − 296 N), and each cuff may take at most 45% of its segment's length.
3. **Cables and levers.** Seated, the hip arc passes under the hip joint: its radius is as long as clears the seat by 15 mm, 70 to 90 mm. The knee arc is 100 mm, as the Myosuit's, longer in 5 mm steps (to at most 120 mm) only where the comfort limit on the pull would otherwise leave standing up out of reach. The cord is the thinnest HMPE cord in the library at least 10 times the cut-off pull, twice the 5 ASME B30.9 asks of synthetic rope slings.
4. **Standing up with the chest lift.** The wearer leans forward and lifts the chest. Leaning past 15° readies the suit, and the pull grows with the lean until 35°, since the hips work hardest braking and lifting the leaning trunk before the hips leave the seat. The chest lift, the trunk turning back up at 10° a second after a lean of 20°, says the rise is on: the pull then follows the knee's bend, none at 5°, all of it from 75° (as Schmidt et al. 2017). If the hips stay on the seat 0.6 s after a chest lift, it was a stretch: the pull eases off with the lean and the suit stands down. The most pull is the least, in 10 N steps, that brings the wearer's effort standing up to what healthy older adults use, 73% at the knee and 88% at the hip (Samuel et al. 2013). Sitting down starts with a cue, the chest leaning 12° forward with the knees straight for 0.3 s; the suit then gives the same pull all the way down and helps lift the chest back once seated.
5. **Leg stability and falls.** A knee giving way is simulated as the knee's muscles giving nothing for 0.3 s while standing, the body's bend worked forward from the forces. The suit sees a knee bending past 6° at 35° a second with the chest upright and pulls up to its catch pull at once; one it cannot hold by 50° lowers the wearer to the seat instead. Standing balance with the suit's weight at the back stays over the middle three fifths of the foot. **Stop** part way up lowers the wearer to the seat with the catch pull, then turns off. In a fall (the trunk tipping 15° back or 75° forward, or turning faster than 150° a second, with the hips off the seat) the suit lets the cables go at once and calls the overseer.
6. **Drive and battery.** Each drive is the lightest joint module in the library, its gearbox and driver inside it, that with a battery pack of the library's cells pulls the most pull at its rated torque, the cut-off pull within its peak, and keeps up with the cord at the pack's voltage, on a drum at least 8 times the cord across (Samson's least sheave for HMPE) and at most 75 mm in radius. The drum sits midway between the smallest that keeps up and the biggest the torque allows. The battery lasts a day of 121 stand-ups and sit-downs (two standard deviations over the 71 a day older adults make, Grant et al. 2011) and 10 hours worn at an assumed 3 W, using four fifths of it, with braking counted as costing as much as lifting at an assumed 60% efficiency. The suit's mass, drives and battery included, is held to 5 kg (the Myosuit weighed 4.1 to 4.6 kg). The soft parts' masses are estimates for parts of their kind.
7. **Controls, stops and repairs.** The roles, what each sees and may do; the controller's modes; and each fault drilled through the controller with what it did and how it is repaired (below).
8. **Putting it on.** Every step of putting the suit on and taking it off is done seated and in front of the body, since a wearer who cannot stand unhelped cannot stand to put it on; about 4 minutes. The self-test runs at each power-on.
9. **Pass or fail and design code.** Every check in one list, with what would make each failure pass.

## The controller

`src/measure/hips/control.ts` is the controller every scenario runs through, 100 steps a second, so a drill shows what the controller would do, not a picture of it. Its modes: Seated, Ready, Standing up, Standing, Catching a knee, Sitting down, Lowering to the seat, Stopped, Fault and Fall. It reads what the suit's own sensors would: the chest unit's tilt and turn rate, each knee's bend from its thigh and shank units and from its cable's length, whether the hips are on the seat, each cable's load cell, the drives' temperature, the battery, the overseer's link and the strap drift.

| Role | Sees | May | May not |
|---|---|---|---|
| Wearer | The chest unit's light and buzzer | Stand up, sit down, press Stop, hold Resume after a stop | Change any pull or limit, clear a fault |
| Overseer | The tablet: mode, pulls, battery, warnings, log | Stop, Power off, Resume after a stop | Change any pull or limit, clear a fault |
| Clinician | All that, the strength tests and each day's summary | Set the strength and the most pull up to the design's; modes on or off; fit the suit | Raise any pull past the design's, clear a fault |
| Technician | The log, the self-test, parts' hours and faults | Repair, run the self-test, clear a fault once it passes | Change the clinician's settings |

- **Stop**, on the chest unit and the tablet: part way up it lowers the wearer to the seat; seated or standing it brings the pull down and turns the drives off. Holding **Resume** starts it again.
- **Power off**, on the tablet: the drives lose power at once and their clutches let the cables run free. Part way up this leaves the wearer on their own strength, which a wearer of this suit does not have (the standard shows how much more it would take): it is for a suit doing harm, and the tablet says so.
- **Faults**: a cable pulling past its cut-off, or 150 N more than it was lately asked, cuts the power within two steps. A slack cable, or a knee unit disagreeing with its cable by 15°, lowers the wearer. A drive at 80 °C or a battery at 5% refuses the next rise (with warnings at 70 °C and 20%); a strap that has slipped 30 mm stops the suit helping until it is refitted; a lost link to the tablet only warns, as the chest unit's Stop still works. After a fault or a fall only a technician's sign-off, once the self-test passes, starts it again.

| Fault | The overseer sees | Who puts it right | Repair |
|---|---|---|---|
| Slack cable | Fault light, the cable named | Technician | Seat the cord back on its arcs or replace it at the quick-release; self-test |
| Too much pull | Power cut, the cable and its pull named | Technician | Free or replace the jammed drum or clutch; self-test; clinician checks the skin |
| Knee unit disagrees | Fault light, the unit named | Technician | Re-seat or replace the unit; zero it seated and standing; self-test |
| Drive hot | Warning at 70 °C, no rises at 80 °C | Wearer | Rest until under 60 °C |
| Battery low | Warning at 20%, no rises at 5% | Wearer or overseer | Charge or swap the battery seated |
| Strap slipped | Fault light, how far it moved | Overseer | Refit the strap to its marks; the suit zeroes standing |
| Link lost | A warning | Overseer | Bring the tablet in range |
| Fall | Cables let go, the overseer called | Overseer, then technician | See to the wearer; inspect the frames and cords before the next use |

## The simulated wearers

Three simulated adults, each with 70% of a healthy older adult's leg strength: small (1550 mm, 55 kg), middling (1700 mm, 72 kg) and large (1880 mm, 100 kg). They are simulated people, not real ones. The middling wearer's design passes every check. The small wearer's shank cuff needs 180 mm where its shank leaves 158 mm, since the cut-off pull is the comfort limit whoever wears it; the large wearer's suit, which needs the 13-cell battery to keep up at its pull, weighs 5.27 kg. Each failure says what would make it pass.

## How standing up is worked

`src/measure/hips/rise.ts` cuts the lifelike body into five segments in the side view (the feet on the floor, the shanks, the thighs, the pelvis, and the trunk with the head and arms), each with the length, mass, centre of mass and radius of gyration the lifelike body gives it, with the suit's parts added where they ride. The rise follows the four phases of a sit-to-stand (Schenkman et al. 1990): the trunk and pelvis tip forward while the hips stay on the seat; the hips leave the seat at the deepest lean, 40% of the way through a 2.4 s rise from a knee-high seat; the hips then travel to standing by minimum-jerk curves (Flash and Hogan 1985), the legs following from where the hips are, and the trunk leans just as far as keeps the whole body's centre of mass on a smooth path over the feet. The joint moments are worked by Newton-Euler from the top down, the seat carrying the trunk, pelvis and half the thighs until it gives them up at seat-off. For the middling wearer the knee peaks at 0.99 N·m/kg and the hip at 0.84 N·m/kg, whose sum is within a fifth of the 1.53 N·m/kg Yoshioka et al. (2007) worked as the least standing up needs, and the floor's push stays between heel and toe. Sitting down is the rise run backwards, a fifth slower, after the chest's cue; it asks the hips as much as rising does, where people use less to sit (69% at the knee and 51% at the hip, Samuel et al. 2013), so sitting is held to the rising figures. A stop part way up goes back the way it came, slowing and turning smoothly over 0.4 s.

The wearer's strength at each joint is what standing up asks of their own body divided by the share healthy older adults use, times their strength share; their effort at each moment is what the joint must make, less the cable's pull times its lever, over that strength.

## Design calls

The captain asked for this work to go on without waiting for approval, so these calls were made and recorded here rather than asked:

- The drives ride on the back of the hip belt, one per leg, so each leg is pulled and watched on its own and a fault on one side leaves the other to lower the wearer. A single drive with a differential was set aside for that reason.
- The chest lift is the cue the captain described, but the pull starts with the lean before it: the hips' work peaks while the trunk is leaning, before the hips leave the seat, and a pull that waited for the chest lift would come after it. The chest lift confirms the rise.
- The back panel is deliberately weak. Engaging the core means the wearer's own back and core still lift the chest; the panel only stops a slump.
- Sitting down needs a cue (a small lean, knees straight) because a knee bending fast with the chest upright is what a knee giving way looks like; without a cue the two cannot be told apart.
- A Stop part way up lowers rather than holds or drops: the wearer cannot hold a half squat on their own strength, and cutting the help would drop them.
- A fall lets go: holding a falling person to a frame adds a twisting load to the knees and hips.
- The interface follows the arm and hand standards' panels; no separate preview was made first.

## Limits

- The movement is scripted from the four phases and the balance rule, not optimised; only the knee giving way is worked forward from the forces. A fall's movement is scripted, for the controller's response only.
- Both legs move together in the side view; turning, side steps and walking are not modelled.
- In a catch the drive lets the cord out faster than it winds, braking as a generator; that is not modelled.
- The soft parts' masses, the drives' efficiency and the idle power are estimates.
- Skin pressure takes each strap's force over half its girth; real pressure peaks over bone.

## Tests

`src/measure/hips/rise.test.ts` (standing up keeps the weight over the feet, asks about what people need, sitting starts with the cue, a stop part way up goes back smoothly), `control.test.ts` (Stop, Power off, Resume and repair sign-off, over-tension, a slack cable, a catch against a sit, a fall, a stretch) and `standard.test.ts` (the middling wearer passes, standing up comes within reach, a knee giving way is caught, the design code follows the wearer).

## Sources

- Schmidt K, et al. The Myosuit: bi-articular anti-gravity exosuit that reduces hip extensor activity in sitting transfers. Front. Neurorobot. 11:57, 2017. doi:10.3389/fnbot.2017.00057
- Yandell MB, Ziemnicki DM, McDonald KA, Zelik KE. Characterizing the comfort limits of forces applied to the shoulders, thigh and shank to inform exosuit design. PLoS One 15(2), 2020. doi:10.1371/journal.pone.0228536
- Kermavnar T, Power V, de Eyto A, O'Sullivan LW. Computerized cuff pressure algometry as guidance for circumferential tissue compression for wearable soft robotic applications: a systematic review. Soft Robotics 5(1), 2018. doi:10.1089/soro.2017.0046
- Samuel D, Rowe P, Nicol A. The functional demand (FD) placed on the knee and hip of older adults during everyday activities. Arch. Gerontol. Geriatr. 57(2), 2013. doi:10.1016/j.archger.2013.03.003
- Schenkman M, et al. Whole-body movements during rising to standing from sitting. Phys. Ther. 70(10), 1990.
- Flash T, Hogan N. The coordination of arm movements: an experimentally confirmed mathematical model. J. Neurosci. 5(7), 1985.
- Yoshioka S, Nagano A, Himeno R, Fukashiro S. Computation of the kinematics and the minimum peak joint moments of sit-to-stand movements. BioMed. Eng. OnLine 6:26, 2007. doi:10.1186/1475-925X-6-26
- Grant PM, Dall PM, Kerr A. Daily and hourly frequency of the sit to stand movement in older adults: a comparison of day hospital, rehabilitation ward and community living groups. Aging Clin. Exp. Res. 23(5-6), 2011. doi:10.1007/BF03325239
- Winter DA. Biomechanics and Motor Control of Human Movement, table 4.1.
