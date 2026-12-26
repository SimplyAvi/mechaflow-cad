# Hip assist standard (HU-2)

The hip assist standard sizes a passive suit worn from the chest to the shanks for one wearer, from their height, weight and strength. The suit has no motor and no battery for power. Each leg has an elastic cord that runs from the hips up to a chest harness. When the wearer leans forward to stand, the cord stretches. As they lift the chest and straighten up, it gives that stretch back, which helps the low back, the hips and the knees together. The standard covers the technique the wearer is trained to and where each part sits so it stays out of the way. It covers each cord's band and slack, what standing up and sitting down ask of the wearer's own strength today and after training, and how the legs are steadied. It also covers how a person sees a fault, stops it and repairs it. Every step says what it decided and why. The same wearer always gives the same design and design code (`HU2-XXXX-XXXX`).

Everything in it is simulated, on the [lifelike simulated body](lifelike-body.md) fitted to the wearer's height and weight. Nothing here is built, bought or tried on anyone. It is a design draft, not a medical device: a clinician must check fit, skin and strength before anyone wears it.

## Where it starts

1. **New design…**, then **Design for a person**, then pick the **Hip** with the **Thigh**, **Knee** or **Lower leg** on the [body outline](body-outline.md), and **Continue**. The standard is offered when the hip and a part of the leg below it are both among the parts.
2. Type the **Standing height** and press **Try a simulated wearer**. That takes the simulated wearer nearest that height (below) and opens the standard at once, with the suit worn on the lifelike body, seated on a chair, in the 3D view. **Simulated wearer** in the first step changes the wearer, and every step and check is worked again.

**Hip standard** in the Body group of the Assembly tab, and **Open the hip assist standard** in the person panel, open it again.

Each step has a **Show** button that plays its scenario on the wearer, and the **overseer's tablet** at the top left of the view plays every scenario. It has the scenario and its time, each cord's pull and state (loose grey, pulling amber, Steady blue, let go dashed, open or snapped red), how much of their own strength the wearer is using (not worked in a fall, when the body is not holding itself up), who is pressing and the presses that role may make (**Slide to Steady**, **Pull the tabs**, **Hook the cords on**, **Sign off the repair**) and every alert with who puts it right. **See through** fades the skin to show the cords' routes. A fall is played away from the chair, and a knee giving way without the suit is drawn without it. Nothing is drawn until the lifelike body has loaded; if it cannot load, the tablet says so, and closing and opening the standard again tries it again. Under reduced motion only the time slider moves a scenario. `src/measure/hips/worn.ts` draws the suit on the posed body: every strap, panel, frame, cuff and cord follows its own bone, and each cord's drawn path is the length the standard works out.

## The suit

- **Chest harness**: a 50 mm chest band below the armpits and two padded shoulder straps, worn as a vest. It holds the top of both cords, and its straps carry their pull onto the shoulders, as a backpack's do. It carries the **monitor**.
- **Back panel**: a flexible strip from the harness to the belt, down the middle of the back. Each cord's band lies in its channel 10 mm off the skin, so leaning forward lengthens the cord's path. A chair's backrest presses the panel flat.
- **Hip belt**, buckled in front above the hips. Beside each hip it carries a **Rise–Steady slide** and a **pull-tab**.
- **Hip frames**, hinged beside each hip outside the thigh, each with an arc behind the hinge that clears the seat. **Knee frames**, hinged beside each knee, each with a 100 mm arc in front of the hinge (the Myosuit's, Schmidt et al. 2017). A telescoping bar joins each knee frame to its hip frame.
- **Thigh cuffs** low on the thigh and **shank cuffs** high on the shank. Each shank cuff holds its cord's end on a magnetic **breakaway link**.
- **Cords**: on each leg, a latex band of tubes side by side in series with a thin HMPE rope. The cord runs from the harness, down the back panel, round the hip arc, down the outside of the thigh and round the knee arc, to the shank link. Its path gets longer by each lever times its joint's bend: behind the low back (half the belt's depth from the spine, plus the panel's standoff, about 0.10 to 0.12 m), behind the hip (0.07 to 0.09 m) and in front of the knee (0.10 m). The cord also has a short stiff **Steady band**, clamped at the belt when the slide is at Steady. A light take-up band keeps a loose cord on its arcs at 5 N.

Nothing sits on the front of the thighs or the knees, where the hands push to stand up. Nothing sits under the seat or the buttocks, and nothing is in the hands' way. The hip frames fit between a chair's arms and the knee frames fit under a table. The monitor's coin cell is the only battery, and it drives nothing.

## The steps

1. **Body and strength.** The wearer is the lifelike body at their height and weight. Their leg strength is a share of a healthy older adult's, which a clinician's tests set. The simulated wearers have 70%, and standing up the usual way unhelped would take 104% of their knee strength and 126% of their hip strength. The suit comes in three frame sizes by height: S 1450 to 1650 mm, M 1600 to 1800 mm, L 1750 to 1950 mm.
2. **The fitting, out of the way.** Each strap is the narrowest, in 10 mm steps, that keeps its pressure under 16 kPa, where discomfort starts on the limbs (Kermavnar et al. 2018). That is worked with the cords at their breakaway pull and the force over half the strap's girth. Lee et al. (2020) found a band round the waist tolerated all day at only 4.2 kPa. Sitting upright with the cords hooked on, each strap is checked again against 16 kPa: the straps press up to 7.6 kPa and the harness hangs about 175 N on the shoulders. That is over the all-day figure, and no study found gives how long a strap is tolerated between it and 16 kPa, so the wearer sits hooked on only to stand up or just after sitting down, and pulls the tabs to sit a while. Each piece's force stays under the pull people tolerated there, the mean less one standard deviation (Yandell et al. 2020: shoulders 621 − 245 N, shank 702 − 220 N, thigh 867 − 296 N). Each cuff takes at most 45% of its segment's length. Seated, the hip arc must clear the seat by 15 mm. The knee arc's top must be no higher than the 685 mm knee clearance the ADA 2010 Standards (306.3.3) ask under a table. The width across the hip frames must be no more than the 530 mm between fixed armrests that the draft BSR/HFES 100-2026 (5.19.7) asks. The suit weighs at most 2 kg, under half the Myosuit's 4.09 kg; a passive suit of bands and struts weighed 970 g (Kong et al. 2026).
3. **Cords and bands.** The slack is 1 cm more than the deepest step of walking lengthens the path, so walking leaves the cords loose. The deepest step is taken as older adults' peak hip flexion (32.5°) and peak swing knee flexion (63.2° plus two standard deviations of 4.0°) at once, from Fukuchi et al.'s (2018) public dataset. The band is as stiff as pulls 160 N at the deepest lean of standing up or sitting down. The harness link opens at 180 N per cord, half the shoulders' comfort limit, as both cords hang from them. The 160 N is nine tenths of that. The band's tubes are latex tubing, 9.7 mm across with a 3.1 mm bore (Perry and Rathod 2019), which gives back 97% of its stretch's energy. Its modulus is taken at the low end of natural rubber's 1 to 6 MPa (Talukder and Jo 2025), so a band never has too few tubes. Each band stretches at most its own length. The rope is the thinnest HMPE rope in the library at least 10 times the harness link's pull, twice the 5 that ASME B30.9 asks of synthetic rope slings. Seated upright, each cord pulls about 86 to 89 N. To sit a long while, the wearer pulls the tabs and hooks back on before standing. Sitting back with the legs stretched out (the hips at 70°, the knees at 45°) leaves the cords loose to hook on.
4. **Standing up the natural way.** Standing up has four phases (Schenkman et al. 1990). The shin muscle leads the lean forward. The back muscles, then the thigh's front and back and the buttock, take the weight around seat-off. The calf muscles come last, holding the body over the feet (Goulart and Valls-Solé 1999; Tebbache and Hamaoui 2021). The cords follow the same order. They stretch while the wearer leans, pull most just after the hips leave the seat, when the knees and hips work hardest, and give their stretch back as the chest lifts. The standard tries the usual rise and eight techniques: the feet as usual or drawn back until the shanks lean 25° (Janssen et al. 2002), and a lean of 35° to 50° by seat-off (Kinoshita et al. 2015 measured 32 ± 5°). Each technique takes 3 s, since past 2.5 s the peaks change little (Yoshioka et al. 2009). The standard keeps those whose floor push stays between heel and toe after seat-off, and picks the one that leaves the most strength in hand at whichever joint works harder. Feet drawn back lower what the hips must give, and leaning further moves load from the knees to the hips (Yoshioka et al. 2007). With the chosen technique and the cords, the wearer uses 87 to 93% of their knee strength and 83 to 89% of their hip strength: they stand up by themselves. Their back muscles still carry 54 to 65% of what the usual rise asks of them, so the core stays in use. To sit down, the wearer is taught to lean the chest 12° forward, then bend the knees. The descent is the rise backwards, as long as Kerr et al. (1997) measured (1.97 s against 1.91 s to stand).
5. **Steadying the legs and falls.** To stand still, the wearer moves each slide to Steady. The slide clamps the rope at the belt, so the short stiff band pulls from 5° of knee bend. A knee giving way is simulated as the knee's muscles giving nothing for 0.3 s while standing, with the body's bend worked forward from the forces. Steady catches it within 20°, about what a knee bends taking the weight at each step of walking (Fukuchi et al. 2018), without opening the shank link. That link is set a quarter over what the catch pulls, at most 480 N. In Rise the cords are loose standing and do not catch it; without the suit the wearer drops. The monitor calls the overseer when a knee gives way in Steady or in Rise. Before walking, the slides go back to Rise. A wearer who stops part way up sits back with the cords on; pulling the tabs part way up would leave them more than their strength. In a fall the cords neither hold nor push, and the monitor calls the overseer. Reaching to the floor seated pulls past the links' limit, and the links open first.
6. **Training and weaning.** Resistance training adds 33% at older adults' knees and 29% at their hips (Peterson et al. 2010), and eight weeks of practice change how older adults stand up (Schot et al. 2003). After training, standing up with the band as fitted takes 65 to 70% of the knee's strength and 64 to 69% of the hip's. That is within what healthy older adults use, 73% and 88% (Samuel et al. 2013). The clinician steps the wearer down to bands two thirds and a third as stiff while they stay within it. With the technique alone and no suit, the trained wearer stands up using 72 to 76% at the knee and 82 to 90% at the hip.
7. **Controls, alerts and repairs.** The roles, what each sees and may do, each fault drilled through the monitor with what it raised, and how each is repaired (below).
8. **Putting it on.** Every step of putting the suit on and taking it off is done seated and in front of the body, since a wearer who cannot stand unhelped cannot stand to put it on. It takes about 4 minutes. The self-check runs each time.
9. **Pass or fail and design code.** Every check in one list, with what would make each failure pass.

## Controls and the monitor

The wearer controls the suit with their own hands and body. The slides and tabs sit beside the hips, where the hands rest seated and standing, and nothing needs power to work. The monitor on the harness has motion units, a strain gauge on each cord, and a switch on each slide, tab and link, on a coin cell. It drives nothing: it tells the overseer's tablet what is happening and buzzes. `src/measure/hips/suit.ts` holds the cords and the monitor, and every scenario runs through them 100 steps a second.

| Role | Sees | May | May not |
|---|---|---|---|
| Wearer | The slides and tabs by touch; the monitor's buzz | Stand up and sit down; slide each cord to Steady and back; pull a tab; hook a cord back on | Change a band or the fit |
| Overseer | The tablet: each cord's pull and slide, the alerts, the log | Pull a tab when beside the wearer; hook a cord on; refit a slipped strap to its marks; call for help | Change a band grade or the fit; sign off a repair |
| Clinician | All that, the strength tests and each day's stand-ups, tries and alerts | Teach the technique; fit the suit and mark the straps; set the band grade and training plan | Sign off a repair to a cord, band or link |
| Technician | The log, the self-check, each band's and link's history | Replace bands, ropes, links, straps and the coin cell; sign off a repair once the self-check passes | Change the band grade or training plan |

On the tablet, **Pressed by** says who is pressing, and each role makes only its own presses: the wearer slides, pulls the tabs and hooks the cords on; the overseer pulls the tabs and hooks the cords on; the clinician presses nothing; the technician signs off a repair.

| Alert | When | Who puts it right | Repair |
|---|---|---|---|
| Fall | The trunk tipping 15° back or 75° forward, or turning faster than 150° a second, with the hips off the seat; the overseer is called | Overseer, then technician | See to the wearer; a technician looks over the frames, cords and links |
| Two tries | The hips leave the seat and are back within 1.5 s, twice; the overseer is called | Overseer, then clinician | Help the wearer rest; the clinician goes over the technique or a stiffer grade |
| Knee gave way | Standing, the trunk within 10° of upright, a knee bending past 10° at 35° a second; the overseer is called | Overseer, then clinician | Check on the wearer; the clinician decides on Steady standing still |
| Cord carries nothing | A cord that should pull 40 N or more carries under 30% of it for 0.2 s | Technician | Seat the rope on its arcs or replace the cord; self-check |
| Band wearing, or a tube torn | A cord carries 30 to 80% of what it should for 0.2 s; each cord is judged on its own | Technician | Replace the band, or both, with the grade's; self-check |
| Strap slipped | A cord starts pulling 2 cm or more later than fitted | Overseer | Refit the strap to its marks, seated |
| Link opened | A breakaway link's switch | Wearer or overseer | Sit back, legs out, press the link closed |
| Cord let go | A pull-tab's switch | Wearer | Sit back, legs out, hook the cord on |
| Coin cell low | 10% left | Wearer or overseer | Change the cell; the cords work without it |
| Tablet out of touch | The link drops | Overseer | Bring the tablet in range; the cords work without it |

A cord hooks back on only while its path is within 5 mm of its slack: hooking it on under pull takes more than hands can give. A cord let go, or whose link opened, closes its alert once it is hooked back on. Any other alert stays open until a technician signs off the repair, once the self-check passes; the sign-off hooks no cord on. A fault that comes back raises its alert again. Standing up and sitting down the taught way raise no alert, so an overseer is never called for nothing.

## The simulated wearers

Three simulated adults, each with 70% of a healthy older adult's leg strength: small (1550 mm, 55 kg), middling (1700 mm, 72 kg) and large (1880 mm, 100 kg). They are simulated people, not real ones. Each wearer's design passes every check. The large wearer chose a 40° lean, the others 45°. The large wearer's Steady band is the stiffest (8500 N/m), so its shank link opens at 400 N and its shank cuff is 120 mm wide. After training, the large wearer stays within healthy shares at the band as fitted and at two thirds, not at a third.

## How standing up is worked

`src/measure/hips/rise.ts` cuts the lifelike body into five segments in the side view: the feet on the floor, the shanks, the thighs, the pelvis, and the trunk with the head and arms. Each has the length, mass, centre of mass and radius of gyration the lifelike body gives it, with the suit's parts added where they ride. The rise follows the four phases (Schenkman et al. 1990). The trunk and pelvis tip forward while the hips stay on the seat. The hips leave the seat at the deepest lean, then travel to standing by minimum-jerk curves (Flash and Hogan 1985), with the legs following from where the hips are. The trunk leans just as far as keeps the whole body's centre of mass on a smooth path over the feet. The joint moments are worked by Newton-Euler from the top down, with the seat carrying the trunk, pelvis and half the thighs until seat-off. The knee and hip peaks sum to within a quarter of the 1.53 N·m/kg Yoshioka et al. (2007) worked as the least standing up needs. Sitting back with the legs stretched out keeps the hips where they sit while the feet slide forward along the floor.

The wearer's strength at each joint is what the usual rise asks of their own body, divided by the share healthy older adults use, times their strength share. Their effort at each moment is what the joint must make, less the cords' pull times its lever, over that strength. Each leg takes the lesser of the two cords' pulls. A band shortening pulls by its return share of what it pulled stretching, for rubber's hysteresis.

## Design calls

The captain asked for this work to go on without waiting for approval, so these calls were made and recorded here rather than asked:

- The captain then asked that the suit use no motors, low cable tension and light parts, stay out of the way, and follow how people stand up and walk, so that with training the wearer gets up by themselves. An earlier draft with two drives and a battery was replaced by this passive suit.
- The cords run to a chest harness so lifting the chest, the captain's cue, is what shortens them. The back panel holds them off the low back so the back is helped too, while the wearer's own back still does most of the work.
- The slack is set by walking, not by sitting: a slack long enough to leave the cords loose seated upright would give the knees almost nothing, since the knee works hardest just after seat-off, when the lean has already eased. Seated upright the cords pull about 86 to 89 N each, so the wearer pulls the tabs to sit a while; sitting back with the legs out loosens them to hook on.
- Rise does not catch a knee giving way; Steady does. One band cannot be both loose for walking and tight enough to catch.
- A wearer who stops part way up sits back with the cords on. Letting go part way up would ask more than their strength, so the tabs are for a cord doing harm.
- Sitting down is taught with a small lean first, so the monitor can tell sitting down from a knee giving way.
- The interface follows the arm and hand standards' panels; no separate preview was made first.

## Limits

- The movement is scripted from the four phases and the balance rule, not optimised. Only the knee giving way is worked forward from the forces. A fall's movement is scripted, for the monitor's response only.
- Both legs move together in the side view and share the moments equally. Walking is checked from its peak joint angles, not animated, and stairs are not modelled.
- The rubber's modulus is assumed at the low end of its range, and there is no fatigue data for these bands. Bands are replaced on the monitor's wear alert.
- The armrest width is a "should" in a draft standard. The frames' and straps' masses are estimates for parts of their kind.
- Skin pressure takes each strap's force over half its girth; real pressure peaks over bone.

## Tests

- `src/measure/hips/rise.test.ts`: standing up keeps the weight over the feet and asks about what people need; sitting down leans before the knees bend; a stop part way up goes back smoothly.
- `src/measure/hips/standard.test.ts`: every simulated wearer passes every check; the checks the captain's words ask for are there; each strap is checked sitting hooked on; the design code follows the wearer.
- `src/measure/hips/scenarios.test.ts`: the cords hook on sitting back with the legs out and not sitting upright; a fall reports no share of the wearer's strength and is played away from the chair; the tablet's alerts close when the fault is put right and a let-go raises a new alert each time; a knee giving way calls the overseer in Steady and in Rise, and is shown without the suit only in the scenario without it.
- `src/measure/hips/HipsSimBar.test.tsx`: the overseer's tablet lets each role make only its own presses, signs off a repair when a technician presses it, and says when the wearer's body could not be loaded.
- `src/measure/hips/HipsLayer.test.ts`: the view draws the body, the suit and its labels once the body has loaded, draws nothing and says so when it cannot be loaded, and tries the body again when a wearer is next shown.
- `src/measure/hips/worn.test.ts`: for each simulated wearer, the drawn suit leaves the seat and the front and top of the thighs free, and each drawn cord lengthens seated by what the standard works out.
- `e2e/journeys/hips-standard.ts` (the `hips-standard` journey of the [design acceptance gate](design-acceptance-gate.md)): the middling wearer from the body outline through every step, read off the tablet as each scenario plays on the worn body; and the small and large wearers' designs, each passing, with their own design codes.

## Sources

- Schmidt K, et al. The Myosuit: bi-articular anti-gravity exosuit that reduces hip extensor activity in sitting transfers. Front. Neurorobot. 11:57, 2017. doi:10.3389/fnbot.2017.00057
- Yandell MB, Ziemnicki DM, McDonald KA, Zelik KE. Characterizing the comfort limits of forces applied to the shoulders, thigh and shank to inform exosuit design. PLoS One 15(2), 2020. doi:10.1371/journal.pone.0228536
- Kermavnar T, Power V, de Eyto A, O'Sullivan LW. Computerized cuff pressure algometry as guidance for circumferential tissue compression for wearable soft robotic applications: a systematic review. Soft Robotics 5(1), 2018. doi:10.1089/soro.2017.0046
- Samuel D, Rowe P, Nicol A. The functional demand (FD) placed on the knee and hip of older adults during everyday activities. Arch. Gerontol. Geriatr. 57(2), 2013. doi:10.1016/j.archger.2013.03.003
- Schenkman M, Berger RA, Riley PO, Mann RW, Hodge WA. Whole-body movements during rising to standing from sitting. Phys. Ther. 70(10):638-648, 1990. doi:10.1093/ptj/70.10.638
- Janssen WG, Bussmann HB, Stam HJ. Determinants of the sit-to-stand movement: a review. Phys. Ther. 82(9):866-879, 2002. doi:10.1093/ptj/82.9.866
- Kinoshita S, Kiyama R, Yoshimoto Y. Effect of handrail height on sit-to-stand movement. PLoS One 10(7):e0133747, 2015. doi:10.1371/journal.pone.0133747
- Yoshioka S, Nagano A, Himeno R, Fukashiro S. Computation of the kinematics and the minimum peak joint moments of sit-to-stand movements. BioMed. Eng. OnLine 6:26, 2007. doi:10.1186/1475-925X-6-26
- Yoshioka S, Nagano A, Hay DC, Fukashiro S. Biomechanical analysis of the relation between movement time and joint moment development during a sit-to-stand task. BioMed. Eng. OnLine 8:27, 2009. doi:10.1186/1475-925X-8-27
- Goulart FR, Valls-Solé J. Patterned electromyographic activity in the sit-to-stand movement. Clin. Neurophysiol. 110(9):1634-1640, 1999. doi:10.1016/S1388-2457(99)00109-1
- Tebbache N, Hamaoui A. Effect of seat backrest inclination on the muscular pattern and biomechanical parameters of the sit-to-stand. Front. Hum. Neurosci. 15:678302, 2021. doi:10.3389/fnhum.2021.678302
- Kerr KM, White JA, Barr DA, Mollan RA. Analysis of the sit-stand-sit movement cycle in normal subjects. Clin. Biomech. 12(4):236-245, 1997. doi:10.1016/S0268-0033(96)00077-0
- Fukuchi CA, Fukuchi RK, Duarte M. A public dataset of overground and treadmill walking kinematics and kinetics in healthy individuals. PeerJ 6:e4640, 2018. doi:10.7717/peerj.4640
- Peterson MD, Rhea MR, Sen A, Gordon PM. Resistance exercise for muscular strength in older adults: a meta-analysis. Ageing Res. Rev. 9(3):226-237, 2010. doi:10.1016/j.arr.2010.03.004
- Schot PK, Knutzen KM, Poole SM, Mrotek LA. Sit-to-stand performance of older adults following strength training. Res. Q. Exerc. Sport 74(1):1-8, 2003. doi:10.1080/02701367.2003.10609058
- Lindemann U, Krespach J, Daub U, Schneider M, Sczuka KS, Klenk J. Effect of a passive exosuit on sit-to-stand performance in geriatric patients measured by body-worn sensors. Sensors 23(2):1032, 2023. doi:10.3390/s23021032
- Kong HH, Lee C, Moon J, Kim D, Seo HS, Shin H. Changes in multiple domains of physical performance between assessments without and with a lightweight multi-joint passive elastic exosuit. J. Clin. Med. 15(23):9427, 2026. doi:10.3390/jcm15239427
- Lee H, Kim SH, Park HS. A fully soft and passive assistive device to lower the metabolic cost of sit-to-stand. Front. Bioeng. Biotechnol. 8:966, 2020. doi:10.3389/fbioe.2020.00966
- Perry JC, Rathod A. Energy density and hysteresis comparison in natural rubber tube springs for wearable exoskeleton applications. IEEE Int. Conf. Rehabil. Robot. 2019:21-27. doi:10.1109/ICORR.2019.8779400
- Talukder A, Jo J. Elastic textile-based wearable modulation of musculoskeletal load. Wearable Technol. 6:e11, 2025. doi:10.1017/wtc.2025.2
- Flash T, Hogan N. The coordination of arm movements: an experimentally confirmed mathematical model. J. Neurosci. 5(7), 1985.
- U.S. Department of Justice. 2010 ADA Standards for Accessible Design, 306.3.3.
- Human Factors and Ergonomics Society. BSR/HFES 100-2026 (draft), Human factors engineering of computer workstations, 5.19.7.
- ASME B30.9, Slings.
