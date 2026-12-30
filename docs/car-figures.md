# MF-1 car figures

MF-1 is the sample car this project designs and simulates: a five-door compact hatchback with MF16, a 1.6 litre naturally aspirated port-injected inline-4, a six-speed manual transaxle and front-wheel drive. This page collects the published figures its design and simulation start from, each with its source.

Nothing here was measured on a car. A *derived* figure is arithmetic on the cited ones, shown in its note. A note that says *search summary* means the page itself was not read, only a search result quoting it; treat those as unconfirmed. *Read again* marks a figure checked on its source while this page was written. Where two sources disagree, the row says so and [Where sources disagree](#where-sources-disagree) says which value the design uses and why.

The regulations and standards cited here are also read-only entries of the [reference index](reference-index.md), in `data/vehicle-references.seed.json`. They are pointers, not findings that one applies or is met. Units follow [units](units.md): N·m, kW, mm, kg, °C.

## Comparable engines

None of these is MF16. They bracket what a production 1.6 litre port-injected engine gives.

MF16 was laid out to give 88 kW near 6000 rpm and 155 N·m near 4000 rpm, with a peak brake thermal efficiency near 36 %. These are targets, not results: they were set so that MF16's mean effective pressure, 11.0 bar at peak power and 12.2 bar at peak torque, sits inside the comparables' range below. The figures on this page derived from 88 kW, 155 N·m or 36 % derive from these targets.

Simulated, MF16 gives 90.0 kW at 6250 rpm and 154 N·m at 4750 rpm, mean effective pressures of 10.8 and 12.1 bar, with a best brake efficiency of 35.1 %. Those figures, what the simulation leaves out, and where they differ from the targets are in [the engine, simulated](car.md#the-engine-simulated).

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Toyota 3ZZ-FE bore × stroke | 79.0 × 81.5 | mm | [Toyota ZZ engine (Wikipedia)](https://en.wikipedia.org/wiki/Toyota_ZZ_engine) | 1598 cc, the same bore and stroke as MF16. Read again. |
| Toyota 3ZZ-FE power, torque | 81 at 6000 rpm; 150 at 4400 rpm | kW; N·m | [Toyota ZZ engine (Wikipedia)](https://en.wikipedia.org/wiki/Toyota_ZZ_engine) | Read again. Built 2000 to 2012. |
| Toyota 1ZZ-FE valves (1.8 L sibling, same 79.0 mm bore) | intake 32.0, exhaust 27.5; lift 9.3 and 8.4 | mm | [motorreviewer, Toyota 1ZZ-FE](https://www.motorreviewer.com/engine.php?engine_id=160) | Read again. 0.41 and 0.35 of bore (derived). |
| Toyota 1ZR-FE bore × stroke | 80.5 × 78.5 | mm | [Toyota ZR engine (Wikipedia)](https://en.wikipedia.org/wiki/Toyota_ZR_engine) | 1598 cc. Read again. |
| Toyota 1ZR-FE compression ratio | 10.2 | :1 | [Toyota ZR engine (Wikipedia)](https://en.wikipedia.org/wiki/Toyota_ZR_engine) | Read again. |
| Toyota 1ZR-FE power, torque | 91 at 6400 rpm; 153 at 5200 rpm | kW; N·m | [Toyota ZR engine (Wikipedia)](https://en.wikipedia.org/wiki/Toyota_ZR_engine) | Read again; net rating. |
| Toyota ZR cam phaser range | 55 intake, 40 exhaust | ° crank | [toyota-club.net, ZR engines](https://toyota-club.net/files/faq/12-11-01_faq_zr-engine_eng.htm) | Search summary; the page now answers 404 and the web archive holds no copy. Not used by the design. |
| Hyundai Gamma 1.6 MPi bore × stroke | 77.0 × 85.4 | mm | [Hyundai Gamma engine (Wikipedia)](https://en.wikipedia.org/wiki/Hyundai_Gamma_engine) | 1591 cc. |
| Hyundai Gamma 1.6 MPi compression ratio | 10.5; 11.0 for a later version | :1 | [Hyundai Gamma engine (Wikipedia)](https://en.wikipedia.org/wiki/Hyundai_Gamma_engine) | The page's table and text disagree. |
| Hyundai Gamma 1.6 MPi power, torque | 97 to 99 at 6300 rpm; 157 at 4850 rpm | kW; N·m | [Hyundai Gamma engine (Wikipedia)](https://en.wikipedia.org/wiki/Hyundai_Gamma_engine) | Text gives 123 to 134 PS at 6000 to 6300 rpm and 151 to 157 N·m. Dual cam phasers. |
| VW EA211 1.6 MPI power, torque | 81 at 5800 rpm; 155 at 3800 to 4000 rpm | kW; N·m | [Volkswagen EA211 engine (Wikipedia)](https://en.wikipedia.org/wiki/Volkswagen_EA211_engine) | 76.5 × 86.9 mm seen only in a list row; it gives 1598 cc (derived), so it fits the 1.6. Compression 10.5 from one page. |
| Honda L15 bore × stroke, compression | 73.0 × 89.4; 10.4 to 10.8 | mm; :1 | [Honda L engine (Wikipedia)](https://en.wikipedia.org/wiki/Honda_L_engine) | 1497 cc; 10.4 for L15A, 10.8 for i-DSI. |
| Toyota 2NR-FKE bore × stroke, compression | 72.5 × 90.6; 13.5 | mm; :1 | [toyota-club.net, NR engines](https://toyota-club.net/files/faq/13-01-01_faq_nr-engine_eng.htm) | 1496 cc, run on a late-closing intake cycle. |
| Toyota 2NR-FKE power, torque | 80 (109 PS) at 6000 rpm; 136 at 4400 rpm | kW; N·m | [toyota-club.net, NR engines](https://toyota-club.net/files/faq/13-01-01_faq_nr-engine_eng.htm) | Japanese rating on RON 91 fuel. |
| Mean effective pressure at peak torque | MF16 target 12.2; comparables 11.4 to 12.4 | bar | [ZZ](https://en.wikipedia.org/wiki/Toyota_ZZ_engine), [ZR](https://en.wikipedia.org/wiki/Toyota_ZR_engine), [Gamma](https://en.wikipedia.org/wiki/Hyundai_Gamma_engine), [EA211](https://en.wikipedia.org/wiki/Volkswagen_EA211_engine), [NR](https://toyota-club.net/files/faq/13-01-01_faq_nr-engine_eng.htm) | Derived: 4π·T / displacement. 2NR-FKE 11.4, 3ZZ-FE 11.8, 1ZR-FE 12.0, EA211 12.2, Gamma 12.4. |
| Mean effective pressure at peak power | MF16 target 11.0; comparables 10.1 to 11.6 | bar | [ZZ](https://en.wikipedia.org/wiki/Toyota_ZZ_engine), [ZR](https://en.wikipedia.org/wiki/Toyota_ZR_engine), [Gamma](https://en.wikipedia.org/wiki/Hyundai_Gamma_engine), [EA211](https://en.wikipedia.org/wiki/Volkswagen_EA211_engine) | Derived: 120·P / (displacement · rpm). 3ZZ-FE 10.1, EA211 10.5, 1ZR-FE 10.7, Gamma 11.6. |

## Engine efficiency

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Toyota 2NR-FKE peak brake thermal efficiency | 38 | % | [MONOist, Corolla engine article](https://monoist.itmedia.co.jp/mn/spv/1503/31/news034_2.html) | Search summary only; compression 13.5. |
| Toyota Dynamic Force 2.0 L peak brake thermal efficiency | 40 | % | [Toyota TNGA powertrain](https://global.toyota/en/mobility/tnga/powertrain2018/engine/) | Direct and port injection, compression 13.0. An upper bound for MF16, not a match. |
| Brake specific fuel consumption at 36 % on E10 | about 242 | g/kWh | [Directive (EU) 2018/2001, Annex III](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32018L2001) | Derived: 3600 / (0.36 × 41.3 MJ/kg). On 43 MJ/kg petrol it is 233. No maker publishes one for a 1.6 L port-injected engine. |
| Toyota Camry 2.5 L (2018) peak brake thermal efficiency | 39.8 | % | [EPA benchmark, SAE 2019-01-0249](https://www.epa.gov/sites/default/files/2020-08/documents/sae-2019-01-0249.pdf) | Read. Compression 13, port and direct injection, cooled exhaust gas recirculation; near 2500 rpm and 7 bar. An upper bound. |
| Mazda SkyActiv 2.0 L (2014) brake thermal efficiency | above 36 over a broad range; above 37 in a small region | % | [EPA benchmark, SAE 2016-01-1007](https://www.epa.gov/sites/default/files/2016-10/documents/2016-01-1007-benchmark-hil-operat-2014-mazda-skyactiv-2.0l.pdf) | Read. Compression 13, direct injection. |
| Toyota 1.3 L late-closing intake engine, maximum thermal efficiency | 38 | % | [Toyota, 2014 engines release](https://global.toyota/en/detail/1693527) | Read. Compression 13.5; "based on in-house calculations". |
| Saturn four-cylinder (a 1991 paper), best fuel use | 252 | g/kWh | [MIT 2.61 lecture 2](https://ocw.mit.edu/courses/2-61-internal-combustion-engines-spring-2017/cf3aaf55ae71710c9bfd3056515b9b67_MIT2_61S17_lec2.pdf), from SAE 910676 | Read off the map's best island. About 33 % on 43 MJ/kg petrol (derived). |
| Carburetted four-cylinder, least fuel use measured | 274 | g/kWh | [Hamada and others 2022, IJAME 19(4)](https://journal.ump.edu.my/ijame/article/download/5457/2637) | Read. Its highest mean effective pressure was 9.4 bar at 2500 rpm. |

Simulated, MF16's best is 248 g/kWh on E10, 35.1 %: better than the Saturn of 1991 and under the 37 to 40 % of the engines with 13 to 1 compression. No map of a port-injected 1.5 to 2.0 L engine was found to hold it against.

## Engine model coefficients

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Chen-Flynn friction, Reitz set | FMEP = C + PF·Pmax + MPSF·Sp + MPSSF·Sp²; C 0.25, PF 0.005, MPSF 0.1, MPSSF 0 | bar; Pmax in bar, Sp in m/s | [Reitz, Princeton CEFRC 2018, hour 3](https://cefrc.princeton.edu/sites/g/files/toruqf1071/files/reitz_princeton-day1-hour3-2018.pdf) | Cites SAE 650733. The simulation uses this set unchanged. MF16's Sp is 16.3 m/s at 6000 rpm and 17.7 at 6500 (derived: 2 · stroke · rpm / 60). Simulated at full load it gives 1.0 bar at 2000 rpm, 1.6 at 4000 and 2.2 at 6000. |
| Friction measured on a 1.6 L four-cylinder | total 1.45 at 1800 rpm and 2 bar, 1.05 at 1800 rpm and 6 bar, 1.8 at 3600 rpm and 4 bar; of which pumping 0.6, 0.2 and 0.5 | bar | [MIT 2.61 lecture 19](https://ocw.mit.edu/courses/2-61-internal-combustion-engines-spring-2017/ad971a51c4a7f2db8a20f9570c870f0d_MIT2_61S17_lec19.pdf), Heywood figure 13-1 | Read off a bar chart. The simulation gives 1.47, 1.29 and 2.03 at the same points, of which pumping 0.64, 0.37 and 0.64: close at light load, and higher in pumping at the other two. |
| Friction of two turbocharged gasoline engines, without pumping | at most 1.18 (1.8 L, motored, 5000 rpm) and 1.40 (2.0 L, high load) | bar | [Knauder and others 2019, Lubricants 7(12):105](https://www.mdpi.com/2075-4442/7/12/105/htm) | Read. At 70 °C. MF16's simulated 1.9 bar at 5000 rpm and full load is above both, so the simulation does not flatter the engine here. |
| Chen-Flynn friction, x-engineer set | FMEP = A + B·Pmax + C·Sf + D·Sf²; A 0.3, B 0.006, C 0.05, D 0.00085; Sf = ω·S/2 | bar; Pmax in bar, Sf in m/s (ω in rad/s, S the stroke in m) | [x-engineer, FMEP](https://x-engineer.org/mechanical-efficiency-friction-mean-effective-pressure-fmep/) | The same form on a speed factor instead of mean piston speed: Sf is π/2, about 1.57, times Sp. MF16's Sf is 17.1 m/s at 4000 rpm (derived). See below. |
| Pumping mean effective pressure | 0.4 | bar | [Reitz, Princeton CEFRC 2018, hour 3](https://cefrc.princeton.edu/sites/g/files/toruqf1071/files/reitz_princeton-day1-hour3-2018.pdf) | A model input at one point, not a speed correlation. Not used: the simulation works pumping out from the pressure on the piston over the exhaust and intake strokes. |
| Full-load total friction, spark ignition | 0.97 + 0.15·(N/1000) + 0.05·(N/1000)² | bar; N in rpm | [Engine-Simulation issue 36](https://github.com/thegoodcorg/Engine-Simulation/issues/36) | Second-hand from one place, which attributes it to Heywood eq. 13.15; the textbook was not read. 1.87 bar at 3000 rpm, 3.67 at 6000 (derived). |
| Sandoval-Heywood friction | component model: rings, crank, valve train, pumping, accessories | — | [SAE 2003-01-0725](https://saemobilus.sae.org/papers/improved-friction-model-spark-ignition-engines-2003-01-0725) | Abstract only; coefficients not read. |
| Wiebe burn shape | a 5, m 2; duration 40 to 80 | 1; ° crank | [Shivapuji and Dasappa 2013](https://cgpl.iisc.ac.in/dasappa/img/pdf/journals/Experiments%20and%20zero%20D%20modeling%20studies%20using%20specific%20Wiebe%20coefficients%20for%20producer%20gas%20as%20fuel.pdf) | Called typical for hydrocarbon fuels. The simulation uses a 5, m 2 and 60° at every speed and load. |
| Wiebe a for a chosen end of burn | 2.3026 for 90 %; 6.9078 for 99.9 % | 1 | [Alam 2021](https://depcik.ku.edu/sites/depcik/files/images/Alam2021.pdf) | Search summary. a = −ln(1 − burned fraction), so a 5 is 99.3 % burned. |
| Wiebe fitted to a supercharged gas engine | a 10.2 to 18.8, m 1.87 to 2.53; about 80 | 1; ° crank | [Palermo, combustion modelling](https://iris.unipa.it/bitstream/10447/562835/4/innovative_MFB_function-revised.pdf) | Other fuel and boost; shows the spread of fitted values. |
| Woschni heat transfer | h = 3.26·D^−0.2·p^0.8·T^−0.53·w^0.8; w = C1·Sp + C2·(Vd·T1/(p1·V1))·(p − pmot); C1 6.18 gas exchange, 2.28 otherwise; C2 0 compression, 0.00324 combustion and expansion | W/(m²·K); D in m, p in kPa, T in K; C2 in m/(s·K) | [libICEpost Woschni model](https://libice-post.readthedocs.io/en/latest/autoapi/libICEpost/src/engineModel/HeatTransferModel/Woschni/index.html) | C1 confirmed in [Colorado State engine heat transfer notes](https://www.engr.colostate.edu/~allan/heat_trans/page7a/page7a.html). Swirl adds 0.417 or 0.308 × swirl ratio to C1. |
| Douaud-Eyzat ignition delay | τ = 17.68·(ON/100)^3.402·p^−1.7·exp(3800/T) | ms; p in atm, T in K | [SAE 780080](https://saemobilus.sae.org/papers/four-octane-number-method-predicting-anti-knock-behavior-fuels-engines-780080) | Search summaries only; the paper is sold. Used with the Livengood-Wu integral; fitted on octane 80 to 100. The simulation uses octane 95. |
| Ignition delay fitted to an engine | 1.07 times the correlation; knock counted only if the integral reaches 1 before the pressure peaks | 1 | [Kasseris 2011, MIT thesis](https://dspace.mit.edu/handle/1721.1/69496) | Read. A 2.0 L turbocharged engine, compression 9.2, port injection of RON 97 gasoline knocked where the correlation said octane 99: (99/97)^3.402 is 1.07 (derived). The simulation uses both, and takes the peak to be the one the burn itself makes: with a spark after top dead center that peak can be lower than the pressure at the spark. |
| Gasoline ignition delay measured in a shock tube | 0.47 to 1.55 times the correlation | 1 | [Gauthier, Davidson and Hanson 2004](https://www.slideshare.net/moisescosta35/gauthier2004) | Five points at 902 to 986 K and 24 to 61 atm, read from a copy by a tool, not seen; the ratio is derived with octane 91. It bounds how far the correlation can be off. |
| Ratio of specific heats of the cylinder gas | γ = 1.3678 − 8.13×10⁻⁵·(T − 300) | 1; T in K | [Klein 2007, Linköping thesis, table 3.1](https://liu.diva-portal.org/smash/get/diva2:24199/FULLTEXT01.pdf) | Read. Nominal values for a spark-ignition engine. The simulation uses it for every gas in the cylinder. |
| Mean cylinder wall temperature, firing | 440 | K | [Klein 2007, Linköping thesis, table 3.1](https://liu.diva-portal.org/smash/get/diva2:24199/FULLTEXT01.pdf) | Read. The simulation uses it at every speed and load. |
| Intake gas temperature | about 320 | K | [MIT 2.61 lecture 18](https://ocw.mit.edu/courses/2-61-internal-combustion-engines-spring-2017/df96f507776900c0dde50a4b50f422ce_MIT2_61S17_lec18.pdf), Heywood figure 12-1 | Read. The simulation takes the mixture to reach the intake valve at 320 K. |
| Valve discharge coefficient | 0.6 | 1 | [Colorado State, intake flow](https://www.engr.colostate.edu/~allan/fluids/page4/page4.html) | Read: "a representative value", on the curtain area π × valve diameter × lift. |
| Combustion efficiency, spark ignition | 97 to 98 | % | [MIT 2.61 lecture 6](https://ocw.mit.edu/courses/2-61-internal-combustion-engines-spring-2017/79a4fb328edcbb374b313f305396bd6a_MIT2_61S17_lec6.pdf) | Read. The simulation uses 97.5 %; the rest leaves as unburned fuel. |
| Net power test atmosphere | 298 K; 99 kPa of dry air | K; kPa | [UN Regulation No. 85, paragraph 5.2](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:42014X1107(01)) | Read. The simulation breathes this air. |
| Exhaust back pressure | mufflers about 6; recommended maximum 20 for 50 to 500 kW engines | kPa | [DieselNet, engine exhaust back pressure](https://www.dieselnet.com/tech/diesel_exh_pres.php) | Read; written for diesel engines. The simulation assumes 20 kPa after the exhaust port and 2.5 kPa lost before the manifold at 0.1 kg/s, MF16's flow near peak power, both growing with the square of the flow. Neither is a published gasoline figure. |
| Fuel vapor molar mass | 93 | g/mol | none | An assumption. It sets how much air the fuel vapor displaces in the port, about 2 % of the charge. |

## Body and aerodynamics

The VW Golf VIII is the closest published match: 4284 × 1789 × 1456 mm on a 2636 mm wheelbase, against MF-1's 4300 × 1790 × 1450 on 2640.

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Golf VIII drag coefficient | 0.275 | Cd | [Volkswagen Golf Mk8 (Wikipedia)](https://en.wikipedia.org/wiki/Volkswagen_Golf_Mk8) | Golf VII 0.29 on the same page. |
| Golf VIII drag area | 0.61 | m² | [Volkswagen Golf Mk8 (Wikipedia)](https://en.wikipedia.org/wiki/Volkswagen_Golf_Mk8) | MF-1's target 0.29 × 2.21 is 0.64; built up from its shape, 0.304 × 2.21 is 0.67 (derived). |
| Golf VIII frontal area | 2.21 | m² | [Volkswagen newsroom, Golf technical data (web archive copy of 6 February 2026)](https://web.archive.org/web/20260206201946/https://www.volkswagen-newsroom.com/en/the-new-golf-international-vehicle-presentation-5609/the-technical-data-of-the-new-golf-5626) | Read again on the archived copy; the live page now answers 404. The same table gives Cd 0.275 and 4284 × 1789 × 1456 mm. 0.275 × 2.21 = 0.61 matches the drag area. |
| Golf VIII kerb mass | 1255 to 1465 | kg | [Volkswagen Golf Mk8 (Wikipedia)](https://en.wikipedia.org/wiki/Volkswagen_Golf_Mk8) | By engine. MF-1's 1250 is at the light end. |
| Drag rating method | Cd = 0.16 + 0.0095 × (sum of nine zone ratings) | Cd | [hpwizard, vehicle aerodynamics](https://hpwizard.com/aerodynamics.html) | Read again. After Fenton, *Handbook of Vehicle Design Analysis*, 1996, pp. 336 to 337, and the MIRA method, whose paper's abstract gives it about ±7 % ([SAE 690189](https://saemobilus.sae.org/content/690189), search summary; the paper is sold). The nine zones are the first nine of the rows below. |
| Drag rating method, the base detailed | Cd = wheels + lift-induced + 0.0095 × (sum of twelve ratings) | Cd | [hpwizard, vehicle aerodynamics](https://hpwizard.com/aerodynamics.html) | Read again, in the page's text and in the script that works its calculator. The 0.16 is replaced by three more ratings, skin friction, internal flow and openings, and by the wheel and lift terms below. No accuracy is given for the detailed form. The simulation uses it. |
| Zone forms and their ratings: front | From above: semi-circular 1, well-rounded 2, rounded corners 3 or 4, squared tapered-in 5, squared constant width 6. From the side: low, rounded, sloping up 1; high tapered rounded bonnet 1; low, squared, sloping up 2; high tapered squared bonnet 2; medium height, rounded, sloping up 3; medium height, squared, sloping up 4; high, rounded, flat bonnet 4; high, squared, flat bonnet 5 | rating | [hpwizard, vehicle aerodynamics](https://hpwizard.com/aerodynamics.html) | Read again: the options are text beside the drawings. MF-1: well-rounded (2) and medium height, rounded, sloping up (3). |
| Zone forms and their ratings: cowl and windscreen | Scuttle and wing cross-section: flush, well-rounded sides 1; high scuttle, low wings 2; flush, rounded top wings 3; high scuttle, rounded top wings 3; flush, squared-edge 4; depressed, squared-edge 5. Windscreen from above: full wrap-around 1, wrapped round ends 2, bowed 3, flat 4. Windscreen peak: rounded 1, squared 2, forward-projecting 3 | rating | [hpwizard, vehicle aerodynamics](https://hpwizard.com/aerodynamics.html) | Read again. MF-1: flush, well-rounded sides (1), bowed (3) and rounded (1). |
| Zone forms and their ratings: roof and rear | Canopy from above: tapering to rear 1, constant width 2, tapering to front 3. Rear canopy and boot: fastback at 10° to 20° 1; semi-fastback 2; squared canopy and boot 3; rounded canopy and boot 4; hatchback at 40° to 90° 4; rounded canopy, no boot 5; hatchback at 25° to 35° 6. Lower rear quarters: tapering to rear 1, constant width 2, outward taper 3 | rating | [hpwizard, vehicle aerodynamics](https://hpwizard.com/aerodynamics.html) | Read again. MF-1: tapering to rear (1), hatchback at 40° to 90° (4) and tapering to rear (1). A rear window nearer 30° would rate 6 and add 0.019. |
| Zone forms and their ratings: underbody, skin, cooling, openings | Underbody: flush floor 1; monocoque with a rear engine 2, front-wheel drive 3, front engine and rear or all-wheel drive 4; deep chassis 5. Skin friction: perfectly smooth body with no projecting components 3, with mirrors 4; recessed windows with mirrors 5, and with drip-rails 6; corrugated body 8. Internal flow: best design 0 to worst design 7, typical 4. Openings: closed cockpit 0 to convertible or pick-up 9 | rating | [hpwizard, vehicle aerodynamics](https://hpwizard.com/aerodynamics.html) | Read again. MF-1: flush floor (1), for its underbody panels; perfectly smooth body with mirrors (4); very good design (2), for its grille shutter; and a closed cockpit (0), which adds nothing and is left out of the design file. |
| Drag rating wheel term | C·(W/D)² / ((W/D)² + 0.02) per wheel; C 0.0134 for a fender that covers the whole wheel, 0.0225 for a fender that doesn't cover the side with a flush hubcap, 0.0267 for a fender that doesn't cover the side, 0.0924 for no fender with a flush hubcap, 0.1100 for an open wheel | Cd per wheel | [hpwizard, vehicle aerodynamics](https://hpwizard.com/aerodynamics.html) | Read again. W/D is 205 / 631.9 = 0.324 for 205/55 R16 (derived). MF-1: 0.0267, so 0.0224 a wheel and 0.0897 for four (derived). |
| Lift-induced drag | 0.035 × Cl²; Cl 0.32 for a typical production car | Cd | [hpwizard, vehicle aerodynamics](https://hpwizard.com/aerodynamics.html) | Read again. The page calls it a crude estimate. MF-1: Cl 0.32, an assumption, so 0.0036 (derived). |
| MF-1's drag coefficient, built up | 0.0095 × 23 + 0.08975 + 0.00358 − 0.00795 = 0.3039 | Cd | derived | The eleven zone ratings add up to 23. The last term is the roof spoiler in line with the roof, below. Simulated, 4.8 % above the 0.29 target. |
| Roof spoiler on a simplified hatchback | Without a spoiler 0.265. In line with the roof, about 3 % less; tilted up 5°, the same; tilted up 15°, about 11 % more | Cd | [Cheng and Mansor 2017, MATEC Web of Conferences 90, 01027 (web archive copy)](https://web.archive.org/web/20190430124214id_/https://www.matec-conferences.org/articles/matecconf/pdf/2017/04/matecconf_aigev2017_01027.pdf); [Cheng and Mansor 2017, J. Phys.: Conf. Ser. 822, 012008](https://iopscience.iop.org/article/10.1088/1742-6596/822/1/012008/pdf) | Read, both. Computed flow, not a test, round an Ahmed body with a 35° rear slant and a strip spoiler 30 % as long as the slant. The second paper: "could have a beneficial influence from 0° to 5° pitch angle. Beyond this range, the Cd increases with larger pitch angle". Its table prints the body's own coefficient as 0.0265, a misprint for 0.265. |
| Roof spoiler on MF-1 | −0.0080 at 0°, 0 at 5°, +0.0292 at 15°, on straight lines between | Cd | derived from the row above | An assumption: MF-1 is taken to gain or lose the same drag coefficient as the study's body, 0.265 × −3 %, 0 and +11 %. MF-1's spoiler is set in line with the roof, and the car lab lets it tilt from 0° to 15°. Read off the paper's chart instead, 10° would be near +5 %, close to the straight line's +5.5 %. |
| Drag budget of an older car | forebody 0.055, afterbody 0.14, underbody 0.06, skin 0.025, wheels 0.09, cooling 0.035, trim 0.03; total 0.435; floor 0.195 | Cd | [hpwizard](https://hpwizard.com/aerodynamics.html), after Wong, *Theory of Ground Vehicles*, 1993 | Cars of the 1970s and 1980s; a budget to start from. |
| Wheels and wheelhouses | about 25 | % of drag | [Chalmers publication 185950](https://research.chalmers.se/publication/185950/file/185950_Fulltext.pdf) | Search summary. |
| Sealing the grille | up to −4.6 | % of drag area | [SAE 2019-01-0644 (PMC7153308)](https://pmc.ncbi.nlm.nih.gov/articles/PMC7153308/) | Full-scale rolling-road tunnel, sedans and crossovers. Closing grille shutters gives less. |
| Underbody panels | removing them +2.1 to +4.9; smooth panels −3.2 | % of drag area | [SAE 2019-01-0644 (PMC7153308)](https://pmc.ncbi.nlm.nih.gov/articles/PMC7153308/) | Same tests. |
| Best combined add-ons | 6 to 8 | % of drag area | [SAE 2021-01-0943](https://saemobilus.sae.org/content/2021-01-0943) | Search summary: ride height control, underbody panels and grille shutters. Air curtains about 1 %. |
| Rear wheel skirts, Audi A3 | −0.006 from 0.316 | Cd | [EcoModder forum](https://ecomodder.com/forum/showthread.php/more-data-smooth-wheel-covers-effectiveness-38315-print.html) | Forum, one source. |
| Flat covers on spoked wheels | −3.3 | % of Cd | [EcoModder forum](https://ecomodder.com/forum/689871-post22.html) | Forum, one source, a 1985 car. |

## Tires and rolling resistance

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| EU label rolling resistance classes, passenger car tires | A ≤ 6.5; B 6.6 to 7.7; C 7.8 to 9.0; D 9.1 to 10.5; E ≥ 10.6 | N/kN | [Regulation (EU) 2020/740, Annex I](https://eur-lex.europa.eu/eli/reg/2020/740/oj) | Read again. N/kN is Crr × 1000. A laboratory figure; road Crr is higher. |
| Simulator rolling resistance | 0.007 | Crr | [Regulation (EU) 2020/740, Annex I](https://eur-lex.europa.eu/eli/reg/2020/740/oj) | A low rolling resistance tire is class A or B; 0.007 sits on that boundary. |
| 205/55 R16 nominal diameter, circumference | about 632; about 1985 | mm | [MVW wheel circumference calculator](https://www.mvwautotechniek.nl/en/wheel-circumference-calculator) | From nominal sizes; sidewall 112.75 mm. |
| 205/55 R16 dynamic rolling radius | 305 to 310; the simulator uses 310 | mm | [MVW loaded circumference calculator](https://www.mvwautotechniek.nl/en/afrolomtrek-calculator/) | From a calculator's loaded diameter, 616.9 mm. No tire maker data book found. |
| 205/55 R16 tire mass | 8.4 to 9.6 | kg | [tiresize.com, Pirelli Cinturato P7 205/55R16](https://tiresize.com/tires/Pirelli/Cinturato-P7-205-55R16.htm) | Read again: 19 lb (8.6 kg). The rest of the range is retail listings of 18.5 to 21.2 lb on Kal Tire pages that now answer 410. The design uses 8.4. |

## Gearing

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Kia Ceed 1.6 GDI six-speed | 3.77, 2.05, 1.37, 1.04, 0.84, 0.69; reverse 3.70; final 4.06 | ratio | [cars-data.com, Kia Ceed 1.6 GDI](https://www.cars-data.com/en/kia-ceed-1-6-gdi-specs/18952/tech) | Search summary; the page now redirects to one that lists no ratios. The closest naturally aspirated 1.6 set; the design uses it. |
| Opel Astra J M32-6, 1.6 turbo | 3.82, 2.16, 1.48, 1.07, 0.88, 0.74; reverse 3.55; final 3.94 | ratio | [Vauxhall Astra J workshop manual, M32-6](https://workshop-manuals.com/vauxhall/astra-j/transmission/transaxle/manual_transmission_m32-6/specifications/manual_gearbox_specifications/) | A turbo engine. 1.4 turbo column: 3.82 to 0.61, final 4.18. |
| Opel M32-6 dry mass | 53.5 to 55.5 | kg | [Vauxhall Astra J workshop manual, M32-6](https://workshop-manuals.com/vauxhall/astra-j/transmission/transaxle/manual_transmission_m32-6/specifications/manual_gearbox_specifications/) | The only gearbox mass found. |
| Toyota Corolla hatchback SE manual | 3.54, 2.05, 1.37, 1.02, 0.84, 0.69; reverse 3.23 | ratio | [TrueCar, 2022 Corolla Hatchback SE](https://www.truecar.com/toyota/corolla-hatchback/2022/se-manual/specs/) | Search summary; a 2.0 L engine; final drive not listed. |
| Ford MMT6, 2.0 diesel | final 4.071 for 1st to 4th, 2.850 for 5th, 6th and reverse | ratio | [Ford Focus workshop manual, MMT6](https://workshop-manuals.com/ford/focus_2004.75_07.2004/mechanical_repairs/3_powertrain/308_manual_transmission-transaxle_clutch_and_transfer_case/308-03d_manual_transmission-transaxle_vehicles_with_6-speed_manual_transmission_(mmt6)/specifications/) | Shows a two-stage final drive. Its 4th (0.842) and 5th (0.886) look misprinted. |
| Road speed at 6500 rpm in 6th, Ceed set | about 270 | km/h | [cars-data.com, Kia Ceed 1.6 GDI](https://www.cars-data.com/en/kia-ceed-1-6-gdi-specs/18952/tech) | Derived with a 0.31 m radius: 6th is an overdrive, so drag and power set top speed, not the redline. 41.7 km/h per 1000 rpm. |

## The car on the road

What the simulation of drag, top speed and the run from rest starts from, beyond the body, tire and gearing figures above. Where a row's source is *none*, the figure is an assumption.

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Mass of the driver | 75 | kg | [Regulation (EU) No 1230/2012, Article 2](https://eur-lex.europa.eu/eli/reg/2012/1230/oj) | Read: "a mass rated at 75 kg located at the driver's seating reference point". The same article counts the driver in the mass in running order. The simulation puts one driver in the car: 1171 + 75 is 1246 kg (derived). |
| Mass for a top speed test | kerb mass plus 180 | kg | [UN Regulation No. 68, paragraph 5.2.3 (web archive copy)](https://web.archive.org/web/20220726051829id_/https://unece.org/fileadmin/DAM/trans/main/wp29/wp29regs/r068e.pdf) | Read. Not used: the simulated top speed carries the driver alone. Mass moves it little, 0.3 km/h for the 75 kg driver. |
| Air on the road | 1.158 | kg/m³ | derived | The engine's test atmosphere, 99 kPa of dry air at 298 K, so the car meets the air its engine breathes. |
| WLTP reference air | 100 kPa, 20 °C, 1.189 | kg/m³ | [Regulation (EU) 2017/1151, Annex XXI](https://eur-lex.europa.eu/eli/reg/2017/1151/oj) | Read. Not used here. In this air the simulated top speed is 209 km/h instead of 211. |
| Rolling resistance against speed | f = 0.0136 + 0.04×10⁻⁶·V² for radial passenger car tires; steady up to around 100 km/h | 1; V in km/h | [Jacobson and others 2019, Vehicle Dynamics Compendium, Chalmers](https://research.chalmers.se/publication/513850/file/513850_Fulltext.pdf), after Wong 2001 | Read; the unit of V is Wong's and was not checked in his book. The simulation holds the label's 0.007 at every speed. The speed term at 211 km/h is 0.0018, 22 N on this car, about 1 km/h of top speed (derived). |
| Speed a tire's rolling resistance is measured at | 80 | km/h | [ISO 28580:2009, Table 1 (copy at law.resource.org)](https://law.resource.org/pub/us/cfr/ibr/inc/iso/iso.28580.2009.pdf) | Read. The EU label's figure is measured by this method, so 0.007 is a figure at 80 km/h. |
| Efficiency of a car's manual gearbox | 92 to 97; a hypoid axle 90 to 93; one pair of spur gears 99.0 to 99.8 | % | [Gear Technology, September 2012, "How to Minimize Power Losses in Transmissions, Axles and Steering Systems"](https://ik.imagekit.io/agmamedia/gt/issues/0912x/minimize-power-losses.pdf) | Read. Reference values from a gearbox maker, for a manual transmission with splash lubrication. The simulation takes 93 % from the flywheel to the road in every gear, an assumption toward the low end of the range because it also covers the final drive and the drive shafts. |
| Grip of a dry road | peak 0.80 to 0.90, sliding 0.75, on dry asphalt and concrete | 1 | [hpwizard, tire friction coefficient](https://hpwizard.com/tire-friction-coefficient.html), after Wong | Read. The simulation uses 0.9, the top of the range, as the most the driven tires push with over the load on them. |
| Center of gravity height | 550 | mm | none | An assumption. With the 2640 mm wheelbase it sets how much load leaves the front wheels as the car speeds up: the front tires push with at most 5650 N (derived). |
| Front overhang | 880 | mm | none | An assumption, which leaves 780 mm behind the rear wheels. No simulation uses it: it places the wheels in the car lab's side view, and the axles, wheels, brake discs and most of the blocks of the model under the car lab's steps. |
| Mass that has to be sped up, over the car's mass | 1.04 + 0.0025·G², G the overall gear ratio | 1 | [hpwizard, car weight](https://hpwizard.com/car-weight.html), citing Wong, *Theory of Ground Vehicles*, 2nd ed., p. 211 | Read on the page, not in the book. For MF-1, 1.63 in 1st (G 15.3) and 1.06 in 6th (derived). The simulation uses it. |
| The same, another textbook | 1.3 to 1.4 in first gear | 1 | [Jacobson and others 2019, Vehicle Dynamics Compendium, Chalmers](https://research.chalmers.se/publication/513850/file/513850_Fulltext.pdf) | Read. Lower than the rule above gives MF-1 in 1st, so the simulated run from rest is on the slow side. |
| How a run from rest is worked out | The clutch slips with the engine at the speed of its greatest torque; gear changes take no time | — | [Jacobson and others 2019, Vehicle Dynamics Compendium, Chalmers](https://research.chalmers.se/publication/513850/file/513850_Fulltext.pdf) | Read, in the book's worked example. The simulation slips the clutch the same way, at 4750 rpm, and gives each gear change the time below. |
| Time of a gear change by hand | "probably around half a second" | s | [Autocar, 8 August 2022](https://www.autocar.co.uk/car-news/technology/genius-behind-dual-clutch-gearboxes) | Read. A writer's estimate, not a measurement. The simulation uses 0.5 s without drive, an assumption. |
| Golf VIII 1.0 TSI, 81 kW | 202 km/h; 0 to 100 km/h in 10.2 s; 1264 kg | km/h; s; kg | [ADAC, VW Golf 1.0 TSI](https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/vw/golf/viii/313514/) | Read. The maker's figures. With its drag area of 0.61 m², scaling by power and drag area puts MF-1 near 202 km/h: 202 × (90 / 81 × 0.61 / 0.67)^⅓ (derived). |
| Mazda3 2.0, 90 kW | 197 km/h; 0 to 100 km/h in 10.4 s; 1349 kg | km/h; s; kg | [ADAC, Mazda 3 2.0](https://www.adac.de/rund-ums-fahrzeug/autokatalog/marken-modelle/mazda/3/bp/297023/) | Read. The maker's figures; the same power as MF16's simulated 90.0 kW. |

Simulated from these, MF-1 reaches 211 km/h in 5th and 100 km/h from rest in 11.2 s. The figures, how they are worked out and what they leave out are in [the car on the road, simulated](car.md#the-car-on-the-road-simulated).

## Brakes

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Golf VII discs | front 288 ventilated, 22 thick; rear 272 solid, 10 thick | mm | [Volkswagen Golf 2013–2019 brake specifications](https://volkswagen-specs.pages.dev/golf/2013-2019/brakes/specs) | Unofficial. [Brembo's catalogue for the 1.4 TSI 103 kW](https://www.bremboparts.com/europe/en/catalogue/vw-golf-vii-5g1-bq1-be1-be2-1-4-tsi/000056144-1) lists ventilated fronts of 276 (24 thick) or 288 (25 thick) by brake option code, read again. |
| Mazda3, first generation, discs | front 300; rear 279 | mm | [Mazda3 (Wikipedia)](https://en.wikipedia.org/wiki/Mazda3) | 2003 to 2008. MF-1's 280 front is in range; its rear, raised from 262 to 272, matches the Golf VII's. |
| Golf VII stop from 100 km/h, cold | 37.3 | m | [Auto Zeitung compact class test](https://www.autozeitung.de/audi-a3-bmw-1er-ford-focus-hyundai-i30-mercedes-a-klasse-opel-astra-peugeot-308-renault-megane-vw-golf-test-185565.html) | Search summary; the article calls it long for the class. |
| Golf VII stop from 60 mph (96.6 km/h) | 36.6 | m | [Volkswagen Golf 2013–2019 brake specifications](https://volkswagen-specs.pages.dev/golf/2013-2019/brakes/specs) | Unofficial. 120 ft. |
| Stop from 70 mph (112.7 km/h) | Golf 58.9; Focus 56.6; Astra 58.7 | m | [Auto Express, Astra against rivals](https://www.autoexpress.co.uk/car-reviews/14232/vauxhall-astra-vs-rivals) | Search summary; different model years. |

## Masses and heat

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Ford Fusion 2013 mass by system (kerb 1560 kg) | body in white 326; closures 98; glazing 37; seats 70; dressed engine 101; transmission and driveline 106; wheels and tires 103; brakes 61; battery 14; wiring 28; fuel, cooling and mounts 133; bumpers 37 | kg | [Advanced Materials & Processes, March 2015, p. 19](https://static.asminternational.org/amp/201503/files/assets/basic-html/page-19.html) | A mid-size sedan. × 0.80 for MF-1 (derived, ±10 % or more): body in white about 260, dressed engine 81, wheels and tires 82. |
| Coolant heat at full load, petrol | 25 to 30 % of fuel energy; brake power 28 to 35 % | % | [Heat balance slide deck](https://www.slideshare.net/slideshow/comprehensive-heat-balance-analysis-in-internal-combustion-engines/289273193) | Search summary. For MF16 at its 88 kW target: about 63 to 94 kW (derived: 88 kW ÷ 0.35 to 0.28 brake efficiency × 0.25 to 0.30). |
| Coolant and oil heat, textbook problem | 60 of 190 | kW | [Rose-Hulman ME410, Heywood problem 3.6](https://rose-hulman.edu/ME410/PDFs/HW3-6.pdf) | About 32 % at 30 % brake efficiency. Exercise inputs, not a measurement. |

## Drive cycles and fuel economy rules

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| WLTC class 3b duration, distance | 1800; 23 266 | s; m | [UN GTR No. 15, Annex 1](https://www.transportpolicy.net/wp-content/uploads/2021/08/GTR-No-15.pdf) | Parsed from the tables at 1 Hz; [DieselNet](https://dieselnet.com/standards/cycles/wltp.php) agrees. Official text: [UNECE GTRs](https://unece.org/transport/standards/transport/vehicle-regulations-wp29/global-technical-regulations-gtrs). |
| WLTC class 3b top speed, average | 131.3; 46.5 | km/h | [UN GTR No. 15, Annex 1](https://www.transportpolicy.net/wp-content/uploads/2021/08/GTR-No-15.pdf) | Average derived. Phase tops: Low 56.5, Medium 76.6, High 97.4. |
| WLTC class 3b phases | Low 589, Medium 433, High 455, Extra High 323 | s | [DieselNet, WLTC](https://dieselnet.com/standards/cycles/wltp.php) | Distances 3095, 4756, 7162 and 8254 m. |
| WLTC class 3b time stopped | 242, or 234 below 0.1 km/h | s | [DieselNet, WLTC](https://dieselnet.com/standards/cycles/wltp.php) | Two definitions of a stop; see below. |
| WLTC class 3 bounds | above 34 W/kg; class 3b if top speed ≥ 120 km/h | W/kg | [UN GTR No. 15](https://www.transportpolicy.net/wp-content/uploads/2021/08/GTR-No-15.pdf) | MF-1 at its 88 kW target and 1250 kg budget is about 70 W/kg, so class 3b. |
| Lowest engine speed for gear choice | 1st idle; 2nd the higher of 1.15 × idle and idle + 0.03 × (rated − idle); 3rd and up idle + 0.125 × (rated − idle) | rpm | [UN GTR No. 15, Annex 2, paragraph 3](https://www.transportpolicy.net/wp-content/uploads/2021/08/GTR-No-15.pdf) | Rated is the speed of most power. For MF16, idle 750 and rated 6250 rpm simulated: 915 rpm in 2nd and 1437.5 rpm in 3rd and up (derived). The [wltp documentation](https://wltp.readthedocs.io/) gives 0.9 × idle for 2nd, an outdated transcription. A maker may ask for a higher least speed; the car lab's shift-up slider stands for that. |
| Highest engine speed for gear choice | idle + 1.2 × (rated − idle) | rpm | [UN GTR No. 15, Annex 2, paragraph 3](https://www.transportpolicy.net/wp-content/uploads/2021/08/GTR-No-15.pdf) | 7350 rpm for MF16, past its 6500 rpm redline, so the redline is used (assumption). |
| Power a gear may use, and the power needed | 90 % of full-load power; road load plus 1.1 × mass × acceleration, times speed | kW | [UN GTR No. 15, Annex 2, paragraph 3](https://www.transportpolicy.net/wp-content/uploads/2021/08/GTR-No-15.pdf) | The highest gear whose engine speed is in range and whose power covers the need. The rule's corrections in paragraph 4, such as holding a gear 3 s, are left out. Standing still is under 1 km/h, and from it only 1st is used. |
| Fuel cut on the overrun | none injected in gear above 1000 rpm while the wheels turn the engine, once the torque the road asks of the engine is at or below its motoring torque | rpm | Assumption | Asked for more than that, the engine burns the Willans line's fuel for the torque, as the drive sim does. Below 1000 rpm the engine burns what keeps it turning, read from the simulated map at no torque. |
| EPA UDDS (city) | 1369 s; 11.99 km; average 31.5, top 91.2 km/h | s; km; km/h | [EPA uddscol.txt](https://www.epa.gov/sites/default/files/2015-10/uddscol.txt) | Distance and speeds derived from the 1 Hz file. |
| EPA FTP-75 | 1874 s driven; 17.77 km; average 34.1 km/h | s; km; km/h | [EPA dynamometer drive schedules](https://www.epa.gov/vehicle-and-fuel-emissions-testing/dynamometer-drive-schedules) | UDDS, a 10 minute soak, then its first 505 s again. Derived. |
| EPA HWFET (highway) | 765 s; 16.51 km; average 77.6, top 96.4 km/h | s; km; km/h | [EPA hwycol.txt](https://www.epa.gov/sites/default/files/2015-10/hwycol.txt) | Derived from the file. |
| EPA combined fuel economy | 1 / (0.55 / city + 0.45 / highway) | mpg | [40 CFR 600.002](https://www.ecfr.gov/current/title-40/part-600/section-600.002) | The formula is a reading of the definition's words. In L/100 km, fuel for each distance, it is 0.55 × city + 0.45 × highway, which the car lab uses. |
| EPA label adjustment, city; highway | intercept 0.004091, slope 1.1601; intercept 0.003191, slope 1.2945 | 1 | [40 CFR 600.210-12](https://www.ecfr.gov/current/title-40/part-600/subpart-C/section-600.210-12) | Form taken as label = 1 / (intercept + slope / test value), unconfirmed. Earlier values 0.003259 and 1.1805; 0.001376 and 1.3466. |
| EPA carbon balance | mpg = 5174×10⁴·CWF·SG / [(CWF·HC + 0.429·CO + 0.273·CO2)·(0.6·SG·NHV + 5471)] | mpg; g/mile | [40 CFR 600.113-12](https://www.ecfr.gov/current/title-40/part-600/subpart-B/section-600.113-12) | CWF carbon weight fraction, SG specific gravity, NHV net heating value of the test fuel. |

## Fuel: E10, RON 95

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Petrol, ethanol lower heating value (EU defaults) | petrol 43 and 32; ethanol 27 and 21 | MJ/kg and MJ/L | [Directive (EU) 2018/2001, Annex III](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32018L2001) | Read again. Legal defaults, not a measured E10. |
| E10 lower heating value | 41.3 by mass; 30.9 by volume | MJ/kg; MJ/L | [Directive (EU) 2018/2001, Annex III](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32018L2001) | Derived: 90 % petrol and 10 % ethanol by volume. 3.4 % below petrol per litre. The design uses these. |
| E10 lower heating value, measured | 41.3 to 42.1 | MJ/kg | [Energies 19(5):1118](https://doi.org/10.3390/en19051118) | Search summaries of three lab fuels; E0 43.3 there. |
| E10 density at 15 °C | about 750 (749.6 and 753.6 measured) | kg/m³ | [Energies 19(5):1118](https://doi.org/10.3390/en19051118) | The EU E10 reference fuel for the cold test is 743 to 756 ([Regulation (EU) 2017/1151, Annex IX](https://eur-lex.europa.eu/eli/reg/2017/1151/oj), read again). |
| E10 stoichiometric air-fuel ratio | 14.1 (14.0 to 14.1; 13.82 in one study) | kg air/kg fuel | [ACS Omega 10.1021/acsomega.9b03303](https://doi.org/10.1021/acsomega.9b03303) | Search summaries. Petrol about 14.7. |
| CO2 per US gallon of petrol | 8887 (2.35 per litre) | g/gal | [EPA greenhouse gas rating](https://epa.gov/greenvehicles/greenhouse-gas-rating) | Not adjusted for E10. |
| E10 carbon by mass | 0.829 | kg/kg | [Regulation (EU) 2017/1151, Annex XXI, Sub-Annex 7, paragraph 6.5](https://www.legislation.gov.uk/eur/2017/1151/annex/XXI) | The E10 fuel consumption formula, FC = (0.1206 / ρ) × [(0.829 × HC) + (0.429 × CO) + (0.273 × CO2)], read from its equation image; 0.273 is 12.011 / 44.009. The design uses it. |
| E10 CO2 per litre | 2.263 | kg/L | [Regulation (EU) 2017/1151, Annex XXI](https://www.legislation.gov.uk/eur/2017/1151/annex/XXI) | Derived: 0.745 kg/L × 0.829 × 44.009 / 12.011. An earlier estimate from the [EPA greenhouse gas rating](https://epa.gov/greenvehicles/greenhouse-gas-rating), 0.9 × petrol's 2.35 kg/L plus 0.1 × ethanol's 1.91 kg CO2/kg × 0.78 kg/L, gave about 2.26. |

## Simulation tools and licences

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| FASTSim licence | Apache-2.0 | — | [FASTSim on GitHub](https://github.com/NatLabRockies/fastsim) | Free; Python and Rust, with EPA cycles bundled. Version 3.1.0. |
| FASTSim against measured fuel use | within 5.2 % on 16 dynamometer tests, 2.4 % RMS; 5.6 % RMS on road | % | [NREL/TP-5400-81097](https://docs.nlr.gov/docs/fy22osti/81097.pdf) | Read again. A model calibrated to one 2011 Ford Fusion, tested from −17 to +35 °C. |
| wltp gear-choice tool licence | EUPL 1.1 or later; archived 2021 | — | [JRCSTU/wltp on GitHub](https://github.com/JRCSTU/wltp) | Free; can cross-check gear choice. |
| EPA drive schedule files | US government work, no licence line on the page | — | [EPA dynamometer drive schedules](https://www.epa.gov/vehicle-and-fuel-emissions-testing/dynamometer-drive-schedules) | Public domain is an inference from [17 U.S.C. 105](https://www.copyright.gov/title17/92chap1.html#105). Cite the EPA address beside any copy. |
| UN GTR No. 15 trace | no reuse licence found | — | [UNECE GTRs](https://unece.org/transport/standards/transport/vehicle-regulations-wp29/global-technical-regulations-gtrs) | Do not commit a copy of the trace; read it from the downloaded PDF at run time. DieselNet's copy is copyrighted. |
| ISO 2575:2021 price | 204 (Amendment 1:2024, 18) | CHF | [ISO 2575:2021](https://www.iso.org/standard/68409.html) | Read again. Not needed for the simulation. |
| SAE J1979 and J2012 price | not shown without an account | — | [SAE J2012](https://saemobilus.sae.org/standards/j2012_202509-diagnostic-trouble-code-definitions) | Free code and parameter lists are used instead. |

No paid tool is needed. The licences and prices of Autonomie, ADVISOR, GT-SUITE and AVL Cruise were not looked up.

## Tell-tales and driver controls

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Red tell-tales | oil pressure, coolant temperature, charging, seat belt, hazard warning | colour | [UN Regulation No. 121, Table 1](https://www.mlit.go.jp/jidosha/un/UN_R121.pdf) | One copy, read from extracted text. Hot limits red, cold blue (§ 5.2.9). |
| Yellow tell-tales | engine malfunction (MIL), antilock brakes, low tire pressure, low fuel, brake lining wear | colour | [UN Regulation No. 121, Table 1](https://www.mlit.go.jp/jidosha/un/UN_R121.pdf) | Airbag malfunction yellow or red. |
| Blue and green tell-tales | high beam blue; direction indicators and front fog lamps green | colour | [UN Regulation No. 121, Table 1](https://www.mlit.go.jp/jidosha/un/UN_R121.pdf) | Brake failure, parking brake and stability control colours are left to UN Regulation No. 13-H. |
| Colour meanings | red danger or imminent serious damage; yellow caution or malfunction; green normal; blue high beam only | — | [ISO 2575:2021 catalogue summary](https://standards.iteh.ai/catalog/standards/iso/9703c4a8-79ba-4606-8bbc-f94f76b4994a/iso-2575-2021) | Search summary; Regulation No. 121 cites the 2004 edition. |
| Red telltales in a shared display | not cancelable while the condition lasts | — | [FMVSS 101, 49 CFR 571.101 S5.5.6](https://www.ecfr.gov/current/title-49/section-571.101) | Read again. Brake, airbag, tire pressure, stability control, high beam, turn and seat belt telltales may not share one space (S5.5.2). |
| Throttle return to idle | 1 at 4536 kg GVWR or less; 3 in −18 to −40 °C | s | [FMVSS 124, 49 CFR 571.124 S5.3](https://www.ecfr.gov/current/title-49/subtitle-B/chapter-V/part-571/subpart-B/section-571.124) | Read again. Also after one severance or disconnection. |
| Brake override of the throttle | brake wins when both pedals are held; a delay of about 1 | s | [77 FR 22638, 2012 proposal](https://www.govinfo.gov/content/pkg/FR-2012-04-16/html/2012-9065.htm) | [Withdrawn in 2019](https://www.govinfo.gov/content/pkg/FR-2019-05-14/html/2019-09820.htm) because every US light vehicle had it from model year 2018. Industry practice, not a rule. |
| Pedal sensor plausibility | volts of sensor 1 − 2 × volts of sensor 2 below 0.5 | V | [Bosch Motorsport MS 6 manual](https://www.manualslib.com/manual/1174634/Bosch-Ms-6.html?page=40) | Read again; or below the limit set as UAPSCM_MAX. Sensor 2 runs at half the slope. Monitoring follows the three-level [E-Gas concept](https://nvdungx.github.io/posts/EGAS-concept/). |

## Fault warnings and diagnostics

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Brake warning: low fluid | below the maker's safe level or 1/4 of the reservoir, whichever is greater | fraction | [FMVSS 135, 49 CFR 571.135 S5.5.1](https://www.ecfr.gov/current/title-49/section-571.135) | Read again. Also on for antilock or brake control failure and parking brake applied; checked at ignition on. |
| Brake warning: circuit pressure difference | 1.5 (218 psi) | MPa | [FMVSS 135, 49 CFR 571.135 S5.5.1](https://www.ecfr.gov/current/title-49/section-571.135) | Read again. Split service brake systems. |
| Misfire, catalyst-damage window | 200 revolutions; limit may be set at 5 % | revolutions; % | [13 CCR 1968.2(e)(3.2.1)](https://www.law.cornell.edu/regulations/california/13-CCR-1968.2) | The MIL blinks once a second while it lasts, then stays on (e)(3.4.1). |
| Misfire, pollutant-threshold window | 1000 revolutions; 1.5 × the FTP standards; at least 1 % | revolutions; % | [13 CCR 1968.2(e)(3.2.2)](https://www.law.cornell.edu/regulations/california/13-CCR-1968.2) | Copy of the California text. |
| MIL colour and bulb check | amber; at least 15 with key on, engine off | s | [13 CCR 1968.2(d)(2.1)](https://www.law.cornell.edu/regulations/california/13-CCR-1968.2) | Says Check Engine or Service Engine Soon, or shows the ISO engine symbol. |
| MIL on and off | pending code in 10 s; on if seen again next drive; off after 3 clean drives; code erased after 40 warm-ups | s; drives | [13 CCR 1968.2(d)(2.2) to (2.4)](https://www.law.cornell.edu/regulations/california/13-CCR-1968.2) | A warm-up is a coolant rise of 22.2 °C to at least 71.1 °C. |
| Catalyst monitor threshold | 1.75 × the FTP full useful life standard | ratio | [13 CCR 1968.2(e)(1.2)](https://www.law.cornell.edu/regulations/california/13-CCR-1968.2) | Varies by category. |
| Trouble codes | P0300 misfire; P0116, P0118, P0128 coolant; P0120 to P0123 throttle sensor A; P0171, P0172 lean and rich; P0520 to P0524 oil pressure; P0562, P0563 voltage | code | [obd-codes.com, P01](https://www.obd-codes.com/p01-codes), [P05](https://www.obd-codes.com/p05-codes), [P0300](https://www.obd-codes.com/p0300) | Free index of SAE J2012 titles; may shorten them. |
| Overheat and correlation codes | P0217 engine overtemperature; P2135 throttle/pedal sensor A/B voltage correlation | code | [Delaware DMV code list](https://www.dmv.de.gov/vehicleservices/inspections/pdfs/dtc_list.pdf), [iATN code index](https://www.iatn.net/techmail/summaries/2012/04/index-dtc.html) | Each from one place; see below for P2135. |
| Cylinder and pedal codes | P0303 cylinder 3 misfire detected; P2138 throttle/pedal position sensor/switch D/E voltage correlation | code | [YourMechanic, P0303](https://www.yourmechanic.com/article/p0303-obd-ii-trouble-code-cylinder-3-misfire-detected-by-spencer-clayton_2), [P2138](https://www.yourmechanic.com/article/p2138-obd-ii-trouble-code-throttle-pedal-position-sensor-switch-d-e-voltage-correlation-by-andrew-quinn) | Search summary: the titles only. The drive stores P2138 for its failed pedal sensor, the pair its controller checks. |
| Scan tool parameters | 0x0C rpm (256A + B)/4; 0x05 coolant A − 40 °C; 0x06 short trim (100/128)A − 100 %; 0x0B manifold A kPa; 0x0D speed A km/h; 0x11 throttle and 0x04 load 100A/255 %; 0x0E advance A/2 − 64° | per PID | [OBD-II PIDs (Wikipedia)](https://en.wikipedia.org/wiki/OBD-II_PIDs) | Reproduces SAE J1979; one source. |
| Scan tool services | $01 live data; $02 freeze frame; $03 stored, $07 pending, $0A permanent codes; $04 clear; $06 monitor results; $08 component control; $09 vehicle data | — | [OBD-II PIDs (Wikipedia)](https://en.wikipedia.org/wiki/OBD-II_PIDs) | Readiness monitors from PID 0x01: misfire, fuel and components run all the time; catalyst, evaporative, oxygen sensor and others run when their conditions are met. |
| Clearing codes | service $04 clears the trouble codes and stored values | — | [OBD-II PIDs (Wikipedia)](https://en.wikipedia.org/wiki/OBD-II_PIDs) | Read again. Readiness then reads not complete for each monitor until it runs ([13 CCR 1968.2(g)(4.1.1)](https://www.law.cornell.edu/regulations/california/13-CCR-1968.2)); permanent codes are not erasable by any scan tool command ((d)(2.4)). |
| More scan tool parameters | 0x2F fuel tank level 100A/255 %; 0x5E engine fuel rate (256A + B)/20 L/h; 0x49 and 0x4A accelerator pedal positions D and E, % | per PID | [OBD-II PIDs (Wikipedia)](https://en.wikipedia.org/wiki/OBD-II_PIDs) | Read again. The Service step shows the pedal sensors in volts, as the maker's own. |
| Calculated load | an indication of the percent of engine capacity being used, defined in SAE J1979 | % | [13 CCR 1968.2(c)](https://www.law.cornell.edu/regulations/california/13-CCR-1968.2) | Read again. The drive takes it as the fuel for the torque asked over the fuel at full load at that speed: the air's share, since the engine burns its fuel at the stoichiometric ratio (derived). |
| Data stream a scan tool reads | calculated load, number of stored codes, coolant temperature, engine speed, absolute throttle position, vehicle speed, OBD requirements and MIL status, among others | — | [13 CCR 1968.2(g)(4.2.1)(A)](https://www.law.cornell.edu/regulations/california/13-CCR-1968.2) | Read again. The Service step shows those the simulation has; it has no throttle. |
| Freeze frame | stored and erased with its code; holds the code and the data stream's signals but the number of codes, OBD requirements, MIL status and throttle; a stored frame is not replaced by a later code's, except a misfire's or a fuel system's in 2023 to 2026 model years | — | [13 CCR 1968.2(d)(2.2.7), (g)(4.3.1)(B)](https://www.law.cornell.edu/regulations/california/13-CCR-1968.2) | Read again. The drive keeps one frame and has no fuel system monitor. |

## Driving the car

What `src/car/driveSim.ts` takes from outside the design. Where the source is *Assumption*, no source read gives the figure: it is a round value chosen so the drive behaves as [the car driven, simulated](car.md#the-car-driven-simulated) describes. The brake override, the pedal sensor check and the misfire window are in the tables above.

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Coolant, 50 % ethylene glycol by mass | specific heat 0.88075 Btu/(lb·°F) at 90 °C; density 1042 at 80 °C and 1030 at 100 °C | Btu/(lb·°F); kg/m³ | [Engineering ToolBox, ethylene glycol heat-transfer fluids](https://www.engineeringtoolbox.com/ethylene-glycol-d_146.html) | Read again. 3688 J/(kg·K) (derived, × 4186.8); the drive uses 3690 J/(kg·K) and 1.036 kg/L at 90 °C. The parts list says 50 percent glycol without saying by mass or volume. |
| Aluminum's specific heat | 897; 902 at 300 K; 900 at 20 °C | J/(kg·K) | [Engineering ToolBox, specific heat of common substances](https://www.engineeringtoolbox.com/specific-heat-capacity-d_391.html), [aluminum](https://www.engineeringtoolbox.com/aluminum-specific-heat-density-thermal-conductivity-temperature-d_2220.html); [NIST, properties of wrought aluminum](https://materialsdata.nist.gov/bitstream/handle/11115/179/Properties%20of%20Wrought%20Aluminum.pdf?sequence=3) | Search summary. The drive uses 900 for the cylinder block and head, the parts the coolant runs through. |
| Radiator sizing | sheds 30 % of the fuel's energy at the top speed with the throttle wide open | % | [Heat balance slide deck](https://www.slideshare.net/slideshow/comprehensive-heat-balance-analysis-in-internal-combustion-engines/289273193) | The top of the 25 to 30 % range in [masses and heat](#masses-and-heat). With the thermostat fully open at 98 °C and the air at 25 °C, 1178 W/K at the top speed's air (derived). |
| Radiator and air | heat transfer grows as the air's speed to the power 0.8; the fan gives the air of 40 km/h, still air 1 m/s; the engine's surface sheds 15 W/K | — | Assumption | |
| Thermostat and fan | opens from 88 °C, fully open at 98 °C; fan on at 100 °C, off at 95 °C; a warm drive starts at 90 °C | °C | Assumption | |
| Overheating | torque limited to 50 % and the fan held on from 112 °C until under 105 °C; red light from 120 °C; the coolant held at 130 °C, where it would boil under the cap | °C | Assumption | |
| Oil pressure | 1.4 bar at idle, rising in a straight line with engine speed to 4.5 bar; a worn pump gives 10 %; the switch lights the light under 0.5 bar; the code after 2 s | bar; s | Assumption | |
| Misfire | a cylinder that does not fire gives none of its work, a quarter of the engine's | — | Derived | One of four cylinders. The controller cuts its fuel one 200-revolution window after storing the code (assumption). Its live data counts a misfire each second revolution, when the cylinder should fire, until then: 200 at most (derived). |
| Pedal sensors | sensor 1 from 0.5 to 4.5 V, sensor 2 from 0.25 to 2.25 V; a failed sensor 2 reads half | V | Assumption | The check that they agree, and its 0.5 V limit, are the Bosch manual's, in [tell-tales and driver controls](#tell-tales-and-driver-controls). Torque limited to 25 % while they disagree (assumption). |
| Clutch | carries 1.4 × the engine's peak torque; nothing pressed past 85 % of its travel, all of it under 20 %; counts as down past 90 % | — | Assumption | 216 N·m on the simulated map (derived). |
| Idle and stall | 0.5 N·m more for each rpm under idle, up to full load; stalls under 400 rpm | N·m/rpm; rpm | Assumption | See [what the driven car leaves out](car.md#what-the-driven-car-leaves-out). |
| Cruise control | sets no speed under 30 km/h; closes a gap over 3 s, at most 0.8 m/s² up and 0.5 m/s² down; correction 150 N for each m/s each second, at most 2000 N; cancelled by the brake past 2 % or the clutch past 10 % | km/h; s; m/s²; N | Assumption | |
| Automatic run | closes a gap to the cycle over 1 s, at most 3 m/s²; the clutch down for 60 % of a 0.5 s gear change; the brake 30 % down standing | s; m/s² | Assumption | The 0.5 s change is the [time of a gear change by hand](#the-car-on-the-road). |
| Low fuel light | under 6 | L | Assumption | Of the 50 L tank. |

## Drivers and warnings

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Mean takeover time from automation | 2.72 (study means 0.69 to 19.79) | s | [Liang, Calvert and van Lint 2025](https://arxiv.org/html/2507.22262v1) | Second-hand from [Zhang et al. 2019](https://repository.tudelft.nl/record/uuid:e46b9167-bb39-4ddd-b237-ed76c13d5e4c), 129 studies. Shorter with urgent, heard or felt alerts. |
| Takeover with a combined alert | 1.95 (sight, touch and sound) against 2.42 (sight) | s | [Liang, Calvert and van Lint 2025](https://arxiv.org/html/2507.22262v1) | Yoon et al. 2019, watching video. High urgency, no task: 3.52. |
| Adaptive cruise reaction | about 300 | ms | [NHTSA report 810981](https://www.nhtsa.gov/sites/nhtsa.dot.gov/files/810981.pdf) | Search excerpt. |
| Drivers who ignore warnings | 20 to 25 % leave the MIL on (US); 43 % ignore critical warnings (UK) | % | [Kelley Blue Book 2024](https://www.kbb.com/car-news/study-nearly-half-of-us-drive-with-warning-light-on), [2021](https://www.kbb.com/car-news/survey-25-percent-of-you-ignore-your-check-engine-light), [Green Flag 2025](https://blog.greenflag.com/?p=13382) | Self-reported surveys. 61 % in the UK did not think it urgent; 39 % recognised the MIL. |

## Service schedule

From the European schedule of the Kia Gamma 1.6 MPI, a chain-driven 1.6 L port-injected engine like MF16. Its columns pair 15 000 km with 12 months and run to 120 000 km or 96 months, whichever comes first; past them the Service step repeats each line's interval to 240 000 km (assumption).

| Figure | Value | Unit | Source | Note |
| --- | --- | --- | --- | --- |
| Engine oil and filter | 15 000 or 12 | km or months | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | 10 000 km in some markets ([outside Europe](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_4.html)). |
| Spark plugs | 60 000 | km | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | [Hyundai's 2026 SX2 manual](https://ownersmanual.hyundai.com/full_webhelp/SX2/2026/en_GN/id6dbc7a219ea.html) says 75 000; see below. |
| Air filter | replace at 45 000 and 90 000 | km | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | Inspect every 15 000 between. |
| Coolant | first 210 000 or 120; then 30 000 or 24 | km or months | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | Cooling system inspected from 60 000 km or 48 months. |
| Brake and clutch fluid | replace every 30 000 or 24 | km or months | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | Inspect every 15 000 km or 12 months between. |
| Cabin air filter | replace every 30 000 or 24 | km or months | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | The climate control air filter. |
| Valve clearance | inspect at 90 000 or 72 | km or months | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | The step inspects it every 90 000 km (assumption). |
| Accessory belts | inspect first at 90 000 or 72, then every 30 000 or 24 | km or months | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | |
| Cooling system | inspect first at 60 000 or 48, then every 30 000 or 24 | km or months | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | The radiator, hoses and water pump. |
| Vacuum and crankcase ventilation hoses; drive shafts and boots; parking brake | inspect every 30 000 or 24 | km or months | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | |
| Fuel lines, fuel tank air filter, vapor hose and filler cap | inspect at 60 000 or 48 and 120 000 or 96 | km or months | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | The step inspects them every 60 000 km or 48 months. |
| Brakes, tires, steering, suspension, exhaust, battery and air conditioning | inspect every 15 000 or 12 | km or months | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | Discs, pads and lines; the steering rack and ball joints; the refrigerant and compressor. |
| Manual gearbox oil; timing chain | no service; no row | — | [Kia owner's manual, Gamma 1.6 MPI](https://ownersmanual.kia.com/full_webhelp/SK3/2022/en_GB/topics/chapter8_4_1.html) | No row is not a stated lifetime. Change gearbox oil after the car stood in water. |

## Where sources disagree

| Figure | Sources say | The design uses | Why |
| --- | --- | --- | --- |
| Gamma 1.6 MPi compression, power | 10.5 in the table, 11.0 in the text; 132 PS in the table, 123 to 134 PS in the text | 10.5 and 97 kW | The table gives one row per engine code, while the text mixes versions; the page is marked as needing an update. |
| Honda L15 compression | 10.4 (L15A); 10.8 (i-DSI) | Neither | Two versions of the engine, both below MF16's 11.5. |
| Chen-Flynn friction constants | Reitz: C 0.25, PF 0.005, MPSF 0.1, MPSSF 0; x-engineer: 0.3, 0.006, 0.05, 0.00085 | The Reitz set, unchanged | It comes from a lecture citing the original paper, and it lands on the friction measured on a 1.6 L engine at light load. No constant was tuned to reach the targets: what moved the simulated torque and power were the intake runners and the phaser schedule. |
| Full-load friction correlation | Chen-Flynn sets give about 1.6 to 1.8 bar at 4000 rpm (derived at 60 bar peak pressure: Reitz 1.64 on Sp, x-engineer 1.76 on Sf); the Heywood correlation gives 2.37 bar | Chen-Flynn | The Heywood line is second-hand and fitted to older engines; it stays an upper bound. |
| Wiebe a and m | a 5, m 2 (hydrocarbon default); a 10.2 to 18.8, m 1.87 to 2.53 (fitted to a supercharged gas engine); a 6.9078 for 99.9 % burned | a 5, m 2, over 60° | MF16 burns petrol, unboosted. a only sets where the burn is called complete. The duration is the middle of the 40 to 80° range, held at every speed and load because no source read says how it changes. |
| Ratio of specific heats | 1.3678 at 300 K falling 8.13×10⁻⁵ a kelvin (Klein 2007); 1.38 falling 8×10⁻⁵ ([Olanrewaju and others 2020](https://eprints.whiterose.ac.uk/160507/1/Revised%20manuscript_OLANREWAJU%20Francis%20Omotola_final.pdf), who quote it for diesel heat release) | Klein's | A thesis table for spark-ignition engines, read in full. |
| Wall temperature | mean 440 K firing (Klein 2007); about 480 K on the gas side (MIT 2.61 lecture 18) | 440 K | The model needs one mean over the head, piston and liner; the higher figure is one place on the wall. |
| Charge temperature | 340 K in the cylinder at intake valve closing (Klein 2007); about 320 K for the intake gas (MIT 2.61 lecture 18) | 320 K at the valve | The simulation mixes the burned gas left in the cylinder into the charge itself, so it needs the temperature before that mixing. |
| Ignition delay against the correlation | 1.07 times, fitted on one engine (Kasseris 2011); 0.47 to 1.55 times in a shock tube (Gauthier 2004) | 1.07 times, counted to the pressure peak | The only value read that was fitted on an engine, with the same rule for where knock stops counting. |
| Coolant heat at full load | 25 to 30 % of fuel energy to coolant (slide deck); 32 % to coolant and oil (textbook problem); 15 % through the cylinder walls at peak power in the simulation, 44 kW | 25 to 30 % for sizing the cooling system | The textbook figure adds the oil cooler. The simulated share is only the heat that crosses the cylinder walls: it leaves out friction, 7 % of the fuel's energy at peak power, most of which ends in the oil and coolant, and the heat the exhaust gives the manifold cast into the head. |
| Cold throttle return | 3 s after exposure to −18 °C or lower (77 FR 22638 preamble, 2012); 3 s from −18 to −40 °C (FMVSS 124 S5.3 on eCFR) | The eCFR text | It is the rule in force, read again; the 2012 proposal was withdrawn in 2019, and its own proposed text also reads −18 to −40 °C. |
| Golf VII front disc | 288 mm (specification site); 276 or 288 mm by brake option code (Brembo catalogue, 1.4 TSI 103 kW) | MF-1 keeps 280 mm | The same car takes either size by option; 280 sits inside the class range of 276 to 300. |
| Golf VII stopping distance | 37.3 m from 100 km/h; 36.6 m from 96.6 km/h, which scales to 39.2 m from 100 | 36 to 39 m as the class range | Different tests and surfaces; neither is a multi-car table. |
| Rolling radius | static 316 mm; dynamic 305 to 310 mm | 310 mm | A rolling wheel turns on its dynamic radius. |
| Drag coefficient | 0.29, the target; 0.304, built up from the body's forms by the drag rating method, which tells coefficients apart to about 7 % | 0.304 for the road figures, with the target shown beside it | The built-up figure follows from forms the design names, and the method cannot tell the two apart. Using the higher one keeps top speed and fuel use cautious. |
| Mass that has to be sped up in first gear | 1.63 times the car's by Wong's rule; 1.3 to 1.4 times in the Chalmers compendium | Wong's rule | It gives a figure for every gear from the gear ratio alone. It makes the run from rest slower, not faster. |
| Rolling resistance at speed | 0.007 on the label, measured at 80 km/h; 0.0136 + 0.04×10⁻⁶·V² for radial tires in a textbook | 0.007 at every speed | The textbook line starts at twice the label's figure, so it is not this tire's. Its speed term alone would add 22 N at top speed. |
| WLTC class 3b time stopped | 242 s (DieselNet); 234 samples below 0.1 km/h | The trace itself | The simulator reads the speed trace, so the count follows from it. |
| E10 lower heating value | 41.3 to 42.1 MJ/kg measured; 41.3 from EU defaults | 41.3 MJ/kg, 30.9 MJ/L | Reproducible from a legal table and inside the measured range; the lower value is cautious for fuel use. |
| E10 air-fuel ratio | 14.1, 14.02, 13.82 | 14.1 | Mixing 14.7 petrol with 9.0 ethanol at 10.4 % by mass gives 14.1. |
| EPA label adjustment | city 0.004091 and 1.1601 now; 0.003259 and 1.1805 in 2012 | The current values | The regulation in force. |
| Spark plugs, first coolant change | Kia: 60 000 km; 210 000 km or 120 months. Hyundai: 75 000 km; 180 000 km or 10 years | Kia | The Kia page names the engine. The Hyundai page names none and lists intercooler hoses, so it covers turbocharged engines too. |
| Mean takeover time | 2.72 s and 2.65 s in the same review | 2.7 s | MF-1 has no automated driving; this only bounds a driver's reaction to a warning. |
| P2135 title | Throttle Position Sensor 1-2 Correlation; Throttle/Pedal Position Sensor/Switch A/B Voltage Correlation | The second | It follows the J2012 family's wording; neither was checked against J2012. |
| Share of drivers ignoring warnings | 25 % (2021), 20 % (2024), 43 % (UK 2025) | 20 to 43 % | Different questions and countries. |

## What changed in the design

These figures of the design were changed to follow the sources above.

- **Frontal area: 2.15 → 2.21 m².** The Golf VIII, 1 mm narrower and 6 mm taller, has 2.21 m². MF-1's 2.15 m² filled 83 % of width × height against the Golf's 85 %. With Cd 0.29 kept, the drag area became 0.64 m², so top speed and fuel use come out more cautious. The 2.21 m² is one source, Volkswagen's own data table, read on the web archive's copy.
- **Body forms, wheel arches, lift and roof spoiler pitch: recorded.** The design named a drag coefficient and no shape. It now names the form of each of eleven zones of the body, fenders that leave the wheels' sides open, a lift coefficient of 0.32 and a roof spoiler in line with the roof, and the drag coefficient is built up from them: 0.304. The 0.29 stays as the target.
- **Front overhang 880 mm and center of gravity 550 mm above the road: recorded**, both assumptions, for the side view and the model under the steps, and for the load on the driven wheels in a run from rest.
- **Rear discs: 262 → 272 mm.** Both comparables read use 272 to 279 mm; the design takes the Golf VII's solid 272 by 10 mm.
- **Gear ratios: the Kia Ceed 1.6 set.** 3.77, 2.05, 1.37, 1.04, 0.84, 0.69, reverse 3.70, final drive 4.06, the closest naturally aspirated 1.6 set found. Sixth is an overdrive, so drag and power set the top speed, not the redline.
- **Tires: 306 → 310 mm rolling radius, rolling resistance 0.0085 → 0.007.** The dynamic radius of a 205/55 R16 is 305 to 310 mm, and 0.007 is a low rolling resistance tire, class B on the EU label.
- **Intake runners: 600 mm long and 35 mm across, recorded.** The design had no runner figure. Simulated with the throttle wide open: 600 by 35 mm gives 154 N·m at 4750 rpm and 90.0 kW at 6250 rpm; 300 by 35 mm, 137 N·m at 5500 rpm and 90.3 kW; 450 by 38 mm, 144 N·m and 92.0 kW; 600 by 42 mm, 146 N·m and 92.2 kW. The long, narrow runner is the one that reaches the torque target.
- **Cam phaser schedule: by engine speed, recorded.** The intake camshaft is advanced 20° from 1500 to 3500 rpm and back to rest by 5000 rpm; the exhaust camshaft is retarded 5° from 1500 rpm and 10° from 4500 rpm. From 1000 rpm up these are the positions that give the most simulated full-load torque; at idle speed both camshafts are at rest.
- **Mixture: just enough air to burn the fuel at every speed and load, recorded.** No enrichment at full throttle.
- **The targets stay as they were set**, and the simulated figures are shown beside them: 154 N·m at 4750 rpm against 155 near 4000, 90.0 kW at 6250 rpm against 88 near 6000, and 35.1 % against 36 %.

Every other figure of the design sits inside what the sources show, except one left open under [What no source settled](#what-no-source-settled): compression 11.5 is above the comparables that run a normal intake cycle. Inside the sources: the power and torque targets and their speeds, bore and stroke (a Toyota 3ZZ-FE twin), valves, mass, drag coefficient target, front disc, tires.

## What no source settled

- Valve sizes, lifts and timing (IVO, IVC, EVO, EVC) of the 1ZR-FE, 2NR-FKE, L15, Gamma and EA211.
- Connecting rod lengths (only an unconfirmed 149 mm for the L15) and redline speeds of the comparable engines.
- A published minimum BSFC or peak brake thermal efficiency for any naturally aspirated port-injected 1.5 to 1.6 L engine.
- Full-load torque curve shapes, volumetric efficiency against speed, and part-throttle pumping losses.
- Heywood's and Sandoval-Heywood's friction coefficients from the books and papers themselves.
- Douaud-Eyzat constants from the paper.
- How Wiebe burn duration changes with speed (Giglio and di Gaeta, 2020, full text restricted).
- Whether compression 11.5 runs free of knock on RON 95 with port injection: the comparables on a normal intake cycle run 10.2 to 11.0, and the 2NR-FKE reaches 13.5 only with a late-closing intake. Simulated, it does not: the spark is held back at full throttle at every speed ([the engine, simulated](car.md#the-engine-simulated)). That rests on a knock model fitted on one other engine; no source read says how far a production engine like MF16 holds its spark back.
- Exhaust back pressure and intake pressure loss of a gasoline engine at rated power, intake runner sizes of the comparable engines, and the molar mass of gasoline vapor.
- Measured friction of a modern 1.6 L engine at full load near 6000 rpm.
- Drag per millimetre of ride height, and frontal areas of other compact hatchbacks.
- The effect of a roof spoiler on a real hatchback: the only figures read are computed, for a simplified body. Nothing read gives its effect on lift.
- The MIRA paper itself, with the accuracy of its rating method beyond the abstract's ±7 %, and any accuracy for the wheel, lift, skin and cooling terms added to it.
- The height of a compact hatchback's center of gravity, and its front overhang.
- Driveline efficiency gear by gear, and for a transaxle with its final drive.
- A measured time for a gear change by hand, and the load a maker's 0 to 100 km/h figure is driven with.
- Wong's and Gillespie's books themselves: the mass factor, the grip figures and the rolling resistance line are read from pages that cite them.
- Gear ratios of a naturally aspirated 1.6 L six-speed from a maker's own document.
- A tire maker's loaded radius and road Crr for 205/55 R16.
- A multi-car 100–0 km/h braking table.
- Measured coolant heat at full load for a 1.6 L engine.
- Compact-car part masses (body, closures, glazing, seats, engine, wheel, battery, harness), and fuel tank and exhaust masses at all.
- Whether MF-1's 1250 kg counts the same things as the Golf's 1255 kg kerb mass.
- A reuse licence for the GTR No. 15 trace, and a public-domain statement on the EPA schedules page.
- The current GTR No. 15 gear-choice equations, the EPA label equation form and its rounding.
- A US E10 (87 AKI) heating value, density, air-fuel ratio and CO2 per litre, and the EU Type 1 test fuel's values.
- FMVSS 101 Table 1 colours (an image in every copy read), and the text of ISO 2575 and SAE J2012, which are sold.
- Toyota or Honda service schedules and any timing chain interval.
- Brake override test numbers, and technical sources for limp mode, fuel cut on overheating and crankshaft misfire detection.
- Typical warm idle readings for a scan tool, such as coolant near 90 °C.
