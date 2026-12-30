# Dish soap plant

This is the research and design basis for the simulated dish soap plant: a plant that makes liquid hand dishwashing detergent in 500 mL bottles, from the tanker that delivers its raw materials to the wrapped pallet. It sets out the recipe and its process steps with a mass balance per batch, every machine with its data sheet, each machine's failure modes with the reading that shows each one and its limits, the planned maintenance, the quality specification and checks, the safety hazards and interlocks, the people who run the plant and what each may see and do, and the things a plant owner would otherwise miss. It then maps the plant onto the shared plant simulation layer and records every design decision.

The plant is built as a definition the shared layer runs, in `src/plant/plants/dish-soap/`, and opens at `/?workspace=plant&plant=dish-soap`: its tanks, stations and recipe phases from tankers to pallets, its cleaning and utilities, and every data sheet below as typed data, with its material balanced in kilograms. Its machines wear, fail and need planned work: a failure raises an alarm and a work order, which the people in their roles take through lockout, repair, verification and restart. [What is built](#what-is-built) says how far the build has come.

Everything here is simulated. No machine is bought, no chemical is handled and no real plant is touched; the plant exists only as a definition the simulation runs.

**How figures are marked.** A figure taken from a published source links that source. A figure no public source gave is marked *estimate*, and is a sensible engineering value that the simulation may use until a better one is found. Standards that are sold rather than published (ISO 20816-3, ISO 10816-7, ISO 14224, ISA-18.2, ISA-88, ISA-101 and others) were read through their makers' summaries and the secondary sources linked beside each figure.

## Contents

- [The product](#the-product)
- [Recipe](#recipe)
- [Process steps](#process-steps)
- [Mass balance per batch](#mass-balance-per-batch)
- [Timing and capacity](#timing-and-capacity)
- [Machines](#machines)
- [Failure modes and their limits](#failure-modes-and-their-limits)
- [Planned maintenance](#planned-maintenance)
- [Downtime by cause](#downtime-by-cause)
- [Maintenance signals, stack lights and alarms](#maintenance-signals-stack-lights-and-alarms)
- [Quality specification and checks](#quality-specification-and-checks)
- [Safety](#safety)
- [People in the loop](#people-in-the-loop)
- [What a plant owner would otherwise miss](#what-a-plant-owner-would-otherwise-miss)
- [How the plant reads on screen](#how-the-plant-reads-on-screen)
- [How the plant maps onto the shared plant layer](#how-the-plant-maps-onto-the-shared-plant-layer)
- [Design decisions](#design-decisions)
- [Sources](#sources)

## The product

A clear green liquid hand dishwashing detergent with about 22% surfactant (active matter), sold in a 500 mL bottle with a 28 mm screw cap, 12 bottles to a case. Its surfactants are the three most common in the category: sodium linear alkylbenzene sulfonate (made in the plant by neutralising the sulfonic acid, LABSA, with caustic soda), sodium laureth sulfate (SLES) and cocamidopropyl betaine (CAPB). Salt thickens it, citric acid sets its pH, and a preservative, a fragrance and a dye finish it.

Published formulas span this range: a patent example at about 13% active from LABSA, SLES and betaine ([US6897187][us6897187]), a concentrated one at about 20% ([US11884898][us11884898], which claims 5 to 50% surfactant, preferably 15 to 40%), and a standard reference detergent at 20% (16% sodium dodecylbenzene sulfonate and 4% SLES, [ARS 1465][ars1465] §6.8). The plant's 22% sits in the preferred range of the concentrated patent.

## Recipe

One batch is 10,000 kg. The formula below is the plant's own (*estimate*, built from the published ranges above); the raw material grades are real ones with linked data sheets.

| Material | Grade and supplier form | Role | kg per batch | % of batch |
| --- | --- | --- | ---: | ---: |
| Purified water | Reverse osmosis permeate, UV treated | Solvent | 6,322 | 63.22 |
| LABSA | 96% linear alkylbenzene sulfonic acid, C10-13, mean molar mass 320 g/mol, total acidity 130 mg NaOH per g ([data sheet][labsa]) | Anionic surfactant, once neutralised | 1,200 | 12.00 |
| Sodium hydroxide | 50% solution | Neutralises the LABSA | 318 | 3.18 |
| SLES | 70% paste, 2 EO ([Texapon N 70][texapon]) | Anionic surfactant | 1,200 | 12.00 |
| CAPB | 30% solution (carries about 5% NaCl, *estimate*) | Amphoteric surfactant, mildness and foam | 500 | 5.00 |
| Brine | 25% sodium chloride in purified water, made in the plant | Thickener | 400 | 4.00 |
| Citric acid | 50% solution | Sets the pH | 10 | 0.10 |
| Preservative | MIT/BIT blend | Protects against microbes | 10 | 0.10 |
| Fragrance | Lemon type | Scent | 30 | 0.30 |
| Dye | 1% solution of a green food-grade dye | Colour | 10 | 0.10 |
| **Total** | | | **10,000** | **100.00** |

What the finished batch holds (worked out in [Mass balance per batch](#mass-balance-per-batch)):

| Component | kg | % |
| --- | ---: | ---: |
| Sodium LAS | 1,236 | 12.4 |
| Sodium laureth sulfate | 840 | 8.4 |
| Cocamidopropyl betaine | 150 | 1.5 |
| Total surfactant | 2,226 | 22.3 |
| Anionic surfactant, the part ISO 2271 measures | 2,076 | 20.8 |
| Sodium chloride | 125 | 1.25 |
| Sodium sulfate, from the LABSA's free sulfuric acid | 23 | 0.23 |
| Unsulfonated alkylbenzene (free oil) | 20 | 0.20 |

The salt sits inside the published thickening range of 0.1 to 1.5% ([US11884898][us11884898]). Salt raises the viscosity of a surfactant blend only up to a peak; past it more salt thins the product again ([rheology note][saltcurve], [US11160741][us11160741]), so brine is dosed in steps against the viscometer, never in one charge, and a batch that comes out thin is reworked with a measured small addition.

## Process steps

The plant makes each batch in two vessels: the reactor R-311 neutralises the LABSA into a sodium LAS premix, and the main mixer M-321 blends the premix with everything else. Keeping the neutralisation apart keeps its heat and its corrosive raw materials in one small, cooled vessel, and lets the next premix be made while the mixer finishes a batch. Most liquid detergent plants run batches like this; about 70% of liquid detergent and personal care plants are batch plants ([Process Technology Online][batchshare]). Continuous lines that meter every stream exist too ([Bran+Luebbe AutoBlend][autoblend]) and are noted in [Design decisions](#design-decisions).

The steps follow the ISA-88 procedural model ([ISA-88.00.01][isa88], [Wikipedia][isa88-wiki]): each batch runs a procedure of unit procedures (one per vessel), each made of operations and phases. Every phase below is a phase the simulation runs.

### Receiving and storage

1. **Tanker delivery.** A tanker of LABSA, SLES, CAPB or caustic soda arrives with a certificate of analysis. Quality samples it and checks identity and the key figure (LABSA total acidity, SLES active matter, caustic concentration by density) before releasing it. Only then may the unloading station U-101 couple the tanker to the matching tank, and the transfer starts only when the tank selected matches the delivery's material and has room for it.
2. **Storage.** LABSA is kept at 30 to 40 °C, the range in which it pumps, in 316 stainless steel; sulfur trioxide can collect in the tank's headspace, and its shelf life is 6 months ([LABSA data sheet][labsa]). SLES 70% paste is kept warm too: it pumps poorly below 20 °C and not at all below 10 °C, and is warmed with water at most 60 °C, never steam ([Texapon N 70 specification][texapon-spec]); Stepan's grade asks for 32 to 43 °C with rotary positive displacement pumps ([STEOL CS-270][steol]). Caustic soda near 50% starts to crystallise at about 12 °C, and at about 22 °C if it is only slightly stronger (52.6%) ([Wikipedia, sodium hydroxide][naoh-wiki]), so its tank and lines are heat traced and kept above 20 °C.
3. **Minor ingredients.** Fragrance, dye solution, preservative and citric acid arrive in drums and IBCs at the drum and IBC station U-115, are released by quality, and are pumped into their day tanks TK-121 to TK-124.
4. **Brine.** The brine dissolver TK-131 dissolves bagged salt in purified water to 25% and filters it. Solid salt is never added to the batch: Texapon's maker asks for salt as a solution ([Texapon N 70][texapon]).

### Purified water

5. **Water treatment.** Mains water passes a multimedia filter F-201, a softener SF-202, a reverse osmosis unit RO-203 and a UV unit UV-204 into the purified water tank TK-205, from which P-206 circulates it round a loop and back. Cosmetics and detergents have no legal water-purity rule; many makers adopt the USP Purified Water figures (conductivity 1.3 µS/cm at 25 °C, total organic carbon 500 ppb, action level 100 CFU/mL) ([Lab Manager][usp-water], [CPTC Labs][cptc-water]). The plant's own target is permeate conductivity at or below 20 µS/cm, at most 100 CFU/mL and no Pseudomonas in 100 mL (*estimate*).

### Neutralisation in R-311

6. **Charge water.** 2,000 kg of purified water at 25 °C through the dosing skid WD-301's mass flow meter.
7. **Charge caustic.** 318 kg of 50% caustic soda (159 kg of NaOH), caustic into water and never the reverse ([caustic soda][cameo-naoh]). The LABSA's sulfonic acid and free sulfuric acid need 157.3 kg of NaOH (see [Inside R-311](#inside-r-311)), so the caustic is about 1% in excess: the premix ends slightly alkaline and no free sulfonic acid reaches the mixer. Diluting the caustic warms the water too, and the acid waits until the jacket has it below 30 °C (*estimate*).
8. **Dose acid under cooling.** 1,200 kg of LABSA, dosed under agitation with chilled glycol on the jacket. The neutralisation is strongly exothermic ([US4153625][us4153625]): a strong acid and base release 57 to 58 kJ per mole of water formed ([LibreTexts][neutralisation-heat]), about 224 MJ for this charge, enough to raise the 3,518 kg charge by about 18 K if no heat were removed, from below 30 °C to well past 40 °C. The dosing rate is set by the temperature: the skid slows the acid above 35 °C and stops it at 38 °C, and the safety controller closes the acid valves at 40 °C (all *estimate*). With the jacket working the batch stays near 30 to 33 °C (*estimate*), so the trip is reached only when the cooling is lost and the skid's own slowing and stopping fail too. The whole reaction's heat cannot boil the batch, so the trip protects the premix and the SLES it meets next rather than the vessel; the continuous process in [US4153625][us4153625] runs at 50 to 100 °C, and the plant keeps well below. Heat-sensitive additives never go into the hot premix ([Bran+Luebbe AutoBlend][autoblend]).
9. **Check and hold.** Agitate 15 minutes; the inline pH probe AT-324 confirms the premix is alkaline. The premix (3,518 kg, about 35% sodium LAS) waits in R-311 until M-321 calls for it.

### Blending in M-321

10. **Charge water.** 4,322 kg of purified water at 30 °C.
11. **Transfer premix.** The 3,518 kg premix from R-311 by the lobe pump P-312.
12. **Add SLES paste.** 1,200 kg of SLES 70% slowly under agitation, with the high-shear mixer HS-321 recirculating through its loop and returning below the liquid surface. The paste always goes into water, never water onto paste, and the blend stays well below 27% SLES, because between about 30 and 60% the paste passes through a stiff gel that stalls agitators and traps air ([Silverson][silverson-sles], [Texapon N 70][texapon], [STEOL CS-270][steol]). Air raises the viscosity too, so the return stays submerged.
13. **Add betaine.** 500 kg of CAPB 30%.
14. **Cool and add minors.** Cool to below 35 °C (*estimate*), then add the preservative (10 kg), fragrance (30 kg) and dye solution (10 kg) from the day tanks.
15. **Set the pH.** Add citric acid 50% (10 kg planned) to a neat pH of 6.5 to 8.0. The citric acid takes up the caustic left from step 7 and forms a sodium citrate buffer; the skid doses more or less against the inline pH reading.
16. **Thicken.** Add the 25% brine in steps (400 kg planned) until the inline viscometer AT-323 reads inside 800 to 1,200 mPa·s, waiting for each step to mix in. If the salt curve has passed its peak, more brine thins the batch, so the phase stops and asks quality.
17. **Sample.** Quality samples the batch for its full check (see [Quality specification and checks](#quality-specification-and-checks)). The batch is on hold until the results are in.

### Finishing, release and filling

18. **Transfer through filter and deaerator.** P-322 pumps the batch through the bag filter F-331 (100 µm, *estimate*) and the vacuum deaerator DA-341 into a holding tank, TK-361 or TK-362. Foam is the problem at filling especially ([GEA][gea-dish]), so air comes out here.
19. **Release.** Quality releases the batch once every result is in specification. A batch out of specification is held: it is reworked (a measured brine or water addition, or blending from the rework tank TK-363 within a set limit), or rejected.
20. **Fill and pack.** The packaging line L-401 fills the released batch at 120 bottles a minute: the unscrambler sets up bottles, the air rinser blows them clean, the filler fills by weight, the capper screws on caps, the labeller labels, the coder prints the lot and date, the checkweigher weighs every bottle and rejects the light and heavy ones, the vision system checks cap, label and code, and the case erector, packer and sealer make cases of 12. The palletiser builds pallets, the stretch wrapper wraps them and the pallet labeller labels them.
21. **Clean.** The clean-in-place skid CIP-501 cleans each vessel and line between products (pre-rinse, caustic, rinse, acid where needed, final rinse until the rinse water's conductivity matches the incoming water) ([Tractian CIP][tractian-cip], [ABB][abb-cip]). Rinse water goes to the wastewater pretreatment plant WW-601.

## Mass balance per batch

Mass is conserved at every step: what goes into a vessel either stays in it, leaves through a named route, or turns into something else in a reaction that keeps its mass. The figures below were recomputed by a short script from the tables in this document; any change to the recipe must keep both totals at 10,000 kg.

### Into the batch

| Stream | Into R-311, kg | Into M-321, kg | Total, kg |
| --- | ---: | ---: | ---: |
| Purified water | 2,000 | 4,322 | 6,322 |
| Sodium hydroxide 50% | 318 | | 318 |
| LABSA 96% | 1,200 | | 1,200 |
| Premix from R-311 | | 3,518 | (internal) |
| SLES 70% | | 1,200 | 1,200 |
| CAPB 30% | | 500 | 500 |
| Brine 25% | | 400 | 400 |
| Citric acid 50% | | 10 | 10 |
| Preservative | | 10 | 10 |
| Fragrance | | 30 | 30 |
| Dye solution 1% | | 10 | 10 |
| **Total** | **3,518** | **10,000** | **10,000** |

### Inside R-311

The LABSA's 1,200 kg is 1,156.8 kg of sulfonic acid (3,615 mol at 320 g/mol), 15.6 kg of free sulfuric acid (159 mol, each giving up two protons), 20.4 kg of free oil and 7.2 kg of water ([LABSA data sheet][labsa]: 96.4% active, 1.3% free sulfuric acid, 1.7% free oil). Together the acids carry 3,933 mol of acid, which takes 157.3 kg of NaOH; 159.0 kg is charged (3,975 mol), about 1% more. This agrees with the data sheet's total acidity of 130 mg NaOH per gram: the composition gives 131 mg/g. The reaction turns the acids into 1,236 kg of sodium LAS and 22.6 kg of sodium sulfate and forms 70.9 kg of water, all inside the same 3,518 kg: neutralisation changes what the mass is, not how much there is. The 42 mol (1.7 kg) of caustic left over is taken up in M-321 by the citric acid (5.0 kg, 26 mol, which can take 78 mol), leaving sodium citrate.

Heat: 3,933 mol × 57 kJ/mol = 224 MJ. With a heat capacity of 3.6 kJ/(kg·K) (*estimate* for a 35% surfactant paste) the charge would rise 17.7 K with no cooling; dosing the acid over 38 minutes asks about 100 kW of the jacket, inside the chiller's duty (see [CH-711](#ch-711-glycol-chiller)).

### Out of the batch

| Where it goes | kg |
| --- | ---: |
| 19,125 bottles at a mean fill of 520.0 g | 9,945 |
| Rework tank TK-363: line purge at the start and end of the batch and the contents of rejected bottles | 15 |
| Cleaning loss: product left in vessels and lines, rinsed to WW-601 | 30 |
| Quality control samples | 3 |
| Retained samples, kept for the product's shelf life | 2 |
| Bag filter hold-up and spent bags | 5 |
| **Total** | **10,000** |

The rework tank's content goes back into a later batch of the same product, at most 2% of that batch (*estimate*), and is recorded in both batches' genealogy. The 19,125 bottles make 1,593 cases with 9 bottles carried to the next batch, and 14.75 pallets at 108 cases a pallet (18 cases a layer, 6 layers, *estimate*).

## Timing and capacity

| Step | Time | Note |
| --- | --- | --- |
| R-311 neutralisation | about 1.5 h | Water and caustic 15 min, acid 38 min under cooling, hold 15 min, transfer 20 min (*estimate*) |
| M-321 blend | about 2.5 h | Charges 45 min, SLES 30 min, minors and pH 20 min, brine in steps 30 min, sample 15 min, then transfer 30 min (*estimate*; published cycles are 2 to 4 h with a 30 to 60 min quality release, *estimate*) |
| Quality release | 30 to 60 min | Lab checks while the batch waits in a holding tank; the microbe result follows within 48 h, so the batch's pallets stay on hold until it is in |
| Filling 19,125 bottles | 2.66 h at 120 bottles a minute | 3.7 t an hour at full rate |

One mixer making a batch every 3 to 3.5 hours keeps one line at 120 bottles a minute busy at an OEE near 80%, so the plant is balanced. The plant works two 12-hour shifts, 06:00 to 18:00 and 18:00 to 06:00, five days a week (*estimate*). Six batches a day, 60 t or about 115,000 bottles, take the line about 20 of the 24 hours (6 × 2.66 h at full rate ÷ 0.80), which leaves about 4 hours a day of margin; that is 30 batches a week. The 12 m³ mixer and two 15 m³ holding tanks give one and a half batches of buffer between making and filling.

## Machines

Every machine has a tag that says its area and its place: 100 receiving and storage, 200 water, 300 processing, 400 the packaging line, 500 cleaning, 600 wastewater, 700 utilities, 800 control. Instrument tags follow the ISA-5.1 letters (LT level transmitter, LSHH high-high level switch, TT temperature, PT pressure, PDT differential pressure, FT flow, AT analyser, WT weight, VT vibration, JT power, ZS position switch).

Each data sheet gives the machine's purpose, capacity and rate, materials of construction, drive and power, instruments and signals, interlocks, failure modes, maintenance and hazards. The failure modes are set out with their readings and limits in [Failure modes and their limits](#failure-modes-and-their-limits), and the maintenance with its intervals in [Planned maintenance](#planned-maintenance). Sizes, powers and rates not linked to a source are *estimates* fitted to the batch and line above.

The same data sheets are typed data in `src/plant/plants/dish-soap/sheets/`, where each fact carries its source's link or the word estimate, and each machine is placed on the station, tank or equipment that stands for it in the simulation. A change to a data sheet is made in both places.

### Receiving and storage

#### U-101 tanker unloading station

- **Purpose:** couples a road tanker to the bulk tank of its own material and pumps the load in.
- **Capacity and rate:** one 20 to 25 t tanker in about an hour; P-101A to D rotary lobe pumps, one for each material, 30 m³/h each.
- **Materials:** 316L stainless steel pipework; reinforced PTFE-lined hoses; a dry-break coupling per material, each a different size or key so a caustic hose cannot meet the acid line.
- **Drive and power:** P-101A to D, a 7.5 kW motor each on a variable speed drive; one runs at a time.
- **Instruments and signals:** coupling position switches ZS-101A to D (which material is coupled), tanker earth monitor, flow meter and totaliser FT-101A to D on each material's line, discharge pressure PT-101A to D, pump motor current.
- **Interlocks:** the transfer starts only when the coupled material matches the selected tank, quality has released the delivery, the tank's free volume exceeds the delivery, and the earth monitor is healthy. It stops at the tank's high level and is tripped at its high-high level by the safety controller.
- **Failure modes:** hose or coupling leak; pump seal leak; pump bearing wear.
- **Maintenance:** hoses inspected before each use, pressure tested yearly and replaced every two years; coupling seals every six months; the pump by the lobe pump plan.
- **Hazards:** corrosive splash from LABSA and caustic, a moving tanker, a whipping hose, spills. The bay is bunded with a closed drain valve, and a safety shower and eyewash stand within 10 seconds' walk.

#### TK-111 SLES bulk tank

- **Purpose:** holds SLES 70% paste warm enough to pump.
- **Capacity and rate:** 50 m³ (about 55 t, a week and a half at 30 batches a week); P-111 rotary lobe pump 10 m³/h.
- **Materials:** 316L stainless steel, insulated; warm-water heating coil. Stepan advises 316 stainless steel and rotary positive displacement pumps for this paste ([STEOL CS-270][steol]).
- **Drive and power:** P-111 5.5 kW on a variable speed drive.
- **Instruments and signals:** radar level LT-111, independent high-high level switch LSHH-111, product temperature TT-111, heating water valve, P-111 discharge pressure and current.
- **Interlocks:** P-111 runs only above low-low level and above 20 °C; the heating water closes at 45 °C product and is never above 60 °C ([Texapon N 70 specification][texapon-spec]); unloading only from the SLES coupling.
- **Failure modes:** cold paste that will not pump; heating coil leak (water dilutes the paste into its gel range); level transmitter drift; the pump's own modes.
- **Maintenance:** level checked against each delivery's mass; heating coil pressure test yearly; tank inspection every two years under a confined-space permit.
- **Hazards:** the paste damages eyes; spills are very slippery; the tank is a confined space.

#### TK-112 LABSA bulk tank

- **Purpose:** holds LABSA at 30 to 40 °C, where it pumps.
- **Capacity and rate:** 50 m³; P-112 rotary lobe pump 5 m³/h into the dosing skid.
- **Materials:** 316L stainless steel ([LABSA data sheet][labsa]), insulated with a warm-water coil; a desiccant breather, since sulfur trioxide gathers in the headspace.
- **Drive and power:** P-112 4 kW on a variable speed drive.
- **Instruments and signals:** radar level LT-112, LSHH-112, TT-112, P-112 discharge pressure and current.
- **Interlocks:** unloading only from the LABSA coupling; P-112 runs only when R-311 has asked for acid and both acid block valves are proven open; high-high level trip.
- **Failure modes:** heating loss (the acid thickens); level transmitter drift; pump seal leak.
- **Maintenance:** as TK-111; the breather's desiccant changed monthly.
- **Hazards:** LABSA is corrosive and can permanently damage eyes and skin (UN2584, class 8) ([CAMEO][cameo-labsa]); it reacts violently with caustic, so the two never share a line, a bund drain or a hose.

#### TK-113 caustic soda bulk tank

- **Purpose:** holds 50% sodium hydroxide.
- **Capacity and rate:** 30 m³ (about 45 t); P-113 centrifugal pump 10 m³/h.
- **Materials:** 316L stainless steel, insulated and heat traced; no aluminium, zinc or galvanised parts anywhere it reaches, since caustic attacks them and gives off hydrogen ([CAMEO][cameo-naoh]).
- **Drive and power:** P-113 5.5 kW.
- **Instruments and signals:** LT-113, LSHH-113, TT-113 product and line temperatures, heat tracing current, P-113 pressure and current.
- **Interlocks:** P-113 runs only above low-low level and above 15 °C; unloading only from the caustic coupling; high-high level trip.
- **Failure modes:** heat tracing failure (the caustic crystallises in lines and pumps); level drift; pump seal leak.
- **Maintenance:** heat tracing checked each autumn and its current watched; as TK-111 otherwise.
- **Hazards:** severe burns to eyes and skin; heat and spattering when diluted.

#### TK-114 CAPB bulk tank

- **Purpose:** holds the cocamidopropyl betaine 30% solution, the one bulk raw material that needs no heating.
- **Capacity and rate:** 30 m³ (about 31 t at 1.04 kg/L, two weeks at 30 batches a week, *estimate*); P-114 centrifugal pump 10 m³/h into the dosing skid.
- **Materials:** 316L stainless steel, since the solution carries about 5% salt (*estimate*); a filtered vent.
- **Drive and power:** P-114 4 kW.
- **Instruments and signals:** radar level LT-114, independent high-high level switch LSHH-114, product temperature TT-114, P-114 discharge pressure and current.
- **Interlocks:** P-114 runs only above low-low level; unloading only from the CAPB coupling; high-high level trip.
- **Failure modes:** level transmitter drift; microbial growth in a tank left with a diluted heel; pump seal leak.
- **Maintenance:** as TK-111, without the heating coil test; a microbe count on the tank's sample point monthly (*estimate*).
- **Hazards:** the solution irritates eyes and skin (*estimate* from the usual supplier classification; the delivered grade's safety data sheet decides); spills are slippery; the tank is a confined space.

#### U-115 drum and IBC station

- **Purpose:** empties drums and intermediate bulk containers of the minor ingredients into their day tanks.
- **Capacity and rate:** one IBC (1 m³) in about 20 minutes; a 1,500 kg platform scale.
- **Materials:** 316L stainless steel lines; air-operated double-diaphragm pumps P-115A to D with PTFE diaphragms, one for each material.
- **Drive and power:** compressed air from AC-701.
- **Instruments and signals:** container barcode scanner, scale weight WT-115, earth monitor for the fragrance.
- **Interlocks:** the transfer runs only when the scanned container's material matches the day tank and its lot is released; the fragrance transfer only with the earth clamp proven.
- **Failure modes:** diaphragm rupture; scale drift.
- **Maintenance:** diaphragms every 2,000 hours of running; scale checked with a test weight weekly.
- **Hazards:** manual handling; flammable fragrance (bonded and grounded, kept in a small bund); the preservative sensitises skin.

#### TK-121 to TK-124 day tanks

- **Purpose:** hold the minor ingredients next to the mixer: TK-121 fragrance (1 m³), TK-122 dye solution (0.5 m³), TK-123 preservative (0.5 m³), TK-124 citric acid 50% (1 m³).
- **Capacity and rate:** dosing by loss in weight at up to 5 kg/min each.
- **Materials:** 316L stainless steel; each on three load cells.
- **Drive and power:** a small gear or diaphragm dosing pump each, 0.37 kW.
- **Instruments and signals:** load cells WT-121 to 124, low level, dosing valve positions.
- **Interlocks:** a dose runs only when the batch phase asks for that material; the fragrance tank is bonded and grounded.
- **Failure modes:** load cell drift; dosing pump wear (slow dose).
- **Maintenance:** load cells checked with a test weight monthly; pumps yearly.
- **Hazards:** as U-115.

#### TK-131 brine dissolver

- **Purpose:** dissolves bagged salt in purified water to a 25% brine.
- **Capacity and rate:** 5 m³; a batch of brine in 45 minutes; P-131 centrifugal pump 10 m³/h through a 25 µm cartridge filter.
- **Materials:** 316L stainless steel; a bag-tip hopper with a dust extraction hood.
- **Drive and power:** agitator 2.2 kW; P-131 3 kW.
- **Instruments and signals:** LT-131, density AT-131 (25% brine reads about 1.19 g/mL), filter differential pressure PDT-131.
- **Interlocks:** brine is released to the skid only when AT-131 reads 24.5 to 25.5%.
- **Failure modes:** undissolved salt; cartridge filter plugging; agitator modes.
- **Maintenance:** cartridge changed on differential pressure; agitator by the agitator plan.
- **Hazards:** manual handling of 25 kg bags; slippery floors.

### Purified water

#### F-201 multimedia filter

- **Purpose:** takes suspended solids out of the mains water.
- **Capacity and rate:** 6 m³/h.
- **Materials:** lined steel vessel; sand, anthracite and garnet; automatic backwash valves.
- **Drive and power:** none of its own (mains pressure); the backwash uses the mains.
- **Instruments and signals:** differential pressure PDT-201, inlet turbidity.
- **Interlocks:** one backwash at a time across the water train, so the purified water tank is never starved by two.
- **Failure modes:** bed plugging (high differential pressure); breakthrough (turbidity).
- **Maintenance:** backwash at 1.0 to 1.2 bar differential pressure or every 24 hours ([Chemical Engineering][mmf-backwash]); media topped up yearly.
- **Hazards:** pressure vessel.

#### SF-202 softener

- **Purpose:** takes calcium and magnesium out so they do not scale the reverse osmosis membranes.
- **Capacity and rate:** duplex, one column in service while the other regenerates; 6 m³/h.
- **Materials:** fibreglass vessels, cation resin, a salt brine tank.
- **Drive and power:** none (mains pressure).
- **Instruments and signals:** treated volume per column, outlet hardness AT-202 (an online calcium monitor) ([Chemical Processing][softening]).
- **Interlocks:** a column regenerates at about 90% of its rated capacity ([Solenis][softener]).
- **Failure modes:** hardness breakthrough; resin fouling; empty brine tank.
- **Maintenance:** salt topped up weekly; resin replaced every five to seven years.
- **Hazards:** salt handling.

#### RO-203 reverse osmosis unit

- **Purpose:** takes out dissolved salts and organics; the heart of the purified water.
- **Capacity and rate:** 5 m³/h permeate at 75% recovery; the reject goes to drain.
- **Materials:** 316L stainless steel high-pressure side, fibreglass pressure vessels, polyamide membranes; sodium metabisulfite dosing to remove chlorine before the membranes, with an ORP probe ([Lab Manager][usp-water]); a 5 µm cartridge pre-filter.
- **Drive and power:** high-pressure pump 7.5 kW.
- **Instruments and signals:** feed and permeate conductivity, permeate and reject flow, feed, concentrate and permeate pressures (so flow, salt passage and pressure drop can be normalised), ORP, pre-filter differential pressure.
- **Interlocks:** the high-pressure pump stops on low feed pressure and on high ORP (chlorine reaching the membranes); permeate is sent to drain while its conductivity is above the limit.
- **Failure modes:** membrane fouling and scaling; membrane damage (salt passage); pump modes.
- **Maintenance:** clean in place when normalised permeate flow falls 10%, salt passage rises 5 to 10% or pressure drop rises 10 to 15% ([Water Technology][ro-cleaning]); membranes replaced every three to five years (*estimate*).
- **Hazards:** high pressure; cleaning chemicals.

#### UV-204 ultraviolet unit

- **Purpose:** kills microbes in the permeate before it is stored.
- **Capacity and rate:** 6 m³/h.
- **Materials:** 316L stainless steel chamber, quartz sleeve, low-pressure 254 nm lamp.
- **Drive and power:** 0.2 kW.
- **Instruments and signals:** UV intensity sensor, lamp hours, lamp status.
- **Interlocks:** water bypasses to drain, never to the tank, when intensity is below its alarm limit.
- **Failure modes:** lamp ageing; sleeve fouling; lamp failure.
- **Maintenance:** lamp every 8,000 to 10,000 hours or yearly ([UNH][uv-guide], [Sanitron][uv-sanitron]); sleeve cleaned monthly.
- **Hazards:** UV light on the eyes during maintenance.

#### TK-205 purified water tank and P-206 loop

- **Purpose:** stores purified water and keeps it moving round a loop to the points of use.
- **Capacity and rate:** 20 m³ tank; P-206 centrifugal pump 12 m³/h round the loop at at least 1 m/s.
- **Materials:** 316L stainless steel, orbital-welded loop, a 0.2 µm vent filter.
- **Drive and power:** P-206 7.5 kW.
- **Instruments and signals:** LT-205, loop return conductivity AT-205 and temperature, sample valves for the weekly microbe test.
- **Interlocks:** P-206 stops on low-low level; the loop is sanitised with 80 °C water on a schedule, with points of use locked out while it is hot.
- **Failure modes:** biofilm (a rising microbe count); vent filter blocked; pump modes.
- **Maintenance:** hot-water sanitisation monthly; vent filter every six months; microbe samples weekly.
- **Hazards:** hot water during sanitisation; confined space.

### Processing

#### WD-301 weigh and dosing skid

- **Purpose:** measures every bulk material into R-311 and M-321 by mass.
- **Capacity and rate:** Coriolis mass flow meters FT-301 water, FT-302 caustic, FT-303 LABSA, FT-304 SLES, FT-305 CAPB, FT-306 brine, each at 0.1 to 0.2% of reading (*estimate*); the minors by loss in weight from their day tanks.
- **Materials:** 316L stainless steel; double block valves in series on the acid and caustic lines.
- **Drive and power:** the raw material pumps; valves on compressed air.
- **Instruments and signals:** each meter's mass, flow, density and drive gain; each valve's position; the dosing controllers' outputs.
- **Interlocks:** one route per material at a time; acid and caustic never routed to the same vessel at the same moment; the acid dose is slowed and stopped by R-311's temperature.
- **Failure modes:** meter zero drift; control valve stiction; a block valve passing.
- **Maintenance:** meter verification monthly by the meter's own check, which compares the tube stiffness with the baseline set at calibration without stopping the process ([Emerson, Smart Meter Verification][micromotion-smv]), and against the load cells of the receiving vessel each batch, which also shows zero drift; valve stroke test yearly.
- **Hazards:** corrosive lines under pressure.

#### R-311 neutralisation reactor

- **Purpose:** neutralises LABSA with caustic into the sodium LAS premix, under cooling.
- **Capacity and rate:** 4.5 m³ (a 3,518 kg charge fills it to about 75%); about 1.5 hours a premix.
- **Materials:** 316L stainless steel, dished ends, glycol cooling jacket; agitator A-311 with a pitched-blade turbine and a double mechanical seal.
- **Drive and power:** A-311 11 kW with gearbox and variable speed drive.
- **Instruments and signals:** two product temperature sensors (TT-311A to the controller, TT-311B to the safety controller), radar level LT-311, load cells WT-311, recirculation pH AT-311, jacket glycol flow FT-312 and inlet and outlet temperatures TT-312 and TT-313, agitator current and speed, manway switch ZS-311.
- **Interlocks:** acid dosing needs the agitator proven running, glycol flowing, the water and caustic charged and the temperature under 30 °C; the acid slows above 35 °C and stops at 38 °C; the safety controller closes both acid block valves and stops P-112 at 40 °C or at high-high level; the agitator stops when the manway opens.
- **Failure modes:** jacket fouling (less heat removed); agitator gearbox and bearing wear; agitator seal leak; temperature sensor drift; pH probe drift.
- **Maintenance:** by the agitator, seal, gearbox and instrument plans; vessel inspection every two years under a confined-space permit.
- **Hazards:** corrosive contents, heat, rotating agitator, confined space.

#### M-321 main mixer

- **Purpose:** blends the premix with water, SLES, betaine, minors and brine into finished soap.
- **Capacity and rate:** 12 m³ (a 10 t batch at 1.035 kg/L is 9.7 m³, 80% full); about 2.5 hours a batch.
- **Materials:** 316L stainless steel, jacketed for tempered water at most 60 °C or glycol; agitator A-321, an anchor with scrapers and a pitched-blade turbine on one shaft; high-shear rotor-stator mixer HS-321 in a recirculation loop that returns below the liquid surface ([Silverson][silverson-sles]); three load cells WT-321.
- **Drive and power:** A-321 15 kW, HS-321 22 kW, both on variable speed drives. Silverson's batch high-shear mixers run from 1 to 200 hp ([Silverson batch mixers][silverson-batch]).
- **Instruments and signals:** WT-321 batch weight, LT-321, TT-321, jacket temperatures, inline viscometer AT-323 and pH probe AT-324 in the HS-321 loop, motor currents and speeds of A-321 and HS-321, gearbox vibration VT-321 and oil temperature, manway switch ZS-321.
- **Interlocks:** the agitators stop when the manway opens; HS-321 runs only with its loop valves open and the level above its minimum (no dry running); high-high level trip; the batch may leave only to a holding tank that is empty and clean.
- **Failure modes:** agitator gearbox wear and oil ageing; motor overload in the SLES gel range; agitator seal leak; high-shear rotor and stator wear; load cell drift.
- **Maintenance:** by the agitator, gearbox, seal, high-shear and load cell plans.
- **Hazards:** rotating agitators, hot water in the jacket, confined space.

#### Transfer pumps

Rotary lobe pumps move the thick streams: P-101A to D tanker unloading, P-111 SLES, P-112 LABSA, P-312 premix to M-321, P-322 M-321 through F-331 and DA-341 to holding, and P-361 holding tanks to the filler. Centrifugal pumps move the thin ones: P-113 caustic, P-114 CAPB, P-131 brine, P-206 purified water, and the CIP pumps P-501 and P-502.

- **Purpose:** move each material along its route at the rate the step asks.
- **Capacity and rate:** lobe pumps 5 to 30 m³/h; centrifugal pumps 10 to 20 m³/h.
- **Materials:** 316L stainless steel wetted parts; lobe pumps with double flushed mechanical seals on product and SLES, single seals elsewhere; EPDM or FKM elastomers to suit each material.
- **Drive and power:** 3 to 7.5 kW motors; the lobe pumps on variable speed drives.
- **Instruments and signals:** suction and discharge pressure, motor current, speed, bearing housing vibration and temperature on pumps above 5 kW, seal pot level on double seals.
- **Interlocks:** a lobe pump trips on high discharge pressure, since a positive displacement pump against a closed valve bursts something; a centrifugal pump stops on low suction level or no flow (no dry running); every pump stops when its route is not proven.
- **Failure modes:** mechanical seal leak; bearing wear (vibration and temperature); cavitation; motor overload; worn lobes (low output).
- **Maintenance:** by the pump plan: seal checks each shift, vibration readings monthly, bearings and seals renewed on condition (*estimate*).
- **Hazards:** rotating shafts, the contents' own hazards at a leaking seal.

#### AT-323 inline viscometer and AT-324 pH probe

- **Purpose:** read the batch's viscosity and pH while it is made, so brine and citric acid are dosed against readings, not guesses.
- **Capacity and rate:** viscometer 0 to 5,000 mPa·s, temperature compensated to 20 °C; pH 2 to 12.
- **Materials:** 316L stainless steel sensor bodies; glass pH electrode with a gel reference.
- **Drive and power:** 24 V instrument power.
- **Instruments and signals:** viscosity, pH, sensor temperature; for the pH probe also slope, offset and reference impedance.
- **Interlocks:** a reading outside its plausible range or a failed calibration takes the dosing loop to manual and asks quality.
- **Failure modes:** viscometer drift against the lab; pH electrode ageing (slope and offset), reference fouling.
- **Maintenance:** viscometer compared with the lab's Brookfield reading every batch; pH two-point calibration weekly, electrode replaced on slope or offset.
- **Hazards:** none beyond the line's.

#### F-331 bag filter

- **Purpose:** catches gel lumps, undissolved salt and foreign matter before the holding tanks.
- **Capacity and rate:** single size-2 bag housing, 20 m³/h; 100 µm polypropylene bag (*estimate*; 100 to 200 µm is usual).
- **Materials:** 316L stainless steel housing with a hinged lid on a swing bolt and a vent.
- **Drive and power:** none (P-322 pushes through it).
- **Instruments and signals:** differential pressure PDT-331, lid closed switch ZS-331.
- **Interlocks:** P-322 runs only with the lid proven closed; the housing must be drained and vented before the lid opens.
- **Failure modes:** bag loading (rising differential pressure); bag burst (a sudden fall).
- **Maintenance:** bag changed on differential pressure or after each product changeover; lid seal every six months.
- **Hazards:** product under pressure when the lid is opened; spills.

#### DA-341 vacuum deaerator

- **Purpose:** takes the air out of the batch so bottles fill without foam and to the right weight.
- **Capacity and rate:** thin-film vacuum deaerator, 20 m³/h, at about -0.8 bar gauge.
- **Materials:** 316L stainless steel; a liquid-ring vacuum pump.
- **Drive and power:** vacuum pump 4 kW; discharge through P-322's second stage or its own lobe pump.
- **Instruments and signals:** vacuum PT-341, level LT-341, foam probe, outlet density.
- **Interlocks:** the inlet closes on high level or foam reaching the vacuum line.
- **Failure modes:** vacuum pump wear (poor vacuum); foam carry-over.
- **Maintenance:** vacuum pump seal water and bearings every 8,000 hours (*estimate*); vessel cleaned in each CIP.
- **Hazards:** vacuum vessel; rotating pump.

#### TK-361 and TK-362 holding tanks

- **Purpose:** hold finished batches while quality checks them, then feed the filler.
- **Capacity and rate:** 15 m³ each, one and a half batches; P-361 to the filler at up to 6 m³/h.
- **Materials:** 316L stainless steel, cone bottom, slow agitator, sample valve.
- **Drive and power:** agitator 2.2 kW.
- **Instruments and signals:** LT-361 and 362, TT-361 and 362, the batch's quality status.
- **Interlocks:** a tank feeds the filler only when its batch is released; a tank receives a batch only when empty and cleaned; one tank fills while the other feeds.
- **Failure modes:** level drift; agitator modes; microbial growth in a tank left with a heel, read by the batch's microbe count (see [Tanks, vessels and dosing](#tanks-vessels-and-dosing)).
- **Maintenance:** cleaned between products and at least weekly; inspection every two years.
- **Hazards:** confined space.

#### TK-363 rework tank

- **Purpose:** collects line purges and the contents of rejected bottles for return to a later batch.
- **Capacity and rate:** 2 m³ on load cells.
- **Materials:** 316L stainless steel.
- **Drive and power:** agitator 1.1 kW; an air-operated diaphragm pump returns the rework to M-321, measured by loss in weight on WT-363 (*estimate*).
- **Instruments and signals:** WT-363, the lots whose product it holds.
- **Interlocks:** rework returns only to a batch of the same product, at most 2% of it, and only once quality has released the rework.
- **Failure modes:** load cell drift; microbial growth if left too long (the rework is used within 72 hours or discarded).
- **Maintenance:** cleaned weekly.
- **Hazards:** as the holding tanks.

#### QC-371 quality lab

- **Purpose:** checks raw materials, batches, packaging and water, and keeps retained samples.
- **Capacity and rate:** a batch's full check in 30 to 60 minutes; microbe results in 48 hours.
- **Materials:** pH meter, Brookfield viscometer, density meter, titrators for anionic active matter (ISO 2271) and salt, colour and odour panel, incubator, cap torque tester, test weights for the checkweigher, a retained-sample store.
- **Drive and power:** bench instruments.
- **Instruments and signals:** each result with its sample, method, analyst and time.
- **Interlocks:** a batch, delivery or rework is released only with every result in and inside its specification, by someone other than the person who made it.
- **Failure modes:** an instrument out of calibration; a sample mixed up; a queue of samples that holds batches.
- **Maintenance:** instruments calibrated on a calendar; the balance checked daily.
- **Hazards:** chemicals in small amounts; the incubator's cultures.

### Packaging line L-401

The line fills 500 mL bottles at 120 a minute. The filler and capper are a monoblock: they share one drive and starwheels, so a stop of either stops both at once, and filled bottles never stand open. Accumulation tables hold about three minutes of empty bottles before the filler, two minutes of capped bottles before the labeller and two minutes before the case packer (*estimates*), so a short stop downstream does not stop the filler and a short stop upstream does not starve the packer. Each machine runs faster than the line so that it can empty its accumulation after a stop: the filler is the constraint, and the rest are rated at 125 to 150% of its speed.

#### UN-401 bottle unscrambler

- **Purpose:** turns bottles from the bulk hopper upright and spaced onto the conveyor.
- **Capacity and rate:** 180 bottles a minute.
- **Materials:** stainless steel frame, food-grade plastic guides.
- **Drive and power:** 3 kW.
- **Instruments and signals:** hopper level, fallen-bottle detection, outfeed full photoeye.
- **Interlocks:** guard doors stop it and need a person to reset; it pauses when the outfeed is full.
- **Failure modes:** bottle jams (minor stops); orientation sensor faults.
- **Maintenance:** guides and sensors cleaned each shift; drive chain yearly.
- **Hazards:** pinch points; manual hopper loading.

#### AR-402 air rinser

- **Purpose:** turns each bottle over and blows it out with clean, ionised compressed air.
- **Capacity and rate:** 180 bottles a minute.
- **Materials:** stainless steel; point-of-use filters bringing the air to ISO 8573-1 oil class 1 (at most 0.01 mg/m³) ([Atlas Copco][iso8573]).
- **Drive and power:** 1.5 kW plus compressed air.
- **Instruments and signals:** air pressure PT-402, ioniser status, filter differential pressure.
- **Interlocks:** the rinser stops the line's infeed when the air pressure is below 4 bar, so unrinsed bottles never reach the filler.
- **Failure modes:** low air pressure; filter blocked; ioniser failure.
- **Maintenance:** point-of-use filters every six months or on differential pressure.
- **Hazards:** noise; compressed air.

#### FL-403 filler

- **Purpose:** fills each bottle to its target weight from the bottom up, so the soap does not foam.
- **Capacity and rate:** rotary net-weight filler, 24 heads, 120 bottles a minute. A commercial filler of this kind runs 33 to 667 bottles a minute with 15 to 66 heads and a standard deviation under 0.5 g at 1 L, and lists dishwashing liquid among its products ([Hema QCARE][hema]); the plant's filler holds a standard deviation of 1.0 g on 520 g (*estimate*).
- **Materials:** 316L stainless steel product contact parts, EPDM seals, cleaned in place.
- **Drive and power:** 5.5 kW main drive shared with CP-404; a load cell per head.
- **Instruments and signals:** weight per head per bottle, fill time per head, bowl level and pressure, nozzle drip detection, guard door switches.
- **Interlocks:** no bottle, no fill; guard doors stop it (stop category 1) and need a person to reset; it stops with the capper.
- **Failure modes:** nozzle valve seal wear (drips and a wide spread of weights); nozzle clogging by dried soap or a gel lump (one head fills slower than the others); weigh cell drift; foam overfill.
- **Maintenance:** nozzle seals every 2,000 hours; weigh cells checked with test weights weekly; cleaned in place at each changeover, which also flushes the nozzles.
- **Hazards:** pinch points at the starwheels; slippery floors.

#### CP-404 capper

- **Purpose:** feeds, places and tightens a 28 mm cap on each bottle to its torque.
- **Capacity and rate:** rotary 8-head chuck capper, 120 bottles a minute, with a cap sorter and elevator.
- **Materials:** stainless steel; chucks with replaceable rubber inserts; magnetic torque clutches per head.
- **Drive and power:** shares FL-403's drive; cap elevator 0.75 kW.
- **Instruments and signals:** application torque per head (servo heads read it directly; the audit tester confirms it), cap present and cap height sensors, chuck insert cycle counters.
- **Interlocks:** guard doors as the filler; it stops itself after five low-torque bottles in a row from one head, and the bottles go to reject.
- **Failure modes:** chuck insert wear (low torque); clutch magnet weakening (wide torque spread); cap chute jams (minor stops); cross-threaded or cocked caps.
- **Maintenance:** chuck inserts every 1.5 million cycles (*estimate*); clutches checked monthly; torque audit by quality hourly and at each changeover.
- **Hazards:** rotating heads, pinch points.

#### LB-405 labeller

- **Purpose:** applies a front and a back pressure-sensitive label.
- **Capacity and rate:** 150 bottles a minute; label placement within ±0.5 mm ([UNITEC-D labeller guide][unitec-label]).
- **Materials:** stainless steel; servo label heads.
- **Drive and power:** 4 kW.
- **Instruments and signals:** label gap sensors, web break detection, roll barcode scanner, label-present sensor.
- **Interlocks:** the roll's barcode must match the product at each changeover before it runs; guard doors.
- **Failure modes:** misfeeds and skewed labels; web breaks; sensor dirt.
- **Maintenance:** adhesive roller cleaned every 40 hours, peel edge every 200 hours, sensors calibrated every 500 hours, a full audit every 1,000 hours ([UNITEC-D labeller guide][unitec-label]); label rolls changed on the low-roll warning.
- **Hazards:** pinch points at the applicator.

#### CD-406 lot and date coder

- **Purpose:** prints the lot, best-before date and time on each bottle's shoulder.
- **Capacity and rate:** continuous ink jet, two lines of text at line speed.
- **Materials:** printhead in stainless steel; ink and make-up fluid cartridges.
- **Drive and power:** 0.2 kW.
- **Instruments and signals:** ink viscosity and level, make-up level, printhead status, print confirmation.
- **Interlocks:** the line does not start unless the coder's message matches the batch now filling.
- **Failure modes:** nozzle blockage; ink viscosity drift; empty cartridges; missing prints (caught by VI-408).
- **Maintenance:** core service at up to 14,000 hours ([Videojet 1000 Line][videojet]); cartridges as they run out; printhead cleaned weekly.
- **Hazards:** solvent ink vapour, flammable make-up fluid.

#### CW-407 checkweigher with reject

- **Purpose:** weighs every bottle and rejects any outside its limits.
- **Capacity and rate:** 150 bottles a minute, weighing to a standard deviation of 0.3 g (*estimate*). Automatic checkweighers are governed by OIML R51 rather than the non-automatic scale rules.
- **Materials:** stainless steel; air-blast reject into a locked bin.
- **Drive and power:** 1 kW plus compressed air.
- **Instruments and signals:** each weight, the running mean and standard deviation, reject confirmation, bin full, metal-free test pack results.
- **Interlocks:** a failed reject confirmation or a full bin stops the line, so a bad bottle never passes because the reject failed; light bottles below 502.0 g are always rejected.
- **Failure modes:** zero drift and span drift; reject mechanism failure.
- **Maintenance:** reject check with a test pack 20 times at the start of every shift and at each changeover, calibration daily or at each product change ([Thermo Fisher][checkweigher]).
- **Hazards:** none beyond the line's.

#### VI-408 vision inspection

- **Purpose:** checks every bottle's cap height, label presence and position, and that the code is present and readable.
- **Capacity and rate:** 150 bottles a minute.
- **Materials:** cameras and LED lights in stainless housings.
- **Drive and power:** 0.3 kW.
- **Instruments and signals:** pass and fail per check, false reject rate, light intensity.
- **Interlocks:** shares the checkweigher's reject confirmation.
- **Failure modes:** lighting ageing (false rejects); a lens fouled; a wrong reference image after changeover.
- **Maintenance:** lenses cleaned each shift; reference images checked at each changeover.
- **Hazards:** none beyond the line's.

#### CV-409 conveyors and accumulation

- **Purpose:** carry bottles and cases between machines and hold the accumulation that decouples them.
- **Capacity and rate:** table-top chain conveyors at up to 150 bottles a minute; three accumulation tables.
- **Materials:** stainless steel frames, plastic chains, lubricated by dry lube.
- **Drive and power:** about 15 drives of 0.75 to 1.5 kW each.
- **Instruments and signals:** photoeyes for full, low and jammed; motor currents.
- **Interlocks:** a photoeye blocked for more than 3 seconds is a jam; each drive stops on overload.
- **Failure modes:** jams; chain wear and stretch; drive overload.
- **Maintenance:** chains checked for wear monthly; gearmotors yearly.
- **Hazards:** pinch points at transfers.

#### CE-410 case erector, PK-411 case packer and CS-412 case sealer

- **Purpose:** form a case from a flat blank, put 12 bottles in it and seal it.
- **Capacity and rate:** 12 cases a minute each (the line makes 10).
- **Materials:** stainless steel frames; hot-melt glue units; vacuum suction cups; the packer's pick-and-place head.
- **Drive and power:** 3 to 5 kW each with servos; hot-melt units 3 kW.
- **Instruments and signals:** glue temperature, vacuum level, blank magazine low, bottle count per case, case present.
- **Interlocks:** guard doors and light curtains stop them (stop category 1) and need a person to reset; no case, no pack.
- **Failure modes:** glue too cold or nozzle blocked (open cases); suction cup wear (dropped blanks); miscounted cases; jams.
- **Maintenance:** suction cups every 500 hours; glue nozzles cleaned weekly; hot-melt tank yearly.
- **Hazards:** hot melt burns at 160 to 180 °C; pinch points.

#### PZ-413 palletiser

- **Purpose:** stacks cases on a pallet, 18 cases a layer, 6 layers.
- **Capacity and rate:** a robot with a vacuum gripper, 12 cases a minute; a pallet every 11 minutes at line rate. A compressed-air gripper of this kind, OnRobot's VGP30, works from 5 to 60% vacuum, with 30% common for cardboard boxes, and lifts up to 30 kg of cardboard boxes ([OnRobot VGP30][vgp30]); a full case weighs about 7 kg (*estimate*).
- **Materials:** a fenced cell with a light curtain at the pallet exit; pallet dispenser.
- **Drive and power:** robot 6 kW; vacuum generators on compressed air.
- **Instruments and signals:** gripper vacuum level, case count, pallet present, robot joint torques.
- **Interlocks:** the robot stops when the cell gate opens or the light curtain is broken, and restarts only after a person resets it from outside the cell.
- **Failure modes:** vacuum loss (dropped cases); suction cup wear; pallet dispenser jams; robot gear wear.
- **Maintenance:** suction cups every 1,000 hours; robot reducer grease every 10,000 hours (*estimate*); the cell's safety devices tested monthly.
- **Hazards:** the robot's reach; falling cases.

#### SW-414 stretch wrapper and PL-415 pallet labeller

- **Purpose:** wrap each pallet in stretch film so it travels in one piece, and label it with a scannable label that names its contents and lots.
- **Capacity and rate:** turntable wrapper, 30 pallets an hour; print-and-apply labeller putting a GS1 pallet label on two faces.
- **Materials:** steel frame, powered pre-stretch carriage.
- **Drive and power:** 3 kW wrapper; 0.5 kW labeller.
- **Instruments and signals:** film force, film break detection, rotations; label printed and verified by scanner.
- **Interlocks:** the turntable stops when its zone's photoeye or gate trips; a pallet whose label does not scan is held at the exit.
- **Failure modes:** film breaks (Lantech counts 3 to 7 a roll as typical on high-speed wrappers and lists seven causes, [Lantech][lantech]); label jams and failed scans.
- **Maintenance:** pre-stretch rollers cleaned weekly; turntable bearings yearly; labeller printhead cleaned at each ribbon change.
- **Hazards:** the turning pallet; forklift traffic at the exit.

### Cleaning

#### CIP-501 clean-in-place skid

- **Purpose:** cleans the vessels and lines between products and on a schedule, without taking them apart.
- **Capacity and rate:** three tanks (recovered water, 1.5% caustic, 1% acid), each 3 m³; supply pump P-501 20 m³/h so the lines see at least 1.5 m/s; return pump P-502.
- **Materials:** 316L stainless steel; plate heat exchanger heated from HW-721; spray balls in each vessel.
- **Drive and power:** P-501 7.5 kW, P-502 4 kW.
- **Instruments and signals:** supply and return conductivity AT-501 and AT-502 (1% caustic reads about 40 mS/cm at 25 °C, [ABB][abb-cip]), supply and return temperature, supply flow, tank levels, route valve positions.
- **Interlocks:** a route is cleaned only when it is proven isolated from product by double-seat valves; a vessel cannot be in production and in cleaning at once; its manway must be closed; each step completes only when its temperature, flow, concentration and time were all held.
- **Failure modes:** caustic too weak (conductivity); return too cold; supply pump modes; a route valve leaking.
- **Maintenance:** conductivity probes calibrated monthly; spray balls checked at each vessel inspection.
- **Hazards:** hot caustic and acid; the skid's own bund.

The plant's cleaning steps (from [Tractian CIP][tractian-cip]): pre-rinse with water at up to 40 °C for 3 to 5 minutes; caustic 1 to 2% at 70 to 85 °C for 15 to 30 minutes at at least 1.5 m/s; intermediate rinse 3 to 5 minutes; acid 0.5 to 1.5% at 65 to 75 °C for 10 to 20 minutes where scale is expected; final rinse until the return conductivity matches the incoming water.

### Wastewater

#### WW-601 wastewater pretreatment

- **Purpose:** collects rinse and cleaning water, evens out its flow and strength, corrects its pH and takes out solids before it goes to the sewer.
- **Capacity and rate:** 50 m³ equalisation tank (more than a day's flow); 5 m³/h through pH correction and a dissolved air flotation unit (*estimate*).
- **Materials:** coated concrete or fibreglass tank, 316L stainless steel dosing, flotation unit in steel.
- **Drive and power:** mixers, dosing pumps and a recycle pump, about 10 kW in all.
- **Instruments and signals:** level, pH in and out, temperature, discharge flow, composite sampler for chemical oxygen demand (COD) and surfactants.
- **Interlocks:** discharge stops when the outlet pH is outside 6 to 9; high level in the equalisation tank warns the cleaning programme to wait.
- **Failure modes:** pH probe drift; foaming; dosing pump failure; tank full.
- **Maintenance:** pH probes calibrated weekly; flotation skimmer monthly.
- **Hazards:** acid and caustic dosing chemicals; confined space.

For a liquid detergent plant that discharges directly to a river, US rules allow per 1,000 kg of product at most 1.80 kg of COD on any day and 0.60 kg as a 30-day average, 0.60 and 0.20 kg of BOD5, 0.39 and 0.13 kg of surfactants, and a pH of 6 to 9 ([40 CFR 417.162][cfr417]). The plant discharges to a sewer, where the local sewer authority sets the limits; these figures are its yardstick.

### Utilities

#### AC-701 air compressor and AD-702 dryer

- **Purpose:** supply dry, clean compressed air to valves, cylinders, the air rinser and the packaging line.
- **Capacity and rate:** oil-injected rotary screw compressor, 5 m³/min at 7.5 bar; refrigerated dryer to a pressure dew point of +3 °C (ISO 8573-1 class 4) with coalescing filters, and activated carbon at the air rinser for oil class 1 ([Atlas Copco][iso8573]).
- **Materials:** packaged units; a 3 m³ air receiver.
- **Drive and power:** compressor 30 kW; dryer 1.5 kW.
- **Instruments and signals:** discharge pressure and temperature, run and load hours, dew point, filter differential pressures, compressor power.
- **Interlocks:** the compressor shuts down on high discharge temperature (109 °C on Ingersoll Rand's oil-flooded screw, [Ingersoll Rand manual][ir-manual]); the air rinser stops the line on low pressure.
- **Failure modes:** overheating (dirty cooler, low oil); separator blocked; dryer failure (wet air); air leaks.
- **Maintenance:** coolant filter, separator and air filter yearly or at 2,000 hours; coolant every two years or 8,000 hours; motor bearings at four years or 16,000 hours ([Ingersoll Rand manual][ir-manual]).
- **Hazards:** stored pressure, noise, hot surfaces.

#### CH-711 glycol chiller

- **Purpose:** cools R-311 during neutralisation and M-321 before the minors go in.
- **Capacity and rate:** air-cooled chiller, 150 kW at 5 °C glycol supply, 30% propylene glycol (the reactor asks about 100 kW while acid is dosed).
- **Materials:** packaged unit; buffer tank; glycol pumps.
- **Drive and power:** about 55 kW electrical.
- **Instruments and signals:** supply and return temperature, flow, condenser pressure, compressor oil pressure, phase balance.
- **Interlocks:** the chiller's own protections: a freeze thermostat that stops it and keeps the pump running, a low-flow inhibit, a condenser limit that unloads it at high head pressure, a minimum oil pressure of 12 psid and a phase unbalance trip at 30% ([Trane CVGF][trane]). The reactor's acid dosing needs glycol flow.
- **Failure modes:** low glycol flow; dirty condenser (high head pressure); refrigerant loss; compressor failure.
- **Maintenance:** condenser coils cleaned quarterly; glycol strength checked every six months; refrigerant leak check yearly.
- **Hazards:** refrigerant; rotating fans.

An air-cooled chiller is chosen over a cooling tower so the plant has no open warm water in which Legionella grows ([CDC][cdc-legionella]); see [Design decisions](#design-decisions).

#### HW-721 hot water generator and E-722 heat exchanger

- **Purpose:** supply 85 °C water to E-722, which heats the CIP solutions and the purified water loop's sanitisation water, and, through the tempering valve TV-723, a tempered circuit at 55 °C to the SLES and LABSA tank coils and the mixer's jacket (temperatures *estimate*). SLES paste is warmed with water at most 60 °C, never steam ([Texapon N 70 specification][texapon-spec]), so no coil or jacket sees the 85 °C water.
- **Capacity and rate:** 300 kW; E-722 is a gasketed plate heat exchanger that separates the hot water circuit from the CIP and sanitisation circuits.
- **Materials:** packaged hot water boiler; stainless steel plates with EPDM gaskets.
- **Drive and power:** gas fired, or electric where the site prefers (*estimate*); circulating pumps 3 kW.
- **Instruments and signals:** supply and return temperatures, flow, burner status, E-722 pressure drop and approach temperature, the tempered circuit's supply temperature TT-723 and its independent high temperature switch TSH-723.
- **Interlocks:** the boiler's own flame and over-temperature protection; TSH-723 closes the tempered circuit's supply at 60 °C, independently of TV-723's control; high temperature trip on each heated tank.
- **Failure modes:** burner failure; E-722 fouling (pressure drop and approach temperature rise); gasket leaks; TV-723 sticking, so the tempered water runs too hot or too cold.
- **Maintenance:** burner service yearly; E-722 inspected at least every six months ([Paul Mueller][phe-mueller]) and cleaned on its monitored condition ([Alfa Laval][phe-alfa]); TSH-723 proved yearly with the other safety functions.
- **Hazards:** hot water burns.

#### EL-731 electrical supply

- **Purpose:** distribute power to every machine and keep the controls alive through dips.
- **Capacity and rate:** 1,000 kVA transformer to 400 V; motor control centres MCC-1 (processing and utilities) and MCC-2 (packaging); a 10 kVA uninterruptible supply for the controllers and screens for 30 minutes.
- **Materials:** switchgear in steel enclosures.
- **Drive and power:** a connected load of about 600 kW, about 400 kW running.
- **Instruments and signals:** voltage, current and energy per MCC, earth fault, UPS state.
- **Interlocks:** after a dip or an outage every machine stays stopped until a person restarts it.
- **Failure modes:** voltage dips that trip drives (many drives trip at 90% voltage or less; most dips fall to 60 to 70% for under 20 to 30 cycles, [PG&E][pge-vfd]); breaker trips; UPS battery ageing.
- **Maintenance:** thermographic survey of switchboards yearly; UPS battery test every six months.
- **Hazards:** electric shock and arc flash; only authorised electricians work inside.

### Control system

The controls are simulated too; they are listed because they are machines the plant depends on, with their own failures.

| Tag | What it is | What it does |
| --- | --- | --- |
| PLC-801 | Process and line controllers | Run the equipment phases, interlocks and the line's drives |
| SIS-802 | Safety controller | Runs the safety functions independently of PLC-801: R-311 high-high temperature, every high-high level, emergency stops, guard doors and light curtains |
| SCADA-803 | Operator screens | The plant view: ISA-101 displays and ISA-18.2 alarms |
| BATCH-804 | Batch manager | [ISA-88][isa88] recipes, batch control and the electronic batch record |
| HIS-805 | Historian | Every reading with its time, for trends and reports |
| CMMS-806 | Maintenance system | Assets, work orders, counters, the maintenance plan and spare parts |

- **Failure modes:** controller power supply failure; network loss to a remote rack (the outputs go to their safe state); historian disk full; a screen frozen.
- **Maintenance:** controller batteries every three years; backups of every program weekly; a safety-function proof test yearly.
- **Hazards:** a change to a program or a limit changes what the plant does: changes are made by named people, approved and logged (see [People in the loop](#people-in-the-loop)).

## Failure modes and their limits

Each failure mode below is named with its ISO 14224 failure mode code, so the plant's failure records read like a real plant's. ISO 14224 is sold, not published; the codes come from a maintenance system that uses them ([Tetra Pak failure modes][tetra-modes]) and its mechanisms from the same source ([Tetra Pak mechanisms][tetra-mechanisms]): BRD breakdown, ELP external leak of process medium, ELU external leak of utility medium, INL internal leak, FTS fail to start, FTF fail to function on demand, STP fail to stop, FTC and FTO fail to close and open, VIB vibration, NOI noise, OHE overheating, PDE parameter deviation, AIR abnormal instrument reading, PLU plugged, SER minor in-service problem, LOO low output, HIO high output, ERO erratic output, UST spurious stop, DOP delayed operation, IHT insufficient heat transfer, NOO no output, STD structural deficiency. Each failure is also given its severity in ISO 14224's words: critical (the function stops at once), degraded (a function is compromised but not lost) or incipient (an imperfection that may grow into a degraded or critical failure) ([ISO 14224 seminar][iso14224-seminar]). The standard places equipment in a nine-level hierarchy (industry, business category, installation, plant, section, equipment unit, subunit, component, part) ([Reliamag][iso14224-hierarchy]), which the maintenance system follows: plant `dish-soap`, sections by area, equipment units by tag.

**How a failure grows in the simulation.** In a wear-driven failure a wear variable grows with run hours, cycles or throughput (faster when the machine runs hard or hot), a condition reading is computed from it with measurement noise, and the reading crosses first the warning and then the alarm limit before the machine fails. Other failures are sudden and are drawn at random at their own rate. Only a mode of a kind that wears, such as a bearing, a seal, a filter or a drifting instrument, trends its reading in the simulation, with the warning, alarm and trip given below. The levels of TK-111 to TK-114 and the temperature of R-311 run as process readings with a high and a high-high trip ([Safety functions and interlocks](#safety-functions-and-interlocks)), and the microbe limit is the batch test's ([Product specification](#product-specification)). Every other mode, the overfills, the overloads and the microbial growth in a holding tank among them, happens at random at the rate of its kind: its levels are shown on its sheet and are not trended.

**What the limits do.** A warning is a low-priority alarm and lights the machine's amber light. An alarm is a medium-priority alarm, lights red if the machine stops, and asks for action now. A trip stops the machine automatically, either through its own protection or through the safety controller, and needs a person to reset it.

### Pumps, agitators and motors

| Machine | Failure mode | Reading | Warning | Alarm | Trip or action | Source |
| --- | --- | --- | --- | --- | --- | --- |
| Centrifugal pumps P-113, P-114, P-131, P-206, P-501, P-502 | Bearing wear (VIB, degraded) | Bearing housing vibration, mm/s RMS | 5.1 (top of zone B) | 6.4 | 10.6, held 10 s | ISO 10816-7 category II, up to 200 kW, via [Europump][europump] |
| Lobe pumps P-101A to D, P-111, P-112, P-312, P-322, P-361 | Bearing and timing gear wear (VIB, degraded) | Bearing housing vibration, mm/s RMS | 4.5 (zone B/C boundary) | 5.6 (1.25 × B/C) | 8.9 (1.25 × C/D) | ISO 20816-3 group 2, flexible mounting, and its alarm and trip practice, via [Vibromera][vibromera]; the pumps are below the group's 15 kW floor, so it is a yardstick (*estimate*) |
| Agitators A-311, A-321 | Gearbox bearing and gear wear (VIB, degraded) | Gearbox vibration, mm/s RMS | 2.8 (B/C) | 3.5 | 5.6 | ISO 20816-3 group 2, rigid, via [Vibromera][vibromera] |
| Pumps and agitators above 5 kW | Bearing overheating (OHE, degraded) | Bearing temperature, °C | 90 | 100 | 110 | Inside TECO's alarm band of 90 to 110 °C and trip band of 95 to 120 °C for grease-lubricated bearings ([TECO][teco]) |
| All pumps | Mechanical seal leak (ELP, incipient then degraded) | Seal pot level on double seals; leak detector or round on single seals | Pot level up 10% of span in 24 h (*estimate*) | Pot high level, or a leak seen | Renew the seal | Seals take part in 60.4% of pump failures ([Reliamag][pump-mtbf]); API 682 aims at three years of uninterrupted service, and the 25,000-hour figure is being dropped from it ([TAMU tutorial][api682], [Reliamag][pump-mtbf]) |
| Centrifugal pumps | Cavitation (NOI, degraded) | NPSH margin ratio from suction pressure and vapour pressure | Below 1.2 | Below 1.1, or head down 3% | Stop and find the suction restriction | Minimum margin ratios of 1.1 to 1.2 for chemical service ([ANSI/HI 9.6.1][hi961]) |
| Lobe pumps | Worn lobes and clearances (LOO, degraded) | Flow at set speed and viscosity, against new | Down 5% | Down 10% | Overhaul | *Estimate* |
| All motors | Overload (OHE, degraded) | Motor current, % of full-load current | 105% for 60 s | 110% | Class 10 overload relay (trips in 4 to 10 s at 7.2 times its setting) | [Schneider TeSys][tesys]; warning and alarm *estimates* |
| A-321 during the SLES step | Gel stall (OHE) | Agitator current against its recipe profile | 15% above profile | 25% above profile | Stop SLES dosing until the current falls | *Estimate*; the gel range is from [Silverson][silverson-sles] |
| A-311, A-321 | Gear oil ageing (OHE, incipient) | Oil temperature, °C, and hours since the oil change | 85 °C | 95 °C | Change the oil | Mineral oil lasts 2 years or 10,000 hours at 80 °C, and each 10 K hotter roughly halves it ([Flender][flender]); temperatures *estimate* |
| HS-321 | Rotor and stator wear (LOO, degraded) | Time to reach the target viscosity, against new | 20% longer | 40% longer | Inspect and renew rotor and stator | *Estimate* |

### Tanks, vessels and dosing

| Machine | Failure mode | Reading | Warning | Alarm | Trip or action | Source |
| --- | --- | --- | --- | --- | --- | --- |
| Every tank | Overfill (process) | Level, % of span | High, 90% | High-high, 95%, from an independent switch | The safety controller closes the inlet and stops the pump | API 2350: the high-high level is the one alarm it requires, with an automatic overfill system at or above it, levels at least 75 mm apart, proof tested yearly ([PROCESS Worldwide][api2350]) |
| Every tank with a radar level | Level transmitter drift (AIR, incipient) | Radar level against the mass balance of what went in and out | 2% of span apart | 5% apart | Calibrate | *Estimate* |
| TK-111 SLES | Cold paste (PDE) | Product temperature | Below 25 °C | Below 20 °C | P-111 blocked below 20 °C | [Texapon N 70 specification][texapon-spec]: poor flow below 20 °C, none below 10 °C |
| TK-112 LABSA | Heating loss or overheating (PDE) | Product temperature | Below 30 or above 45 °C | Below 25 or above 50 °C | Heating valve closes above 50 °C | Storage at 30 to 40 °C ([LABSA data sheet][labsa]); limits *estimate* |
| TK-113 caustic | Heat tracing failure (FTF) | Product and line temperature, tracing current | Below 20 °C | Below 15 °C | P-113 blocked below 15 °C | A 51% solution starts to crystallise at 12.3 °C and a 52.6% one at about 22 °C ([Wikipedia][naoh-wiki]); limits *estimate* |
| R-311 | Jacket fouling (IHT, degraded) | Heat transfer coefficient UA from glycol flow and the four temperatures, against clean | 85% of clean | 75% of clean | Clean the jacket | *Estimate*; Alfa Laval cleans exchangers on monitored condition, not a fixed interval ([Alfa Laval][phe-alfa]) |
| R-311 | Temperature excursion while dosing acid (process) | TT-311A and TT-311B | 35 °C, acid slows | 38 °C, acid stops | 40 °C, the safety controller closes both acid valves | *Estimate* (see step 8 of [Process steps](#process-steps)); an independent trip catches a cooling loss the control did not stop ([HSE][hse-reaction]) |
| R-311 | Temperature sensor drift (AIR) | TT-311A against TT-311B | 1.0 °C apart | 2.0 °C apart | Calibrate both | *Estimate* |
| WD-301 | Coriolis meter zero drift (AIR, incipient) | Metered mass against the receiving vessel's load cells, per charge | 0.5% apart | 1.0% apart | Verify the meter, re-zero | *Estimate* |
| WD-301 and WT-321 | Load cell drift (AIR, incipient) | Check against a test weight or a metered water charge | Half the allowed error | The allowed error | Recalibrate | OIML R76 class III allowed errors of ±0.5e to ±1.5e at verification, twice that in service ([OIML R76-1][oiml-r76]) |
| WD-301 | Control valve stiction (ERO, incipient) | Dead band from the controller output and valve position | Above 1% | Above 2% | Overhaul the valve | ISA-75.25.01 dead band and the 0.2% step test ([AIChE, Beall][stiction]); limits *estimate* |
| WD-301 | Block valve passing (INL, degraded) | Meter counts flow with the route closed | Any flow over 2 kg per hour | Over 10 kg per hour | Lock out and repair the valve | *Estimate* |
| TK-361, TK-362 | Microbial growth in a tank left with a heel (PDE) | Microbe count of the batch at the tank's sample valve, CFU/g | 50, half the release limit | 100, the release limit | Quality holds the batch and rejects it over the limit, since a contaminated batch is not reworked; the tank is drained, cleaned in place and sampled clean before it takes another batch | The plant's release limit, the tighter of ISO 17516's two cosmetics limits ([summary][iso17516]); the warning *estimate* |

### Instruments and filters

| Machine | Failure mode | Reading | Warning | Alarm | Trip or action | Source |
| --- | --- | --- | --- | --- | --- | --- |
| AT-311, AT-324 pH probes | Electrode ageing (AIR, incipient) | Slope and offset at calibration | Slope below 92% or offset beyond ±20 mV | Slope below 85% or offset beyond ±30 mV | Replace the electrode | A new probe reads in the upper 90s; replace in the mid-to-low 80s or beyond ±30 mV ([Yokogawa][ph-yokogawa]) |
| AT-311, AT-324 | Reference junction fouling (AIR) | Reference impedance | Above 30 kΩ | Above 100 kΩ | Clean or replace | Clean under 10 to 15 kΩ, drifting at 30 to 35 kΩ, in error above 100 kΩ ([Yokogawa][ph-yokogawa]) |
| AT-323 viscometer | Drift against the lab (AIR) | Inline reading against the lab's Brookfield reading of the same sample | 5% apart | 10% apart | Recalibrate | *Estimate* |
| F-331 bag filter | Bag loading (PLU, incipient) | Differential pressure above clean, bar | 0.7 | 1.0 | Change the bag | Bags are spent at about 1 bar (15 psid, [Rosedale][rosedale]) and never above 25 psi ([Schroeder][schroeder]); a thick liquid raises the pressure drop by its viscosity ([Pall][pall]), so the clean value is taken at the start of each batch |
| F-331 | Bag burst (BRD, critical) | Differential pressure falls suddenly to near zero | | Fall of 0.3 bar in a minute | Stop P-322; quality holds the batch | *Estimate* |
| DA-341 | Vacuum pump wear (LOO, degraded) | Vacuum, bar gauge | Above -0.7 | Above -0.5 | Overhaul the pump | *Estimate* |

### Water treatment

| Machine | Failure mode | Reading | Warning | Alarm | Trip or action | Source |
| --- | --- | --- | --- | --- | --- | --- |
| F-201 | Bed plugging (PLU) | Differential pressure, bar | 1.0, backwash due | 1.2 after a backwash | Inspect the media | Backwash at 1.0 to 1.2 bar or every 24 h ([Chemical Engineering][mmf-backwash]) |
| SF-202 | Hardness breakthrough (PDE) | Outlet hardness, mg/L as CaCO3 | 1 | 2 | Regenerate early; check the brine | Regenerate at about 90% of rated capacity ([Solenis][softener]); limits *estimate* |
| RO-203 | Membrane fouling (LOO, degraded) | Normalised permeate flow, against the start-up value | Down 10% | Down 20% | Clean in place | Clean at a 10% fall; waiting for 30% makes cleaning very difficult ([Water Technology][ro-cleaning]) |
| RO-203 | Rising salt passage (PDE) | Permeate conductivity, against the start-up value | 1.5 times | 2 times, or above 20 µS/cm | Permeate to drain, clean or replace membranes | Salt passage up 5 to 10% is a cleaning trigger ([Water Technology][ro-cleaning]); limits *estimate* |
| UV-204 | Lamp ageing or sleeve fouling (LOO) | UV intensity, % of a new lamp | 80% | 70% | Water to drain; clean the sleeve or change the lamp | Alarm below 70% of a new lamp's output ([Wyckomar][uv-wyckomar]) |
| TK-205 loop | Biofilm (PDE) | Weekly microbe count, CFU/mL | 50 | 100 | Sanitise the loop; quality reviews batches made since the last good count | Action level 100 CFU/mL ([Lab Manager][usp-water]) |

### Packaging line

| Machine | Failure mode | Reading | Warning | Alarm | Trip or action | Source |
| --- | --- | --- | --- | --- | --- | --- |
| FL-403 | Nozzle valve seal wear (ERO, degraded) | Standard deviation of fill weight over the last 60 bottles, g | 2.0 | 3.0 | Change the nozzle seals | Normal 1.0 g (*estimate*); limits *estimate* |
| FL-403 | Nozzle drips (ELP, degraded) | Nozzle drip detection, drips per 1,000 fills on one head | 2 | 5 | Change that head's nozzle seals | *Estimate* |
| FL-403 | Nozzle clogging (PLU, degraded) | Fill time of each head against the median of the 24 heads | 10% longer | 20% longer | Clean the nozzle at the next stop | *Estimate* |
| FL-403 | Weigh cell drift (AIR) | Head weight against the checkweigher, per head | 1.0 g apart | 2.0 g apart | Calibrate the head | *Estimate* |
| CP-404 | Chuck insert wear (PDE, degraded) | Application torque, in·lb, mean of the last 60 caps | Below 12.5 or above 17.5 | Below 12 or above 18 | The capper stops after five low-torque bottles in a row from one head | Application torque 13 to 17 in·lb for a 28 mm cap on a plastic bottle ([eBottles][ebottles]); limits *estimate* |
| CP-404 | Removal torque out of range (PDE) | Quality's removal torque test, in·lb | | Below 6 after 24 h | Hold the line's output since the last good test | Removal torque is about half the application torque ([Enercon][enercon]); 6 to 8 in·lb after 24 h ([eBottles][ebottles]) |
| CP-404 | Cap chute jam (SER) | Cap-present sensor gaps | 3 in 10 minutes | 6 in 10 minutes | Minor stop | *Estimate* |
| LB-405 | Placement drift and misfeeds (ERO) | Placement error, mm; misfeeds per 1,000 | Beyond ±0.5 mm, or 2 per 1,000 | Beyond ±0.8 mm, or 3 per 1,000 or 3 in a row | Stop and clean the sensors | Placement within ±0.5 mm ([UNITEC-D labeller guide][unitec-label]); the rest *estimate* |
| CD-406 | Print missing or unreadable (NOO) | Vision code read rate | Below 99.5% | Below 99% | Stop; reprint check | *Estimate* |
| CD-406 | Core due (incipient) | Core hours | 13,000 | 14,000 | Service the core | Up to 14,000 hours core life, with an alert when due ([Videojet 1000 Line][videojet]) |
| CW-407 | Zero or span drift (AIR) | Test pack weight against its known weight | 0.3 g | 0.5 g | Recalibrate; hold output since the last good check | Test pack checks at each shift start and changeover ([Thermo Fisher][checkweigher]); limits *estimate* |
| CW-407 | Reject failure (FTF, critical) | Reject confirmation sensor | | One failed confirmation | Line stops | Fail-safe design (*estimate*) |
| VI-408 | False rejects (ERO) | Rejects later found good, % | 0.5% | 1% | Clean, check the lighting and reference | *Estimate* |
| CV-409 | Jam (SER) | Photoeye blocked | | Blocked over 3 s | Conveyor stops; minor stop | *Estimate* |
| CV-409 | Chain wear (STD, incipient) | Chain elongation, % | 2% | 3% | Replace the chain | *Estimate* |
| CE-410, CS-412 | Glue too cold (PDE) | Hot-melt temperature, °C | 10 °C below setpoint | 20 °C below setpoint | Stop; cases not glued go to reject | *Estimate* |
| PZ-413 | Vacuum loss (LOO, degraded) | Gripper vacuum, % of full vacuum, against a 30% target | Below 25% | Below 20% | Robot stops before lifting | 30% is common for cardboard boxes and the gripper reaches at most 60% ([OnRobot VGP30][vgp30]); limits *estimate* |
| SW-414 | Film breaks (SER) | Breaks per roll | 3 | 7 | Clean the pre-stretch rollers, check film and settings | 3 to 7 breaks a roll is typical on high-speed wrappers ([Lantech][lantech]) |

### Utilities

| Machine | Failure mode | Reading | Warning | Alarm | Trip or action | Source |
| --- | --- | --- | --- | --- | --- | --- |
| AC-701 | Overheating (OHE) | Discharge temperature, °C | 100 | 105 | 109, compressor shuts down | High-temperature switch at 109 °C ([Ingersoll Rand manual][ir-manual]); causes are ambient, ventilation, oil level, dirty coolers and overdue filters ([Atlas Copco][ac-overheat]); warning and alarm *estimate* |
| AD-702 | Wet air (PDE) | Pressure dew point, °C | Above +5 | Above +7 | Change to the standby dryer | ISO 8573-1 class 4 is +3 °C ([Atlas Copco][iso8573]); limits *estimate* |
| CH-711 | Low glycol flow (LOO) | Glycol flow, % of design | Below 70% | Below 50% | Chiller inhibited (non-latching) | Loss of flow is a non-latching inhibit on the reference chiller ([Trane CVGF][trane]); limits *estimate* |
| CH-711 | Freezing glycol (process) | Leaving glycol temperature, °C | 3 | 2 | Freeze thermostat stops the chiller, pump keeps running | [Trane CVGF][trane]; temperatures *estimate* |
| HW-721 | Tempered water too hot (process) | TT-723 tempered circuit supply temperature, °C | Above 57 | Above 58 | 60, TSH-723 closes the tempered supply | SLES paste is warmed with water at most 60 °C ([Texapon N 70 specification][texapon-spec]); setpoint 55 °C and limits *estimate* |
| E-722 | Fouling (IHT, degraded) | Pressure drop against clean; approach temperature against clean | 1.3 times, or 2 °C | 1.5 times, or 4 °C | Clean | Watch pressure drop, service at least every six months ([Paul Mueller][phe-mueller]); limits *estimate* |
| CIP-501 | Weak caustic (PDE) | Supply conductivity converted to concentration | 0.1% below setpoint | 0.2% below setpoint | Step fails and repeats | About 40 mS/cm for 1% caustic at 25 °C ([ABB][abb-cip]); limits *estimate* |
| CIP-501 | Return too cold (PDE) | Return temperature, °C | Below 70 | Below 65 | Step time restarts | *Estimate*, from the 70 to 85 °C caustic step ([Tractian CIP][tractian-cip]) |
| EL-731 | Voltage dip (process) | Supply voltage, % of nominal | Below 90% | Below 70% | Drives trip; everything stays stopped until restarted by a person | Many drives trip at 90%; most dips fall to 60 to 70% for under 20 to 30 cycles ([PG&E][pge-vfd]); the SEMI F47 ride-through is 50% for 200 ms, 70% for 0.5 s and 80% for 1 s ([PG&E bulletin][pge-sag]) |
| WW-601 | pH out of range (PDE) | Outlet pH | Below 6.5 or above 8.5 | Below 6 or above 9 | Discharge stops | pH 6 to 9 ([40 CFR 417.162][cfr417]) |

### Published failure rates

Few failure rates are published openly. Running motor-driven pumps fail to run about 3.5 times in a million hours in a nuclear plant survey that counts only complete failures ([INL][inl-pumps]); chemical plant pumps reach only 50 to 60% of refinery pump life, and ANSI process pumps average 2.5 years between failures, 4.5 at the best plants ([Reliamag][pump-mtbf]). Large motors failed 0.0714 times per unit-year in an IEEE survey ([Reliamag][motor-mtbf]). The simulation draws its sudden failures from these where they exist and from *estimates* elsewhere (screw compressors 50 to 150, positive displacement pumps 20 to 100 and agitator gearboxes 5 to 20 failures in a million hours).

## Planned maintenance

Planned maintenance comes due by run hours, cycles or the calendar, whichever is first, and raises a work order a set time ahead (a week for calendar tasks, 10% of the interval for hours and cycles, *estimate*). Condition-based tasks come due when a reading crosses its warning limit (see the tables above). Each task names who does it. The table holds every planned task in the machines' data sheets, so the simulation can raise each one; consumables such as label rolls, ink, film and caps are changed when the machine warns, not on a plan.

| Interval | Machine | Task | By | Source |
| --- | --- | --- | --- | --- |
| Before each use | U-101 hoses | Inspect | Operator | *Estimate* |
| Each delivery | TK-111 to TK-114 | Level against the delivery's mass | Automatic | *Estimate* |
| Each batch | WD-301 | Metered mass against the receiving vessel's load cells | Automatic | *Estimate* |
| Each batch | AT-323 | Compare with the lab's Brookfield reading | Quality | *Estimate* |
| Each shift | Packaging line | Clean guides, sensors and lenses; checkweigher reject test with a test pack, 20 passes | Operator | [Thermo Fisher][checkweigher] |
| Each shift | All pumps with seals | Seal and leak round | Operator | *Estimate* |
| Hourly and at each changeover | CP-404 | Torque audit of every head | Quality | *Estimate* |
| Daily | QC-371 | Check the balance | Quality | *Estimate* |
| Daily or at each product change | CW-407 | Calibration | Quality | [Thermo Fisher][checkweigher] |
| At each changeover | VI-408 | Check the reference images | Quality | *Estimate* |
| At each product changeover | F-331 | Change the bag | Operator | *Estimate* |
| At each ribbon change | PL-415 | Clean the printhead | Operator | *Estimate* |
| Every 24 h or at 1.0 to 1.2 bar | F-201 | Backwash (automatic) | Automatic | [Chemical Engineering][mmf-backwash] |
| Weekly | AT-311, AT-324 | Two-point pH calibration | Technician | *Estimate*; Yokogawa calibrates at most monthly in clean service ([Yokogawa][ph-yokogawa]) |
| Weekly | WW-601 pH probes | Two-point pH calibration | Technician | *Estimate* |
| Weekly | FL-403 | Check each head's weigh cell with test weights | Technician | *Estimate* |
| Weekly | U-115 | Check the scale with a test weight | Technician | *Estimate* |
| Weekly | SF-202 | Top up the salt | Operator | *Estimate* |
| Weekly | CD-406 | Clean the printhead | Operator | *Estimate* |
| Weekly | CE-410, PK-411, CS-412 | Clean the glue nozzles | Operator | *Estimate* |
| Weekly | SW-414 | Clean the pre-stretch rollers | Operator | *Estimate* |
| Weekly | TK-361, TK-362, TK-363 | Clean in place, unless a product change cleaned them that week | Operator | *Estimate* |
| Weekly | PLC-801, SIS-802 and the other controllers | Back up every program | Technician | *Estimate* |
| Weekly | TK-205 loop | Microbe samples at each point of use | Quality | [Lab Manager][usp-water] |
| Weekly | Eyewash and safety showers | Activate each | Operator | [ISEA][eyewash] |
| Every 40 h of running | LB-405 | Clean the adhesive roller | Operator | [UNITEC-D labeller guide][unitec-label] |
| Every 200 h | LB-405 | Clean the peel edge | Operator | [UNITEC-D labeller guide][unitec-label] |
| Every 500 h | LB-405 | Calibrate the sensors | Technician | [UNITEC-D labeller guide][unitec-label] |
| Every 500 h | CE-410, PK-411 | Change suction cups | Technician | *Estimate* |
| Monthly | UV-204 | Clean the quartz sleeve | Technician | [UNH][uv-guide] |
| Monthly | TK-205 loop | Hot-water sanitisation at 80 °C | Technician | *Estimate* |
| Monthly | All pumps and agitators above 5 kW | Vibration route | Technician | *Estimate* |
| Monthly | PZ-413 cell | Test the gate switch and light curtain | Technician | *Estimate* |
| Monthly | TK-112 | Change the breather's desiccant | Operator | *Estimate* |
| Monthly | TK-114 | Microbe count at the tank's sample point | Quality | *Estimate* |
| Monthly | TK-121 to TK-124 | Check the load cells with a test weight | Technician | *Estimate* |
| Monthly | WT-311, WT-321 | Check the load cells against a metered water charge | Technician | *Estimate* |
| Monthly | WD-301 | Meter verification by the meter's own check | Technician | [Emerson][micromotion-smv]; interval *estimate* |
| Monthly | CP-404 | Check the clutches | Technician | *Estimate* |
| Monthly | CV-409 | Check the chains for wear | Technician | *Estimate* |
| Monthly | CIP-501 | Calibrate the conductivity probes | Technician | *Estimate* |
| Monthly | WW-601 | Service the flotation skimmer | Technician | *Estimate* |
| Every 1,000 h | LB-405 | Full audit | Technician | [UNITEC-D labeller guide][unitec-label] |
| Every 1,000 h | PZ-413 | Change gripper cups | Technician | *Estimate* |
| Every 2,000 h or yearly | AC-701 | Coolant filter, separator, air filter; check the 109 °C switch | Technician | [Ingersoll Rand manual][ir-manual] |
| Every 2,000 h | FL-403 | Nozzle seals | Technician | *Estimate* |
| Every 2,000 h | U-115 | Diaphragm pump diaphragms | Technician | *Estimate* |
| Every 1.5 million cycles | CP-404 | Chuck inserts | Technician | *Estimate* |
| Quarterly | CH-711 | Clean condenser coils | Technician | *Estimate* |
| Every six months | E-722 | Inspect, clean on condition | Technician | [Paul Mueller][phe-mueller] |
| Every six months | U-101 | Coupling seals | Technician | *Estimate* |
| Every six months | TK-205 | Change the vent filter | Technician | *Estimate* |
| Every six months | F-331 | Renew the lid seal | Technician | *Estimate* |
| Every six months | AR-402 | Change the point-of-use filters, sooner on differential pressure | Technician | *Estimate* |
| Every six months | CH-711 | Check the glycol strength | Technician | *Estimate* |
| Every six months | EL-731 | Test the UPS battery | Technician | *Estimate* |
| Each autumn | TK-113 | Check the heat tracing and its current | Technician | *Estimate* |
| Every 8,000 h or two years | AC-701 | Coolant change | Technician | [Ingersoll Rand manual][ir-manual] |
| Every 8,000 h | DA-341 | Vacuum pump bearings and seal water | Technician | *Estimate* |
| Every 8,000 to 10,000 h or yearly | UV-204 | Lamp | Technician | [UNH][uv-guide], [Sanitron][uv-sanitron] |
| Every 10,000 h or two years | A-311, A-321 | Gear oil (mineral) | Technician | [Flender][flender] |
| Every 10,000 h | PZ-413 | Grease the robot's reducers | Technician | *Estimate* |
| About 11,000 h | Motors with 6314 bearings | Regrease, halved in hostile conditions | Technician | [EC&M][regrease] |
| Up to 14,000 h | CD-406 | Core service | Technician | [Videojet 1000 Line][videojet] |
| Every 16,000 h or four years | AC-701 | Motor bearings | Technician | [Ingersoll Rand manual][ir-manual] |
| Yearly | All instruments that judge product | Calibration with a certificate | Technician | *Estimate* |
| Yearly | All safety functions, TSH-723 among them | Proof test, and lockout procedures inspected | Technician and supervisor | [API 2350][api2350], OSHA 1910.147(c)(6) ([OSHA][osha-loto]) |
| Yearly | WD-301 valves | Stroke test and signature | Technician | [AIChE, Beall][stiction] |
| Yearly | U-101 hoses | Pressure test | Technician | *Estimate* |
| Yearly | TK-111, TK-112 | Pressure test the heating coils | Technician | *Estimate* |
| Yearly | F-201 | Top up the media | Technician | *Estimate* |
| Yearly | TK-121 to TK-124 pumps | Service | Technician | *Estimate* |
| Yearly | UN-401 drive chain, CV-409 gearmotors | Service | Technician | *Estimate* |
| Yearly | CE-410, PK-411, CS-412 | Clean the hot-melt tank | Technician | *Estimate* |
| Yearly | SW-414 | Turntable bearings | Technician | *Estimate* |
| Yearly | CH-711 | Refrigerant leak check | Technician | *Estimate* |
| Yearly | HW-721 | Burner service | Technician | *Estimate* |
| Yearly | EL-731 | Thermographic survey of the switchboards | Technician | *Estimate* |
| Every two years | U-101 hoses | Replace | Technician | *Estimate* |
| Every two years | Bulk, holding and process vessels | Internal inspection under a confined-space permit, with CIP-501's spray balls checked | Technician and supervisor | *Estimate* |
| Every three years | PLC-801, SIS-802 and the other controllers | Replace the batteries | Technician | *Estimate* |
| Three to five years | RO-203 | Membranes | Technician | *Estimate* |
| Five to seven years | SF-202 | Resin | Technician | *Estimate* |
| On condition | Seals, pump bearings, bags, TK-131's cartridge, pH electrodes, RO cleaning, E-722 cleaning, chains | When the reading crosses its warning limit | Technician | Tables above |

## Downtime by cause

The packaging line's OEE follows the usual definitions ([OEE.com][oee-calc]): availability is run time over planned production time, performance is ideal cycle time times total count over run time, and quality is good count over total count, counted in bottles, the unit the plant sells (decision 129). Only time with no intention to run (breaks, no orders) is left out of planned production time; planned stops such as cleaning and changeovers count as availability losses. Six big losses sort what remains ([OEE.com][oee-losses]). The 85% often called world class (90% availability, 95% performance, 99% quality) comes from discrete manufacturing; most plants are nearer 60% ([OEE.com][oee-world]).

Every minute a machine is not making good product is booked to one cause, so downtime by cause and by machine adds up to the time lost.

| Cause | When it applies | OEE loss | Who ends it |
| --- | --- | --- | --- |
| Planned maintenance | A planned work order with the machine locked out | Availability | Technician, then operator sign-off |
| Cleaning and changeover | CIP, a product or bottle size change | Availability (setup) | Operator, CIP skid |
| Calibration | An instrument that judges product is being calibrated or verified | Availability | Technician or quality |
| Breakdown | A failure stopped the machine and repair has started | Availability (equipment failure) | Technician |
| Waiting for a technician | A work order is raised but no technician has taken it | Availability (counted with the breakdown, shown apart) | Supervisor sets priority |
| Waiting for a spare part | The repair needs a part that is not in stock | Availability (counted with the breakdown, shown apart) | Stores, supplier |
| Minor stop | A stop under 5 minutes that an operator clears (jams, misfeeds) | Performance (idling and minor stops) | Operator |
| Waiting for an operator | A minor stop's time past its first 5 minutes, while nobody clears it | Availability (unplanned stop for lack of an operator) | Operator, supervisor |
| Safety stop | An emergency stop, an open guard or a stop that waits for its reset and restart | Availability (unplanned stop) | Operator after the reset |
| Trip on a process limit | A reading past its high-high limit tripped the machine, until it is back under its high level and the restart is approved and made | Availability (unplanned stop) | Supervisor approves, operator restarts |
| Reduced speed | Running below the ideal rate | Performance | Operator |
| Starved | The machine is ready but nothing reaches it from upstream | Not the machine's own loss; booked to the upstream cause | Whoever ends the upstream cause |
| Blocked | The machine is ready but cannot pass product on | Not the machine's own loss; booked to the downstream cause | Whoever ends the downstream cause |
| Quality hold | No released product to fill, or output held by quality | Availability | Quality |
| Rejects and rework | Bottles rejected at the checkweigher or vision, or start-up rejects | Quality | Operator, quality |

Packaging machines follow the PackML state model, in which a machine is held when its own trouble stops it and suspended when it is starved or blocked from outside ([OPC UA PackML][packml-states], [Beckhoff PackML][packml-beckhoff]), so each stop falls to its cause without anyone typing it. The PackML counters for processed and defective product and the first stop reason ([OPC 30050][packtags]) give the OEE.

## Maintenance signals, stack lights and alarms

### What every machine shows

Every machine carries:

- **A stack light** with green for running, amber for needs attention (a warning, a minor stop, or starved or blocked), red for stopped or faulted (a trip, an emergency stop, a breakdown) and blue for needs a person (waiting for a technician, a reset, a sign-off or a quality decision). These are the common colour codes, based on IEC 60073 ([Wikipedia, stack light][stack-light]); blue is IEC 60073's colour for a mandatory action. Only one colour is lit at a time, chosen in that order of precedence: red, blue, amber, green. [Design decisions](#design-decisions) 60 to 63 say how the simulated plant reads each colour from a machine's state.
- **Its counters**: run hours, cycles or throughput since the last service of each maintainable part, and the interval it is due at.
- **Its condition readings** with their warning and alarm limits, trend and the normal band.
- **Its state**: running, stopped, held or suspended for packaging machines, the ISA-88 state of a batch unit, or locked out.
- **Its work orders and its failure history**.

### Alarms

The plant's alarms follow ISA-18.2 (IEC 62682), read through its makers' and users' published summaries:

- **States**: normal; unacknowledged; acknowledged; returned to normal but unacknowledged; latched (unacknowledged and acknowledged); shelved; suppressed by design; out of service ([ICONICS][iconics-states]). An unacknowledged alarm sounds, shows its colour and symbol and blinks; once acknowledged it keeps its colour and symbol and stops blinking ([Siemens 2010][siemens-2010]). Shelved, suppressed and out-of-service alarms are still evaluated, just not shown ([OPC UA Part 9][opc-alarms]).
- **Shelving**: the operator may shelve an alarm only with a reason and for a set time, after which it returns by itself; the plant lists every shelved alarm. Shelving is required control system functionality in the 2016 edition ([exida][exida-shelving]), the reason entry gives traceability ([Siemens 2021][siemens-2021]), and a time limit is the engineering control that keeps shelving honest ([IChemE][icheme-alarms]).
- **Suppressed by design**: consequential alarms are suppressed by plant state, for example a pump's low flow after the pump has tripped, or by batch phase ([Siemens 2010][siemens-2010]).
- **Out of service**: only with a documented reason and an interim measure, and tested before it returns ([Siemens 2010][siemens-2010]).
- **Flood**: more than 10 alarms in 10 minutes for one operator; the flood ends when the rate falls below 5 in 10 minutes ([IChemE][icheme-alarms]). In a flood the alarm list sorts by priority and the plant view shows the first alarm of the flood.
- **Targets**, measured over at least 30 days: about 1 alarm per 10 minutes per operator (6 an hour, 150 a day) as acceptable, 2 per 10 minutes as the most that is manageable; under 1% of time in flood; no chattering alarms; fewer than 5 stale alarms (active over 24 hours) a day; priorities split about 80% low, 15% medium and 5% high ([Siemens 2010][siemens-2010], [Yokogawa][yokogawa-alarms]). The simulation reports these figures, so a plant design that floods its operator shows it.
- **Priorities on screen**: the plant uses four: critical, only for an emergency stop and a high-high trip, then high, medium and low, each with a shape and a number of its own beside its colour (decision 21 gives the marks). Shape, number and colour together mean colour is never the only cue, as ISA-101 asks ([ISA, high-performance HMI][isa-hphmi]); Ignition's high-performance symbols pair a shape with a number in the same way ([Ignition][ignition-hphmi]).
- **Changes**: every change to a limit, priority or suppression is made by a named person, approved, and logged with the old and new value ([Siemens 2021][siemens-2021]).

### Work orders

A work order is raised by an alarm, by a counter or date coming due, or by an operator's call. It moves through requested, assigned, on site, locked out, in repair, repaired, verified, signed off and closed: the technician verifies the repair with locks off, guards on and a test run, the operator signs it off, and the machine restarts only after a supervisor then approves it; and the work order records its failure mode, mechanism and cause in ISO 14224 terms, the parts used, the labour hours and who did each step and when. The technician's lockout follows OSHA 1910.147: prepare, shut down, isolate, apply each person's own lock, release stored energy, verify isolation; each lock is removed by the person who applied it; a group lockout has each person put their own lock on the group device ([OSHA][osha-loto]).

## Quality specification and checks

Quality decides what ships. Every batch is held in a holding tank until quality has released it, and the filler draws only from a released tank. The checks follow the structure of ISO 22716, the good manufacturing practice guideline for cosmetics (personnel, premises, equipment, raw materials, production, finished products, the laboratory, out-of-specification product, waste, deviations, complaints and recalls, change control, audit and documentation, [DIN table of contents][iso22716]); a detergent is not a cosmetic, so following it is the plant's own choice.

### Product specification

| Property | Limit | Method | Source |
| --- | --- | --- | --- |
| Appearance | Clear green uniform liquid, free of abrasives and solvents; no separation after 24 h at 4.5 ± 0.5 °C | Visual, cold test | [ARS 1465][ars1465] |
| pH, neat | 6.5 to 8.0 | pH meter at 20 °C | *Estimate*, inside the standard's range |
| pH of a 1% solution | 6.0 to 9.0 | ISO 10523 | [ARS 1465][ars1465] |
| Viscosity | 800 to 1,200 mPa·s at 20 °C | Brookfield RT, spindle 31, at 40 to 60% torque | Method and the 300 to 2,000 mPa·s range (500 to 1,500 preferred) from [P&G, US11884898][us11884898]; the narrower limit is the plant's (*estimate*) |
| Anionic active matter | 20.0 to 21.6% (target 20.8%) | ISO 2271 two-phase titration | Method from [ARS 1465][ars1465]; limit from the recipe (*estimate* ±0.8 points) |
| Insoluble matter | 0.50% at most | Filtration | [ARS 1465][ars1465] |
| Density | 1.030 to 1.040 g/mL at 20 °C | Density meter | *Estimate* |
| Sodium chloride | 1.10 to 1.40% (target 1.25%) | Chloride titration | *Estimate*; P&G's range is 0.05 to 2% ([US11884898][us11884898]) |
| Clear point | 5 °C at most | Cooling test | *Estimate* |
| Colour and odour | Match the retained standard, neat and at 60 °C | Panel | Odour test at 60 °C from [ARS 1465][ars1465] |
| Microbes | Total count under 100 CFU/g; *Pseudomonas aeruginosa* and *Burkholderia cepacia* complex absent in 1 g | Plate count, 48 h | No household detergent standard was found; the cosmetics standard ISO 17516 allows 1,000 CFU/g in general and 100 for products for small children ([summary][iso17516]), and the plant takes the tighter value |
| Preservative efficacy | ISO 11930 criteria A: bacteria down 3 log by day 7, yeast 1 log by day 7, mould no increase by day 14 | Challenge test of each new formula | [ISO 11930 criteria][iso11930] |

The laboratory reports each result to the places a person would write it: viscosity in whole mPa·s, pH and active matter to one decimal, salt to two, the colour panel's mean score to one decimal on its 0 to 10 scale, and the plate count in whole colonies, never below none. The reported figure is what is judged against the limit, the rounding method of ASTM E29 ([ASTM E29][astm-e29]).

The microbe result comes 48 hours after sampling, so a batch may be filled once its chemical results pass, but its pallets stay on quality hold until the microbe result is in (*estimate*, a common practice that saves holding-tank space). Bacteria have caused cleaning-product recalls: Fabuloso multi-purpose cleaner for *Pseudomonas* (about 4.9 million bottles, [CPSC][recall-fabuloso]), The Laundress detergents and household cleaners including dish soap for *Burkholderia cepacia* complex and others (about 8 million, [CPSC][recall-laundress]), Dr. Brown's bottle and dish soap ([CPSC][recall-drbrowns]) and Woolite Delicates for *Pseudomonas* ([CPSC][recall-woolite]). Source water, dead legs, product left in idle equipment and cold demineralised water tanks are the usual routes in ([PCI Magazine][hygiene]), which is why the purified water loop circulates hot and is sanitised monthly.

### Fill quantity

The bottle is sold as 500 mL with the ℮ mark, which needs the average-quantity rules of Directive 76/211/EEC ([UK legislation copy][eec76-211]):

- **Tolerable negative error (TNE):** 3% from 300 to 500 mL, so 15 mL, or 15.5 g at 1.035 g/mL.
- **T1** (nominal less one TNE) 485 mL = 502.0 g; **T2** (less two TNE) 470 mL = 486.4 g.
- **The three packers' rules:** the average is not below the nominal 517.5 g; no more than 2.5% of bottles fall below T1; none falls below T2 ([GOV.UK][packers-rules]). In the US the maximum allowable variation for 500 mL is 14.7 mL ([NIST Handbook 133][hb133]).
- **Target:** 520.0 g, 2.5 g over the nominal, which is 2.5 standard deviations of the filler's 1.0 g spread. The checkweigher rejects every bottle under T1, so no bottle below T1 ships.
- **℮ mark** at least 3 mm high, and the quantity figures at least 4 mm high for 200 to 1,000 mL ([Directive 76/211/EEC][eec76-211-eurlex]).

### Fill weight control chart

The checkweigher feeds an X̄-R chart, one subgroup of five consecutive bottles every five minutes, with the centre line x̿ and limits x̿ ± A2·R̄ (A2 = 0.577 for five) and an R chart from 0 to D4·R̄ (D4 = 2.115) ([NIST/SEMATECH][nist-xbar]). The limits come from 25 subgroups at the start of each run and are not recalculated while the run lasts. The chart applies the Western Electric rules ([NIST/SEMATECH][nist-rules]):

1. One point beyond 3σ.
2. Two of three in a row beyond 2σ on the same side.
3. Four of five in a row beyond 1σ on the same side.
4. Eight in a row on one side of the centre line.

and one Nelson rule for drift, six points in a row rising or falling ([SAS, Nelson tests][nelson]). With the 3σ rule alone a false alarm comes about every 371 points, and with all four Western Electric rules about every 92 ([NIST/SEMATECH][nist-rules]), so at one point every five minutes the operator can expect a false signal about once a shift: the alarm says which rule broke and asks for a look, not a stop. Rule 1 below the centre line, or a running average under 517.5 g, raises a quality hold on the bottles since the last good subgroup. A range out of limits points at one head, and the per-head weights on the filler say which.

### Other line checks

| Check | When | By | Limit or source |
| --- | --- | --- | --- |
| First-off check: weight, cap, label, code | Each start and changeover | Operator, quality signs | All pass before the line runs on |
| Cap application torque | Hourly per head and at each changeover | Quality | 13 to 17 in·lb for a 28 mm cap ([eBottles][ebottles]) |
| Cap removal torque | Daily, 24 h after capping | Quality | At least 6 in·lb ([eBottles][ebottles]); removal is about half of application ([Enercon][enercon]) |
| Label and code | Each changeover and hourly; vision checks every bottle | Operator | Right label roll for the product, code readable |
| Checkweigher test pack | Each shift start and changeover, 20 passes | Operator | Rejected every time ([Thermo Fisher][checkweigher]) |
| Mock recall | Twice a year | Quality and supervisor | Trace a raw material lot to its pallets and back within 4 hours (*estimate*) |

### Raw material and water checks

Each delivery is quarantined until quality has checked it against its certificate of analysis and tested identity (appearance, active, pH or density, *estimate*). Only a released delivery can be unloaded (see [U-101](#u-101-tanker-unloading-station)). Purified water is tested continuously for conductivity at the RO and weekly for microbes at every point of use, with an action level of 100 CFU/mL ([Lab Manager][usp-water]).

### Labelling

The label follows EU Regulation 648/2004: surfactants and other listed ingredients above 0.2% in the bands under 5%, 5 to 15%, 15 to 30% and 30% or more; preservatives at any amount; fragrance allergens above 0.01%; a website with the full ingredient list; and the maker's name, address and telephone ([EUR-Lex][reg648]). For this recipe the label reads "15 to 30% anionic surfactants, under 5% amphoteric surfactants, perfume, preservative" with the preservative named. Regulation (EU) 2026/405 replaces it from 23 September 2029, allows part of the label to be digital, and requires a batch number or other element that makes the product traceable ([EUR-Lex][reg2026]). The plant's labels already meet both.

### Lot and date codes and genealogy

- **Batch number:** B-YYWW-NN, the year, the week and the batch of that week: B-2412-04 is the fourth batch of week 12 of 2024.
- **Bottle code:** the batch number, the line, the best-before date and the minute of filling, printed by CD-406 and read by VI-408.
- **Case and pallet:** each case carries the batch and the case count; each pallet carries a label with a serial shipping container code, its product, quantity and batch numbers.
- **Genealogy:** every raw material delivery has a lot; bulk tanks hold several lots at once, so the genealogy keeps each tank's lots by the time they went in and out (first in, first out); each batch records the tanks and lots it drew, its rework, its holding tank and its bottles, cases and pallets. A recall query goes either way, from a raw material lot to every pallet or from a bottle to every raw material lot.
- **Retained samples:** two bottles of every batch are kept for the shelf life plus one year (*estimate*), counted in the [mass balance](#out-of-the-batch).

## Safety

The plant's hazards and the ways it keeps people safe are below. In the simulation every safety function acts as described, and every bypass, permit and lock is a recorded action by a named person.

### Chemical hazards and protective equipment

| Material | Hazards (GHS) | Protective equipment | Source |
| --- | --- | --- | --- |
| Sodium hydroxide 50% | H290, H314 severe skin burns and eye damage, H318; Danger | Nitrile gloves 0.11 mm (480 minutes' breakthrough), goggles, face shield when coupling | [SDS][sds-naoh] |
| LABSA | H290, H302, H314; Danger; reacts violently with caustic | Rubber or PVC gloves, apron, face shield | [SDS][sds-labsa] |
| SLES 70% | H315, H318, H412; Danger | Chemical goggles, gloves | [SDS][sds-sles] |
| Citric acid | H319 eye irritation; Warning | Safety glasses with side shields | [SDS][sds-citric] |
| Sodium chloride | Not hazardous | None beyond the area's | [SDS][sds-nacl] |
| Preservative (MIT and BIT blend) | H318, H317 skin sensitisation, H412; the concentrates are toxic if inhaled; Danger | Gloves, goggles; closed transfer | [SDS][sds-preservative] |
| Fragrance oil | H227 combustible (flash point 74 °C), H304, H315, H319, H317; Danger | Gloves, goggles; bonding and earthing | [SDS][sds-fragrance] |

Eyewash and safety showers stand within 10 seconds' walk of every place caustic, LABSA or SLES is handled, give 15 minutes of tepid water at 16 to 38 °C, and are run weekly and inspected yearly ([ISEA][eyewash]).

### Safety functions and interlocks

The safety controller SIS-802 is separate from the process controller PLC-801 and acts on its own sensors, and after a trip the plant stays safe until a person resets it; bypass switches are protected by key or password, every bypass is shown on screen, and the operator is warned while one is active (IEC 61511-1:2003, clauses 11.2.4, 11.2.7, 11.7.1.3, 11.7.1.4 and 11.8.3, [Indian standard copy][iec61511]).

| Function | Sensor | Action | Reset |
| --- | --- | --- | --- |
| R-311 high-high temperature | TT-311B, independent of the control sensor | Both acid block valves close and P-112 stops | Supervisor-approved restart once below 35 °C |
| High-high level on every tank | Independent level switch, at least 75 mm above the high alarm | The inlet valve closes and the feeding pump stops | Operator, after the level falls; proof tested yearly ([API 2350][api2350]) |
| Emergency stop | Mushroom buttons on every machine and along the line | Stop category 0 or 1 for the zone | Releasing the button never restarts; the operator resets, then starts as a separate action ([Directive 2006/42/EC][mach-directive]) |
| Guard doors | Coded interlock switches | The machine stops (category 1) and cannot start while open | Operator reset after closing, then a separate start |
| PZ-413 cell | Light curtain and gate switch | The robot stops before anyone reaches it | Reset from outside the cell |
| LABSA and caustic never meet | Separate couplings, lines and bund drains | Physical separation | Not resettable |
| Caustic and acid unloading | Coupling switch and selected tank | The transfer starts only when they match | Automatic |
| CIP to a vessel | Vessel's manway switch and lockout | No chemical flows to a vessel that is open or locked out | Automatic |
| Power return | Supply monitor | Every machine stays stopped until a person restarts it | Operator |

Stop categories follow IEC 60204-1: category 0 cuts power at once, category 1 brakes to a stop and then cuts power, category 2 stops and keeps power on ([Lenze][stop-cats]). Interlock switches are coded so they are hard to defeat, as ISO 14119 asks of a machine designer ([Machinebuilding.net][iso14119]). The runaway protection for R-311 follows the HSE's order: control of dosing by temperature first, then an independent trip, with emergency cooling from the glycol ([HSE][hse-reaction]).

### Lockout and tagout

Lockout follows OSHA 29 CFR 1910.147 in its order: prepare, shut down, isolate, apply each person's own lock, release stored energy, verify the isolation ([OSHA][osha-loto]). In the simulation:

- each machine lists its energy sources (electric, pneumatic, hydraulic, stored pressure, gravity, heat and chemical) and its isolation points;
- a work order cannot move to repair until every isolation point carries the technician's lock and zero energy is verified;
- a machine cannot start while any lock is on it, whoever asks;
- each lock is removed only by the person who applied it; removing an absent person's lock follows the standard's documented procedure, approved by the supervisor;
- a group lockout puts every person's lock on the group device;
- lockout procedures are inspected yearly.

### Permits

- **Confined space entry** (every tank, R-311, M-321 and the pits): a permit issued by the supervisor as entry supervisor; the atmosphere tested in order, oxygen first, then combustible gases, then toxic gases; entry only with oxygen between 19.5 and 23.5% and combustibles under 10% of the lower flammable limit; an attendant outside who calls rescue; the permit lasts no longer than the job ([OSHA 1910.146][osha-confined]).
- **Hot work** (welding, grinding, cutting): combustibles moved 35 ft (10.7 m) away, a fire watch during the work and for 60 minutes after it; OSHA asks at least 30 minutes ([OSHA 1910.252][osha-hotwork]) and NFPA 51B's sample permit one hour ([BPA, NFPA 51B permit][nfpa51b]), and the plant takes the longer.
- **Interlock bypass:** a time-limited permit with a reason, asked by an operator or technician and approved by the supervisor; it ends on its own (see [People in the loop](#people-in-the-loop)).

### Containment and spills

- Every bulk tank stands in a bund holding 110% of the largest tank in it, or 25% of all the tanks in it if that is more ([HSE][hse-bunds], [GOV.UK][gov-oil]); LABSA and caustic stand in separate bunds.
- Bund and tank farm drains are closed by a valve that is opened only after the water in the bund has been checked.
- Spill kits for acids and alkalis sit beside each tank farm and the unloading bay. A spill is a recorded event that sends the nearest operator, stops the transfer, raises an alarm and, when it is in a drain, holds the wastewater discharge.

### Other hazards

- **Slips:** surfactant spills are very slippery; spills are cleaned at once and the floors drain to the wastewater plant.
- **Noise:** the compressor room and the packaging line; hearing protection in marked areas.
- **Manual handling:** drums and IBCs moved by forklift and drum handler only.
- **Hot surfaces:** hot water, heat exchangers and compressor.
- **Electrical:** only authorised electricians work inside switchboards, under lockout.

## People in the loop

Every action a person takes is recorded with who did it and when, in simulated time, and every role sees and does only its own part (least privilege, control AC-6 of [NIST SP 800-53][nist-800-53], which SP 800-82 carries into control systems through role-based access, [NIST SP 800-82][nist-800-82]). The roles follow the split real plants use: the people who run the process, the people who repair the machines, the people who judge the product, the person who oversees the shift, and the person who manages accounts. Lockout follows [OSHA 29 CFR 1910.147][osha-loto]: only an authorized employee applies a lock, each person applies and removes their own, and an affected employee (the operator) is told but never applies or removes one.

| Role | Sees | Does | Never does |
| --- | --- | --- | --- |
| Operator | The plant overview, the machines of their area with their stack lights and readings, the alarms, the batch in progress and its phase, the work orders on their machines and their status, the shift log | Starts and stops machines (only when nothing is locked out and every permissive holds); resets an emergency stop or a guard door once the cause is cleared, then starts again as a separate action; acknowledges alarms; shelves an alarm with a reason and a time limit (at most to the end of the shift); holds a batch; calls maintenance, which raises a work order; signs off a repaired machine once its test run shows it runs as it should; restarts a machine once the supervisor has approved its restart | Applies or removes a lock, repairs, releases or rejects a batch, bypasses an interlock, changes a limit or a recipe |
| Maintenance technician | Condition readings and their trends, run-hour and cycle counters, work orders, lockout points and energy sources of each machine, spare parts stock, the failure history of each machine | Takes a work order; applies their own lock to every energy source and verifies zero energy; records the failure mode, mechanism and cause (ISO 14224 codes); takes a spare part from stock; repairs; removes their own lock; checks guards are on; runs the test run and verifies the repair | Starts production, acknowledges or shelves process alarms, releases a batch, removes another person's lock, approves a bypass |
| Quality | Batch records, samples and lab results, the specification, the fill weight control chart, the lot genealogy from raw material lot to bottle | Takes samples; enters results; holds, releases, reworks or rejects a batch; holds the line's output when the fill weight chart breaks a rule; releases raw material deliveries after their checks | Operates machines, applies locks, approves a bypass, changes the specification alone |
| Supervisor | Everything above, read only: the overview, output against plan, OEE, downtime by cause and machine, open alarms and work orders, holds, spare parts, energy and water | Approves a machine's restart once the technician has verified its repair and the operator has signed it off; approves an interlock bypass under a time-limited permit with a reason; issues confined-space and hot-work permits as the entry supervisor; sets work order priority; approves the removal of an absent person's lock under the documented procedure; keeps the shift log and leads the handover | Releases a batch (quality's own decision), repairs, operates machines |
| Administrator | People, their roles and the plant's configuration versions, and the audit log | Adds and removes people and roles; loads a new configuration version once a supervisor has approved it | Any process, maintenance or quality action |

Two decisions always take more than one person: an interlock bypass (the operator or technician asks, the supervisor approves, and it expires on its own), and a return to service (the technician verifies the repair with locks off, guards on and a test run, the operator signs it off, the supervisor approves the restart, and the operator restarts). A batch is never released by the person who made it. IEC 61511 asks that bypasses be protected by key or password and shown on screen, but sets no two-person rule ([IEC 61511-1][iec61511]); a second person's approval is the plant's own choice, the dual authorisation of NIST SP 800-53 AC-3(2) ([NIST SP 800-53][nist-800-53]). That control warns against holding up an immediate safety response, so nothing that stops or trips the plant ever waits for approval: anyone may press an emergency stop, and only restarting needs the steps above.

An operator works in one area at a time (processing or packaging), and a person may hold more than one role only where the duties do not conflict: no one both makes and releases a batch, or both asks for and approves a bypass (separation of duties, AC-5 of [NIST SP 800-53][nist-800-53]). Accounts are personal; there is no shared login.

### Shift handover

At each shift change the outgoing and incoming supervisors meet face to face and go through the shift log together, both spoken and written ([HSE, shift handover][hse-handover]). The log lists what the CCPS asks a handover to cover: the state of the process, upsets, equipment out for maintenance, anything bypassed or off-line, contractor work and permits ([CCPS Process Safety Beacon][ccps-handover]). In the simulation the log is filled from the record: open locks, bypasses, permits, holds, shelved alarms, open work orders and the shift's output and losses. The incoming supervisor accepts it, which is a recorded action, before taking charge. As built, the overview's Handover card lists what is left open (locks, bypasses, holds, permits, pressed emergency stops and spills) above the latest of the log, and the open alarms, work orders and output are the cards beside it. The supervisor hands the shift over from that card: the handover, with the output against plan, the OEE, the open work orders and alarms, each thing left open and the supervisor's note, goes into the shift log, and the card says when and by whom (decision 125). The incoming supervisor's acceptance is not an action yet (decision 114).

## What a plant owner would otherwise miss

Each item below is easy to overlook when planning a plant from its main machines, and each says how this build covers it.

| # | Aspect | Why it matters | How this build covers it |
| --- | --- | --- | --- |
| 1 | Checking a delivery before it goes into a tank | A tanker of the wrong material, or a good material into the wrong tank, spoils a whole tank or, with acid into caustic, boils violently | Quality samples each tanker and checks it against its certificate of analysis before unloading; the unloading station has a dedicated coupling per material and the transfer starts only when the selected tank matches the delivery's material and quality has released it |
| 2 | Caustic soda freezing | 50% sodium hydroxide starts to crystallise at about 12 °C, and a slightly stronger delivery at about 22 °C, blocking lines and pumps ([Wikipedia][naoh-wiki]) | TK-113 and its lines are heat traced, with a low temperature warning and alarm |
| 3 | The gel phase of the main surfactant | Diluting 70% sodium laureth sulfate paste passes through a very thick gel range, which stalls agitators and traps air | The recipe adds the paste to water under agitation, never water to paste, and the mixer's motor current is watched during that phase |
| 4 | The heat of neutralisation | Sulfonic acid and caustic soda give off heat; dosed too fast or with the cooling lost, the premix overheats and can end off specification | Acid dosing is slowed by the reactor's temperature and stopped at high temperature; if the cooling fails and that control does not stop the acid, the safety controller trips it at high-high temperature |
| 5 | Bacteria in the product | Cleaning products, dish soap among them, have been recalled for bacteria such as *Pseudomonas* and *Burkholderia* ([CPSC, The Laundress][recall-laundress]) | Purified water is filtered, treated by reverse osmosis and UV and kept circulating; each batch is tested for microbes before it ships; the preservative's efficacy is tested |
| 6 | Air in the product | Foam and air make light fills, short weights and bottles that look underfilled | A deaerator before the holding tanks, and the filler fills from the bottom |
| 7 | Short weight | Selling by volume is regulated: the average must reach the nominal and few bottles may fall below the tolerable negative error ([GOV.UK][packers-rules]) | The checkweigher weighs every bottle, rejects short ones and feeds a control chart with run rules that quality acts on |
| 8 | Finding every bottle of a bad batch | A recall needs every bottle of a batch and every batch of a raw material lot | Every bottle carries a lot and date code; the genealogy links bottle, case, pallet, batch and raw material lots; a mock recall is part of the quality checks |
| 9 | Wrong label on good product | Two products on one line can swap labels, which is a recall | The labeller checks the label roll's barcode at each changeover and the vision system reads every label |
| 10 | Changeover and cleaning | Colour and fragrance carry over from one product to the next | Clean-in-place between products by a changeover table (light to dark, unfragranced to fragranced) with rinse conductivity as the check |
| 11 | Rework | Off-specification product must go somewhere traceable | A rework tank, a limit on how much rework a batch may take, and rework recorded in the genealogy |
| 12 | Retained samples | Complaints months later need the original product | A retained sample of every batch is kept and logged |
| 13 | Calibration | A drifting scale, pH probe or checkweigher makes bad product look good | Calibration due dates and reference checks on every instrument that judges product, and calibration as its own downtime cause |
| 14 | Spare parts and their lead times | A repair that waits days for a part stops the line | A spare parts store with stock, reorder points and lead times; waiting for a part is its own downtime cause |
| 15 | Technician availability | One technician per shift cannot be in two places | Work orders queue for the technicians on shift; waiting for a technician is its own downtime cause |
| 16 | Compressed air touching the product | The air rinser blows air into open bottles | Dried compressed air with coalescing filters, and activated carbon at the air rinser to reach ISO 8573-1 oil class 1 ([Atlas Copco][iso8573]) |
| 17 | Static and flammable fragrance | Some fragrance oils are flammable liquids | The fragrance day tank is bonded and grounded, kept in a small bunded area and dosed in a closed line |
| 18 | Spills and drains | A burst hose of caustic or acid reaches the drains | Every bulk tank stands in a bund of at least 110% of the largest tank in it ([HSE][hse-bunds]), drains from tank farms are closed by a valve, and spill kits and a spill response sit beside the tanks |
| 19 | Confined spaces | Tanks and the mixer are entered for inspection and repair | Entry only under a permit with an atmosphere test, an attendant and a rescue plan |
| 20 | Hot work | Welding and grinding near fragrance or packaging is a fire risk | A hot-work permit with a fire watch for 60 minutes after the work ([BPA, NFPA 51B permit][nfpa51b]) |
| 21 | Power dips and restarts | A short power dip trips drives and contactors; an automatic restart surprises people | Power dips are simulated; after one, machines stay stopped until a person restarts them, and the control system rides through on a UPS |
| 22 | Alarm floods | A trip upstream raises dozens of alarms at once, hiding the one that matters | Flood detection, suppression of consequential alarms by plant state, and alarm priorities kept to a sound mix (see [Alarms](#alarms)) |
| 23 | Shift handover | Locks, bypasses and holds forgotten at a handover cause accidents | A shift log with the open locks, bypasses, holds, alarms and work orders that the incoming supervisor accepts (see [Shift handover](#shift-handover)) |
| 24 | Who may do what | Shared logins and broad rights let anyone release a batch or bypass a trip | Personal accounts, least privilege by role and an audit log of every action |
| 25 | Wastewater | Surfactant rinse water is high in chemical oxygen demand and can foam in sewers | Rinse water goes to a pretreatment plant (equalisation and pH correction) with its own readings and limits, such as pH 6 to 9 ([40 CFR 417.162][cfr417]) |
| 26 | Energy and water per tonne | Running costs and environmental reporting | Each station meters its energy and water; the overview shows them per tonne made |
| 27 | Pallet stability and pallet labels | A badly wrapped pallet falls over in a truck; an unlabelled pallet cannot be traced | The stretch wrapper's film force is watched and each pallet gets a scannable label with its contents and lots |
| 28 | Packaging that varies | A new bottle or cap supplier changes how caps seat and how bottles run | Incoming packaging checks, and cap torque checked by quality every hour |
| 29 | Safety showers and eyewash | Caustic and acid splashes need water within seconds | Showers and eyewash stations within 10 seconds of every place caustic, acid or sulfonic acid is handled, tested weekly |
| 30 | Shelf life | A product that separates or thins in a warm warehouse comes back | Stability samples of new formulas stored warm and cold and checked on a schedule |

## How the plant reads on screen

The plant view is drawn in the project's own look: the precision workspace's pale grey canvas, graphite text, thin grey lines and one blue for selection, with amber and red kept for trouble. ISA-101 and the high-performance HMI practice behind it ask for grey screens at rest, bright colour only for abnormal states, alarms coded by shape, colour and text together so colour is never the only cue, analog bars that show the normal range and how close a value is to its limits, and displays in levels from the whole area (Level 1, not used for control) through a unit and a machine down to diagnostics ([ISA][isa-hphmi], [ISA, Level 1 displays][isa-level1]).

### What real plant tools do

Before designing the view, these real tools' public documentation was read. Nothing is bought: the plant view is the project's own web app, and the prices are given only so a reader can compare.

| Tool | What it shows that the plant view takes | Licence and list price |
| --- | --- | --- |
| Ignition Perspective (Inductive Automation) | Grey screens with red, yellow and orange kept for problems; an alarm indicator beside the equipment, a red rectangle marked 1 for critical and a yellow triangle marked 2 for high; each state also in words ([Ignition][ignition-hphmi]); an analog indicator with desired, alarm and interlock bands ([Ignition][ignition-mai]); an alarm table that asks for a duration to shelve ([Ignition][ignition-alarms]) | Commercial: platform $1,200, Perspective module $11,225 ([Inductive Automation][ignition-price]) |
| AVEVA InTouch with its Situational Awareness Library | Alarms coded by colour, shape and text, with a border that blinks until acknowledged; severity as a shape and a number beside the symbol ([AVEVA][aveva-datasheet]) | Commercial: $1,850 to $20,600 ([AVEVA][aveva-price]) |
| Siemens WinCC Unified | A plant hierarchy overview where an object shows an alarm icon only while it has an active alarm, and an alarm view that follows the selected object ([Siemens][wincc-overview]); Performance Insight's OEE, MTBF, MTTR and a state chart per machine ([Siemens][siemens-pi]) | Commercial, price not published |
| MaintainX | Work orders as a list with details beside it, statuses Open, In Progress, On Hold, Completed, Canceled ([MaintainX][maintainx-wo]); condition rules on meters ("3 of the last 5 readings") that raise a request or a work order ([MaintainX][maintainx-cbm]); a lockout procedure template with each step signed ([MaintainX][maintainx-loto]) | Commercial: free tier, then $20 to $75 per user a month ([MaintainX][maintainx-price]) |
| Fiix | Work orders by priority, a calendar of each technician's workload, triggers by date, meter or sensor ([Fiix][fiix-wo]) | Commercial: free tier, then $45 or $75 per user a month ([Fiix][fiix-price]) |
| Atlas CMMS | An asset tree, preventive work by calendar, event or meter, low-stock alerts ([Atlas CMMS][atlas-cmms]) | Open source, AGPLv3 ([GitHub][atlas-gh]); hosted plans from $10 per user a month |
| FUXA | A web-based SCADA editor with SVG widgets | Open source, MIT ([GitHub][fuxa]) |
| Rapid SCADA | SCADA server and web views | Open source, Apache 2.0 ([GitHub][rapidscada]) |
| Vorne XL | A line scoreboard of OEE, target and actual count, a timeline of running, down and changeover, and top losses ([Vorne][vorne]) | Commercial: $4,490 to $4,990 one-time |
| Evocon | A factory timeline and live view, shift view, and states such as slow speed, breakdown and changeover ([Evocon][evocon]) | Commercial: $219 to $379 per machine a month ([Evocon][evocon-price]) |

### Four options

A preview showed the same moment of a simulated shift four ways: the capper stopped on low cap torque, a filler nozzle dripping, and a batch on quality hold for low viscosity while the next batch is being thickened.

| Option | First question it answers | Gives up |
| --- | --- | --- |
| A. Process flow: the whole plant as one grey drawing from tanks to pallets, a strip of output and OEE on top, and a faceplate for the selected machine with its stack light, readings against their limits, trend, counters and the actions the signed-in role may take | Where is the plant, and where is it in trouble? | Dense on a small screen; work orders and history are one click away |
| B. Alarms and work orders: a plant tree, the alarm list with its ISA-18.2 states and a guided response for each alarm, and work orders on a board from request to approved restart | What needs me now, and who is fixing what? | No picture of the plant; a newcomer cannot see how the machines connect |
| C. Line timeline and OEE: every machine's state as a band across the shift, OEE and output against plan, downtime by cause and the shift log | How is the shift going, and where did the time go? | Looks backwards; acting on a live problem takes a second screen |
| D. Batch journey: each batch's recipe phases, lab results and release, and its mass from raw material lots to bottles | Where is each batch, is it good, and what went into it? | The packaging line's machines and their failures are hard to see |

### The chosen layout

Option A was chosen when the preview was reviewed, with the others inside it:

- **Level 1** is A's flow, grey at rest, with C's output and OEE strip under it. The plant places each machine and line on the drawing, and the definition check refuses a drawing that leaves out a machine or a station, or names one the plant does not have, so the drawing cannot disagree with the simulation (decision 59). What each symbol shows is read from the running simulation.
- **Level 2** is a unit: the mixer and its phases, the water train, the packaging line.
- **Level 3** is a machine's faceplate: its stack light, readings with their limits, trend, counters and the actions the signed-in role may take.
- **Level 4** is diagnostics: failure modes, wear, calibration and the work order history.
- **B is a drawer** on every level: the alarms with their states, shelving with a reason and a time limit, the flood count, each guided step naming whose it is, and the work order board.
- **C and D are tabs** beside the flow: the timeline for the supervisor and the batches for quality, each opening on the role it serves.
- **Every view** carries a line saying in words what is happening and one button for the signed-in role's next step, so the next step is never in doubt.
- **Narrow windows:** in a window 900 px wide or less the panels go under the drawing, and a drawing narrower than 760 px scrolls sideways (decision 70). The first design folded the packaging line under the process below about 1,100 px; the drawing as built has the packaging line under the process at every width.

A was chosen because it explains itself to a newcomer and a video viewer at once; it shows a failure where it happens (a stopped monoblock and the empty bottles backing up before it are one picture); it is ISA-101's Level 1, the way real overviews in Ignition, WinCC Unified and AVEVA's library are built; and B, C and D each lose least as a drawer or a tab inside it. The plant view's frame belongs to the shared plant layer, which the car plant uses too; [The shared plant screen](#the-shared-plant-screen) says how much of A is built and what it still needs.

## How the plant maps onto the shared plant layer

The dish soap plant is built on the shared plant simulation layer in `src/plant/sim/`, the same seeded discrete-event engine the car plant uses. There is one engine, never a second one. Each plant registers in `src/plant/plants/index.ts`; this one's id is `dish-soap`, so it opens at `?workspace=plant&plant=dish-soap`.

**Where the layer stands.** The layer is on `main` with the car plant. The plant definition in `src/plant/plants/dish-soap/` is built on it, and [What is built](#what-is-built) says which of the additions below stand in the layer and which still wait. In the layer a plant is a `PlantDefinition` of areas, buffers, sources, stations, sinks and people. A station takes from its input buffers each cycle and makes units into its output buffer, and is starved when an input is empty and blocked when its output is full. Its equipment carries wear signals with a warning level and a limit, and failure modes that are wear-driven, random or jams. A failure raises an alarm and a work order that goes through lockout, repair, verification and an approved restart. Seven roles act within their permissions, and a simulated crew takes the steps nobody at the screen may. The figures give OEE and downtime by station and status. The layer's own test runs a lemonade plant measured in litres whose batches wait for a quality release, so a liquid plant already runs on it. The shared plant screen is in `src/plant/view/`, described in [Plant simulation](plant-simulation.md); [The shared plant screen](#the-shared-plant-screen) says how option A sits in it. The plant's process flow drawing is `PlantDefinition.flowsheet`, in `src/plant/plants/dish-soap/flowsheet.ts`. Names below are the layer's. A row that ends in *later* is designed here and built in a later step.

### Concept by concept

| Layer concept | In the dish soap plant |
| --- | --- |
| `AreaDef` | Receiving and storage (100), water (200), processing (300), packaging (400), cleaning (500), wastewater (600), utilities (700) |
| `BufferDef` with `kind: 'tank'` | Every tank and vessel holding material: TK-111 to TK-114, TK-121 to TK-124, TK-131, TK-205, the two holding tanks as one buffer, TK-363, the CIP recovered water tank, and the batch waiting in R-311 and in M-321. Measured in kilograms (`measure: 'kilogram'`), since the recipe and the mass balance are by mass, each with its material's density so litres can be shown. The air receiver is a tank in litres, and the glycol buffer and the hot water circuit are tanks in kilowatt-hours |
| `BufferDef` with `kind: 'conveyor'` | The conveyors between packaging machines, in bottles, sized by their accumulation: 360 bottles for 3 minutes before the filler, 240 for 2 minutes before the labeller and before the case packer |
| `BufferDef` with `kind: 'storage'` | Empty bottles, caps, labels, case blanks, pallets and film; rejected bottles; finished pallets; and the places material leaves to, which only fill: the sewer, the laboratory's samples, the retained samples, the spent filter bags and the emptied bottles |
| `SourceDef` | Each raw material as whole deliveries: a 24,000 kg tanker load or a drum stands at its station, and an unloading station pumps it into the tank once the tank has room for all of it. Town water, gas and the packaging materials are sources too. The layer's sources top up after every take and never run dry, so the next tanker is always waiting; deliveries on a schedule, with lots and a release, need addition 4 |
| `StationDef` | Each machine or group that turns one thing into another: water treatment, the brine dissolver, R-311, M-321, the transfer through F-331 and DA-341, each packaging machine, WW-601 |
| `inputs` and `output` | The recipe: R-311 takes 2,000 kg water, 318 kg caustic and 1,200 kg LABSA and makes one 3,518 kg premix; M-321 takes the premix, 4,322 kg water, SLES, CAPB, brine and the minors and makes one 10,000 kg batch; the filler takes 0.52 kg from a holding tank and makes one bottle; the case packer takes 12 bottles and one erected case and makes one case. The plant is balanced in kilograms (`balance: 'kilogram'`): each station's make and side outputs add up to its takes, a bottle carries its 0.52 kg, a case and a pallet carry the bottles they hold, and each loss in [Out of the batch](#out-of-the-batch) (cleaning, samples, filter hold-up, the line purge, the contents of rejected bottles) leaves down a route of its own, so the simulation accounts for every kilogram from tanker to pallet |
| `EquipmentDef` | The machines inside a station: A-311, the jacket and TT-311A and B in R-311; A-321, HS-321, AT-323, AT-324 and WT-321 in M-321; each pump in the station it feeds (`kind: 'pump'`); the 24 filling heads as one group (`count: 24`) |
| `SignalDef` and wear failure modes | Each row of [Failure modes and their limits](#failure-modes-and-their-limits) that grows with use: bearing vibration, seal pot level, bag filter differential pressure, RO normalised flow, UV intensity, cap torque, fill spread. `warn` is the table's warning limit, `limit` the alarm at which the mode happens, and `basis` carries the table's source or the word estimate. Built from each data sheet's readings (`failures.ts`), each wearing by the running hour or the cycle toward its warning, alarm and limit |
| Random failure modes | Sudden failures with their mean time between failures: a bag burst, a reject mechanism failure, a power supply failure, a burst hose; built from each data sheet's failure modes (`failures.ts`) |
| Jam failure modes | Minor stops an operator clears at the machine: a cap chute jam, a label misfeed, a conveyor jam, a film break; built, each raising a low alarm an operator acknowledges and clears |
| `effect: 'defects'` with an inspection | Faults that make bad product rather than stopping: a worn filling seal makes light bottles, which CW-407 finds; a smudged code, which VI-408 finds; each with its `reject` buffer. Built: the healthy line's few bad bottles, the two inspections and the reject bin, and defects from wear, as a worn seal, a clogging nozzle or a fouled print head makes up to 2% of bottles bad at its limit |
| `RoutineDef` | Work a machine does by itself every so many cycles: F-201's backwash, SF-202's regeneration, the filler's nozzle wipe, the labeller's peel edge clean; *later* |
| `SafetyCellDef` | PZ-413's fence, gate switch and light curtain; the guard doors of the filler, capper, labeller, case packer and wrapper, each with its stop category; built: an opened guard stops its machine, and neither closing it nor the reset restarts it |
| `QualityDef.hold` | The batch waits for the lab's release once P-322 has pumped it into a holding tank, so the mixer is free to be cleaned; release is the quality role's alone |
| `RepairDef` | Each failure's repair: minutes, who, steps, the spare it uses, the signals it resets, and whether lockout comes first. Every repair inside a guard or on a pump is locked out; built, with the repair proved, explained and signed back by the operator |
| `shiftSeconds` and `shiftStart` | A 12-hour shift (43,200 seconds) starting at 06:00 for the day shift and at 18:00 for the night shift |
| `PersonDef` and `RoleId` | Operators for processing and packaging, two maintenance technicians, a quality inspector, a shift supervisor, an administrator, and the plant engineer who sets up drills for training runs |
| `ScenarioFault` | The faults each training run and each video shows, set at a time so the run replays; *later* |
| Station status and `DOWN` | Faulted, locked out, in repair, awaiting restart, held and planned stop are downtime; starved and blocked are not, which is PackML's suspended state; a routine is a speed loss. A tanker waiting for room in its tank, and a reactor waiting for the mixer to take its premix, are blocked |
| `plantFigures` | OEE of the packaging line and downtime by station and status, which the soap plant's overview shows by cause. The figures count pallets and read the line at PL-415; `plantOverview` counts bottles against the plan beside them (decision 112) |
| `PhaseDef` and `sim.batches` | The phases of R-311, M-321, the brine dissolver, the transfer, the palletiser and the clean-in-place programme, each with its time, its material and its basis, and a record of every batch's phases |
| `StationDef.also` | The routes a station sends set amounts down beside its product: samples, filter hold-up, the residue for cleaning, the line purge, the reverse osmosis reject, the recovered final rinse and the cleaned mixer |
| `PlantDefinition.machines` | The 42 data sheets of [Machines](#machines) as typed data, each placed on the station, tank or equipment it describes |

### Machine by machine

| Machine | Layer element as built | What still waits |
| --- | --- | --- |
| U-101 tanker unloading | Four unloading stations, one per material, each pumping a 24,000 kg load from the tanker at the bay into its tank once the tank has room for all of it, with its own pump, P-101A to D, as equipment | Deliveries with lots and a release before unloading (addition 4) |
| TK-111, TK-112, TK-113, TK-114 | Tank buffers in kilograms with their density | Temperature and level readings and high-high trips (addition 3) |
| U-115 drum and IBC station | Four emptying stations, one per minor ingredient, from the drum at the station into its day tank | As U-101 |
| TK-121 to TK-124 | Tank buffers | |
| TK-131 brine dissolver | A station that makes 4,000 kg of 25% brine in four phases (charge water, tip salt, dissolve, filter) into its tank whenever the tank has room | |
| F-201, SF-202, RO-203, UV-204 | One water treatment station, each unit its equipment: 100 kg of mains water a minute makes 75 kg of purified water into TK-205 and 25 kg of reject to the sewer | F-201's backwash and SF-202's regeneration as routines; the RO's cleaning (addition 5) |
| TK-205 and P-206 | A tank buffer, and a station that moves 200 kg a minute into the loop every user draws from | |
| WD-301 dosing skid | Equipment of R-311 and M-321: meters and load cells | Their drift (addition 6) |
| R-311 neutralisation reactor | A batch station in four phases (charge water, charge caustic, dose acid in 19 steps under cooling from the glycol store, check and hold); the premix stays in the vessel until the mixer takes it, and the next starts only into an empty vessel | Its temperature from the reaction's heat and its trip (addition 3) |
| M-321 main mixer | A batch station in ten phases (prepare, charge water, take the premix, add SLES, add betaine, cool, add the minors, set the pH, thicken with brine, sample), which starts only once it has been cleaned | Dosing until a reading is reached, and the batch states (addition 2) |
| Transfer pumps | Equipment of the station whose transfer each makes | |
| AT-323, AT-324 | Equipment of M-321 | Their readings and drift (additions 3 and 6) |
| F-331 bag filter, DA-341 deaerator | Equipment of the transfer station P-322, which sends 5 kg of each batch to the spent bags and leaves 30 kg behind for cleaning | Differential pressure as a wear signal |
| TK-361, TK-362 | One tank buffer of both tanks' capacity; the batch pumped into it waits there for quality's release | Which tank a batch is in (addition 4) |
| TK-363 rework | A tank buffer fed by the rework bench, which empties each rejected bottle's 0.52 kg into it, and by the line purge | Returning its content to a later batch (addition 4) |
| QC-371 quality lab | The quality role and the crew's 30 minute release; the mixer sends 3 kg to the laboratory and 2 kg to the retained samples each batch | Results and limits (addition 7) |
| UN-401, AR-402 | Stations with conveyor buffers; the rinser draws 10 L of air a bottle | |
| FL-403 and CP-404 monoblock | One station with two equipment groups, the 24 filling heads and the 8 capping heads, taking 0.52 kg from the filler bowl, a bottle and a cap | Fill weights as measurements (addition 7) |
| LB-405, CD-406, VI-408 | Stations; VI-408 finds 99% of the label and code faults | |
| CW-407 checkweigher | A station that finds every underfilled bottle, with the reject bin | A weight against T1 (addition 7) |
| CV-409 conveyors | Conveyor buffers; their drives as equipment of the station they feed | |
| CE-410, PK-411, CS-412 | Stations; PK-411 takes twelve bottles and an erected case | |
| PZ-413 palletiser | A station in two phases that takes an empty pallet, 108 cases in six layers and the gripper's air | Its safety cell |
| SW-414, PL-415 | Stations; PL-415 is the end of the line | Film breaks as jams |
| CIP-501 | A station that cleans the mixer after each batch in five phases (drain, pre-rinse, caustic wash, rinse, final rinse), taking the residue, the recovered water, heat, caustic and purified water, sending the rinse water to WW-601 and handing the mixer back cleaned | Cleaning as a planned stop of the cleaned machine, and changeovers (addition 5) |
| WW-601 | A station from the equalisation tank to the sewer at 5 m³/h | Its pH limit (addition 3); sludge and pH chemicals |
| AC-701 and AD-702, CH-711, HW-721 and E-722 | Stations that fill a store the users draw from: the air receiver in litres, the glycol buffer and the hot water circuit in kilowatt-hours | A trip or a dip that stops them (their failure modes) |
| EL-731 | Not in the flow: electricity is metered from each station's drive rating and working time | Power as a supply a dip interrupts (addition 11) |
| PLC-801 to CMMS-806 | Not in the flow: they move no material | Their failures as failures of the stations they serve |

### Roles

The layer's seven roles hold the five in [People in the loop](#people-in-the-loop): operator, maintenance technician, quality inspector, shift supervisor and administrator are the layer's own, and the layer's plant engineer sets up drills. The soap plant leaves out the layer's team leader, since its shift is small enough for the supervisor to approve restarts. The layer enforces most of the soap plant's return to service: a technician verifies a repair, a supervisor approves the restart, and an operator restarts (after a trip on a reading that names a role, that role approves); the soap plant also asks for the layer's three further checks, so the technician proves zero energy and names the cause before repairing, and an operator signs the machine back between the test and the approval. An operator may call maintenance to a machine without an open alarm and hold a station's work, alarms are shelved with a reason and a time, and the supervisor and the engineer read the shift log. The layer's table of who may do and see what is one table for every plant, and it differs from the soap plant's: there a supervisor may restart, pause and resume a station, which the soap plant's supervisor never does, and an operator sees no work orders. Of the additions listed below, quality's hold, rework and reject decisions on lots (additions 4 and 7) and bypass permits (addition 12) are built; a plant's own role table (addition 18) is not.

### The shared plant screen

The shared screen holds option A's Level 1 and the first part of its faceplate. A plant that gives a process flow drawing opens on it, with the station map one click away (decision 69); a plant without one, such as the car plant, opens on its station map as before. The alarm, work order and quality panels hold what B's drawer shows, the shift figures are C's strip, and the "What is going on" sentences and "Your next step" buttons are A's line and next button. A "Waiting for someone else" list names whose turn it is, with an Act as button that switches to that person.

| Option A needs | The shared screen | Still open |
| --- | --- | --- |
| The whole plant as one grey drawing from tanks to pallets | Built: the process flow drawing, with the tank farm and the dosing header on top, the reactor and the mixer at the right, purified water and the holding tanks under them, the packaging line across the drawing to the pallets, and cleaning, wastewater, utilities and the control system at the bottom. All 42 data sheets are on it as 63 symbols | None |
| Tanks and vessels drawn with their level | Built: a tank, a vessel and a utility's store fill in grey with their percentage, and what is pumped in and not yet released shows lighter and dashed above it | Litres beside kilograms (addition 1) |
| Flows that move | Built: a line is dashed and darker while a station moves material along it, and runs while the clock plays | None |
| A stack light on each machine | Built: one lit lamp of four on every symbol, with the state in words in the symbol's name, on hover and in its data sheet (decisions 60 to 64) | Blinking for an unacknowledged alarm; a machine's own alarms beside it |
| The batch and its phase | Built: a vessel that makes a batch carries its batch and phase by its tag, and a strip under the drawing follows the reactor, the mixer, the transfer and the clean-in-place programme with the phase, its progress and what it waits for | D's batch tab with lab results and genealogy (additions 4, 7 and 17) |
| A faceplate for the selected machine | Built in part: a machine opens its data sheet, with a drawing of it, its light, state and level now, and its nine parts, each fact with its source or the word estimate; the sheet opens the station that runs the machine, whose panel has the counts, controls, signals and checks | Process readings against their limits on the sheet itself (addition 3). A machine's condition readings with their levels and trends are on its station's panel and in the Maintenance panel, with the planned tasks' counters |
| Readings with low as well as high limits, such as low torque or a pH band | Built for a condition reading: the meter marks the warning, alarm and limit levels and names them, and a reading that falls toward trouble, such as the capper's torque or the gripper's vacuum, is drawn and said as falling. A band is read on the side its failure moves to (decision 78) | A band watched on both sides, with addition 3 |
| Run, pause, speed and seed | Built: play and pause, four speeds, restart, and a seed field that starts the shift again from any whole number from 1 to 999,999 (decision 68) | None |
| C's timeline | Built in part: the shift timeline under the drawing, read from each station's history of states: a lane per area with a box for each stop of one of its stations and the states it went through, then the work orders from report to close and the alarms, for the roles that see them | A band per machine rather than a lane per area, and the batches' phases on it (addition 17) |

### Failures, signals and repairs

The plant's machines fail as their data sheets say. `failures.ts` reads the 42 sheets and gives each station's equipment the failure modes, condition readings and planned tasks of its machine's sheet, so the sheet a person opens and the failure the engine runs are one list.

**From a sheet's line to a failure in the engine.** Each failure mode of a sheet takes the first kind its name matches, from a table of 22 kinds such as bearing, seal, filter, drift, jam and overload. The kind sets what the sheet does not give: how long the part lasts or how often it fails, how long the repair takes, whether it is done under lockout, which spare part it uses, what the technician finds and whether the work is a repair, a cleaning or a calibration. These are estimates and say so where the mode is shown.

- A mode of a kind that wears, such as a bearing, a seal, a filter or a drifting instrument, whose sheet gives a reading with numbers becomes a condition reading that trends: its warning, alarm and trip levels are the sheet's. Where the sheet gives no trip, the limit is one alarm-step past the alarm, and a reading with no trip never stops the machine. A reading that is lost rather than gained, such as a torque or a vacuum, falls toward its levels.
- A jam, a misfeed, a web or film break, a cross-threaded cap and a miscounted case are stops an operator clears at the machine in two minutes.
- Every other mode happens at random, at the mean time between failures of its kind. That includes a mode of a random kind whose sheet gives levels, such as an overfill, an overload or microbial growth in a holding tank: its levels are shown on its sheet and are not trended.

**Where a sheet's machine is in the simulation.** A sheet for a piece of equipment gives its lines to that equipment. A tank's or a conveyor's sheet becomes a piece of equipment of its own on the station that draws from it. A sheet for a whole station gives each line to the piece of equipment the line's `on` names, then the one whose tag it names (such as "E-722"), then the one whose name shares the most words with it; a station of one piece gives it every line. A failure mode or planned task may carry an `on`, the ids of the stations or equipment it is about. A sheet shared by several stations gives each line to the stations or equipment its `on` or its words name; a line that names none is unplaced and `checkDefinition` refuses it, so a fault never lands on a machine the sheet did not mean. A sheet for two instruments of one station, the viscometer and the pH probe, gives each line to the instrument it names. The pump sheet's lines that name a pump type apply to pumps of that type only.

**What does not run.** The laboratory's three modes, the UPS battery's ageing, the controller's full historian disk and frozen screen, the clean-in-place sheet's line that points at the pump sheet, and the tank sheets' pump lines, which the pump sheet carries. The electrical supply and the control system are no station; their other modes reach the plant as four disturbances.

| Disturbance | Reaches | How often | Alarm |
| --- | --- | --- | --- |
| Voltage dip | 17 stations: the packaging line, the feed to the filler, the water loop, the compressor and the chiller | About every 300 hours | Medium |
| Breaker trip on the utilities board | The compressor, the chiller and the hot water generator | About every 4,000 hours | High |
| Network loss to the packaging rack | The 13 packaging stations | About every 6,000 hours | High |
| Controller power supply failure | The reactor, the mixer, the transfer, clean-in-place and the brine dissolver | About every 40,000 hours | High |

A disturbance breaks nothing: each station it reaches trips with an alarm, and an operator restarts it. Drives trip on a sag below about 70 to 85% of nominal voltage ([PG&E][pge-vfd]); how often is an estimate.

**Planned work.** A sheet's maintenance task runs as planned work when a technician does it and its interval is in running hours or cycles. Tasks by the calendar, by the operator or by the machine itself stay on the sheet.

**The spare parts store** holds nine parts, with stock, reorder level and lead time estimated for a plant with one line and a supplier a day away:

| Part | In the store | Reorder at | Ordered | Lead time |
| --- | ---: | ---: | ---: | --- |
| Bearing and seal set | 2 | 1 | 2 | 24 h |
| Seal kit | 3 | 1 | 4 | 8 h |
| Filter element | 6 | 2 | 12 | 4 h |
| Suction cup set | 2 | 1 | 4 | 4 h |
| Chuck insert set | 1 | 0 | 1 | 24 h |
| Diaphragm kit | 2 | 1 | 2 | 8 h |
| UV lamp | 1 | 0 | 1 | 48 h |
| Oil and filter set | 2 | 1 | 2 | 8 h |
| Coder ink core | 1 | 0 | 1 | 48 h |

**Alarm rules and repair checks.** More than ten alarms in ten minutes is a flood, over when the ten minutes hold fewer than five; an alarm is shelved for two hours at most, and a high or critical alarm is never shelved. A repair is locked out, proved to be without energy by trying to start the machine (OSHA 29 CFR 1910.147(d)(6)), explained by its cause, tested, and signed back by the operator before the supervisor approves the restart.

#### The shift's wear

Where a machine is in its life when the shift starts is set by its name, so the plant is the same plant on every run and no two machines are equally worn. At a life's pace a twelve-hour shift barely moves a reading, so seven readings and five planned tasks are set close to a level, to show a shift what the plant is built to show:

| Reading | Starts at | Moves by | What a shift sees |
| --- | --- | --- | --- |
| P-361 filler feed pump, bearing housing vibration | 4.2 mm/s | 1.5 mm/s an hour | A bearing in its last days: past its 4.5 warning in the first twenty minutes and its 5.6 alarm within the hour after |
| F-331 bag filter, differential pressure | 0.55 bar | 0.2 bar an hour | A bag that has filtered many batches: each half-hour transfer loads it by 0.1 bar |
| FL-403 filling heads, spread of fill weight | 1.7 g | 0.12 g an hour | Nozzle seals near their 2,000 hours |
| CP-404 capping heads, application torque | 12.9 in·lb | 0.08 in·lb an hour, falling | Chuck inserts near their 1.5 million caps |
| RO-203 reverse osmosis, normalised permeate flow | 90.6% | 0.1% an hour, falling | Membranes due a cleaning |
| PZ-413 vacuum gripper, vacuum | 25.6% | 0.25% an hour, falling | Gripper cups near their 1,000 hours |
| CD-406 printhead, core hours | 12,996 h | 1 h an hour | The core counts its own hours |

| Planned task | Run since it was last done | Due at |
| --- | --- | --- |
| LB-405 label heads, calibrate the sensors | 498 h | 500 h |
| CP-404 capping heads, replace the chuck inserts | 1,470,000 cycles | 1,500,000 cycles |
| FL-403 filling heads, change the nozzle seals | 1,960 h | 2,000 h |
| PZ-413 vacuum gripper, change the gripper cups | 980 h | 1,000 h |
| CD-406 printhead, core service | 12,996 h | 14,000 h |

A part that a repair renews wears from then on at its life's pace, not at the pace of the worn one.

### Generic additions the layer needs

Each is added to `src/plant/sim/`, or for the screen to `src/plant/view/`, generically, named for what it is and never for soap, with its own tests, so the car plant can use it too.

1. **A density on each material**, so a tank measured in kilograms also shows litres and how full it is by volume.
2. **Batch phases and states in the ISA-88 sense.** A batch station's cycle split into phases (charge, agitate, dose until a reading is reached, hold, sample and wait, transfer), each with its own time or end condition, and the states held, restarting, stopping, stopped, aborting and aborted, so a batch can be held mid-phase and resumed. ISA-88 defines the procedural model and the modes and states of procedures ([ISA-88.00.01][isa88]).
3. **Process readings and trips.** Readings that come from the plant's state rather than from wear, such as a tank's level, a vessel's temperature from the heat a reaction gives off and its cooling takes away, or a discharge's pH, with low, high and high-high limits that raise alarms and trip stations independently of the station's own control.
4. **Lots with a status and a genealogy.** Each delivery and batch gets its own lot number and a status (quarantined, released, on hold, rework, rejected) that a station checks before it takes the lot, so material can wait for release in a buffer rather than in the station that made it; every unit records all the lots it was made from, not only its first.
5. **Cleaning and changeover.** A planned stop with a reason and steps, taking time, water, chemicals and energy, started by a changeover table that says what one product needs before the next.
6. **Measured and true values.** An instrument reads the true value plus drift and noise, so a drifting meter, load cell, pH probe or checkweigher is a failure mode found by calibration, and calibration is a planned stop of its own.
7. **Measured units, samples and control charts.** A unit may carry a measurement drawn around a mean with a spread, such as a bottle's fill weight, and keeps the quantity it was made from, so a rejected bottle returns its real contents to a tank measured in kilograms; a sample taken from a lot removes its mass and gives a result after a lab time; a station may send a set quantity a batch down a named loss route, such as cleaning or filter hold-up; an inspection may judge a unit against a numeric limit; and a chart with run rules watches a stream of measurements.
8. **Wear by running time, throughput or calendar, and planned work orders.** A signal may rise per running hour, per kilogram passed or per day as well as per cycle, and a counter or date brings a planned (preventive) work order due.
9. **Spare parts in stock.** A store with stock, a reorder point and a lead time, so a repair that needs a part that is out becomes waiting-for-part downtime.
10. **Fuller alarm handling and the shift log.** Shelving with a reason and an expiry, suppression by plant state, out of service, flood detection over ten minutes, the alarm figures of [Alarms](#alarms), an ISO 14224 code on each failure mode for the failure history, and a shift log the incoming supervisor accepts.
11. **Shared utilities.** Compressed air, chilled glycol, hot water and electric power as supplies that stations draw on, so a compressor trip or a voltage dip stops or slows the stations that need them.
12. **Interlock bypasses and work permits.** A bypass that needs an approver and expires on its own, and confined-space and hot-work permits that a repair can require before it starts.
13. **Energy and water meters**, per station, totalled per batch, shift and tonne.
14. **Output in the units people sell.** A unit may hold a number of sold units (a case holds 12 bottles, a pallet 1,296), so output against plan and OEE's counts read in bottles wherever the line ends.
15. **Downtime by cause and a stack light per station.** Faulted time split by the work order's timeline into waiting for a technician, repair and waiting for a part; planned stops split by their reason; and one stack light colour per station derived from its status and alarms, in the precedence of [What every machine shows](#what-every-machine-shows).
16. **A floor drawn in rows and by kind.** An area may start a new row of the floor map, so a plant whose areas feed each other from top to bottom reads as one drawing rather than one long line; a station or buffer may say how it is drawn, so a tank or vessel shows its level; and a flow from one row to another is drawn as a line between them.
17. **A history of states and batches.** Every change of a station's status kept with its time, so a timeline can show the shift as bands, and each batch's phases and results kept with their times, so a batch view can show where each batch is and what went into it.
18. **A plant's own role table and the operator's part in a repair.** A plant may give its own table of what each role may do and see, starting from the layer's, so one plant's supervisor approves without operating and its operator sees the work orders on their machines; an operator may call maintenance, raising a work order on a machine with no open alarm, and may hold a batch; and a work order has a sign-off step between verified and closed, taken by an operator after the test run, without which a restart cannot be approved.

19. **Emergency stop zones, protective equipment, spills and trips by role.** A plant names the zones one emergency stop reaches, the hazards and the equipment a person puts on at a station, the tanks that spill into a bund, and the role that restarts a station after a trip. Reset is zone-wide and restart is station by station.
20. **A quality plan per station.** A plant names a station's checks with limits, the laboratory's time, a correction by adding a quantity from a buffer and a place for what is rejected.
21. **Codes on units.** A station may print a code with a lot, a production date and a best-before date on each unit it makes.

The layer already covers what the soap plant needs beyond these: tanks in litres or kilograms, batches held for a quality release, a liquid filled into counted bottles, assemblies from two inputs, safety cells with stop categories, wear signals with warnings, random failures and jams, defects found by inspection with rejects and rework, routines, work orders with lockout and verification, role permissions, the simulated crew, drills, seeded replay and OEE.

### What is built

The plant definition is in `src/plant/plants/dish-soap/`: `recipe.ts` holds the recipe, the batch's routes and the line's rates; `receiving.ts`, `processing.ts`, `packaging.ts` and `services.ts` hold each area's tanks and stations; `sheets/` holds the 42 data sheets; `sources.ts` holds the published sources the sheets and the stations' figures cite, each added when a figure first cites it; `flowsheet.ts` holds the process flow drawing; and `index.ts` puts the plant together. `failures.ts` turns the sheets' failure modes, readings and maintenance tasks into what the engine runs, and holds the spare parts store, the disturbances, the alarm rules and the repair's checks ([Failures, signals and repairs](#failures-signals-and-repairs)). It has 34 stations and runs a 12-hour shift from a seed.

Its tests are beside it: `plant.test.ts` runs the shift, `machines.test.ts` reads the data sheets, `failures.test.ts` runs the failures, readings, planned work, spare parts, a voltage dip and the downtime by cause, `flowsheet.test.ts` reads the drawing against the plant, and `screen.test.tsx` reads the plant screen as a person sees and uses it. `assurance.test.ts` runs a batch's tests and decisions, the fill weight chart and a code's trace, `safety.test.ts` the emergency stops, trips, permits, bypasses and spills, and `overview.test.ts` the overview's bottles against plan, lost time by machine, store and meters. Two journeys of the [design acceptance gate](design-acceptance-gate.md) walk the plant in the browser. `soap-plant` is the whole workflow from the app's start screen, once through: the machines and a data sheet, a shift run, the feed pump's bearing warning and alarm with the acknowledgement, its repair under lockout through the operator's sign-off and the supervisor's approval, a batch held, failed, reworked and released, a guard interlock that neither closing nor the reset restarts, what each role is offered, and the supervisor's overview with the bottles against plan. `soap-plant-shift` is the closer look, which starts the shift again between its parts: the machines at work with their batch and phase, a batch held for quality, its release, the bottles, cases and pallets counted, a machine's data sheet, a shift started again from another seed, a bearing warning shelved, a jam cleared, a repair taken through every step by a technician, a call to maintenance and a hold, a voltage dip with its alarm flood, the shift's downtime by cause, the Quality and Safety tabs, and the way in from the app's start screen.

Four narrated videos, the `soap-plant` series (decision 30), film the plant in the app: the plant machine by machine, a machine needing maintenance from its first sign to the work order, the people in the loop at the repair, the quality hold and the safety stop, and the overview with the shift handover. Their words and checks are listed in [Narrated videos](walkthrough-video.md).

What the build added to the layer, generically and with tests of its own:

| Addition | State | What stands in the layer |
| --- | --- | --- |
| 1 Density | Partly | A buffer in kilograms may give its density, and `litresIn` gives its litres. The screen does not show litres yet |
| 2 Batch phases | Partly | A station's cycle may be split into phases of eleven kinds, each with its time, its own material taken when it starts or in equal steps, a wait while that material is missing, and a record per batch. Ending a phase on a reading, and the held, stopped and aborted states, are not there |
| 3 Process readings and trips | Partly | A station may carry readings of its process: a tank's level as a share of its brim and a vessel's temperature, which rises while a named phase runs and falls with the utility that cools it. A high reading raises a warning; a high-high reading trips the station, raises a critical alarm and holds it until a person restarts it, and the restart is refused while the reading is still above its high level. A plant may name the role that approves the restart after a trip; an operator then restarts, and a restart of a zone leaves a tripped station's trip in place. A drill pushes a reading up. Low limits and a discharge's pH are not there |
| 4 Lots with a status | Partly | A batch waits in quarantine at the station that made it and passes `quarantined`, `in-lab`, `results`, then `released`, or `rejected`; a rework sends the batch back to `quarantined` for another sample and counts the round; a held batch reaches the next station only once released. Every unit records the lots it was made from by name, but not the heat or cooling it used, a bottle carries the lot of its soap, and `traceCode` goes from a printed code to the batch, its tests, the deliveries in it and the pallets that hold its bottles. A tank still keeps no lots first in, first out. Not built from the design: a delivery put in quarantine on arrival, the rework tank TK-363, a low-mean hold on the chart, the chart's range (R) panel and the drift rule |
| 5 Cleaning and changeover | Partly | Cleaning runs as a station in phases that takes water, chemicals and heat and hands back a "cleaned" token the next batch needs. A wait for a buffer marked as a cleaning wait, and a repair or task that is a cleaning, count as cleaning in the downtime by cause. It is not yet a planned stop of the machine cleaned, and there is no changeover table |
| 6 Measured and true values | Partly | A planned task or a repair may be a calibration, which stops the machine and is counted as calibration. An instrument's drift runs as a condition reading; a measured value apart from the true one is not there |
| 7 Measured units, samples, control charts | Partly | A batch is sampled, the laboratory takes its time and the results carry its error; the fill weight is charted as the mean of subgroups against three-standard-error limits with the Western Electric rules, and the operator adjusts the process. A counted unit carries the material it holds, so a rejected bottle gives its real contents back. Single measured units are not kept, only the subgroups' means |
| 8 Wear by time or throughput, planned work orders | Partly | A reading may move by the running hour, rise or fall, and carry an alarm level between its warning and its limit; a renewed part may wear at its own pace. A task with an interval in running hours or cycles raises a planned work order and no alarm, stops the machine while it is done and starts its count again. Wear by kilogram passed or by calendar day is not there |
| 9 Spare parts | Built | A store with stock, a reorder level, an order quantity and a lead time. A repair or task takes its part when it starts, the store reorders, and a repair whose part is out waits, counted as waiting for a spare part |
| 10 Fuller alarm handling and the shift log | Partly | The four alarm states, shelving with a reason and a time under a plant's rules, flood detection that holds back low and medium alarms, alarm figures, an ISO 14224 code on a failure mode, and a shift log on screen for the supervisor and the engineer. Suppression by plant state, out of service and a handover the incoming supervisor accepts are not there |
| 11 Shared utilities | Partly | A utility is a store in litres or kilowatt-hours that one station fills and others take from, so a stopped chiller starves the phases that need cooling once the store is used up. Electric power is no supply, but a plant may name disturbances, such as a voltage dip, that trip the stations they reach |
| 12 Bypasses and permits | Built | An operator, team leader or technician asks to bypass a cell's interlocks with a reason, for at most 30 minutes; the request is a permit that a supervisor signs, the permit and reason are shown, the stop ends when the permit is closed or lapses, and an alarm stays up while it lasts; a guard opened under it does not stop the machine, and the stop latches when it ends with the guard open. A permit for work the plant names (a repair of a machine in a vessel, hot work) is asked for by maintenance, signed by a supervisor other than the requester and closed when the work is done; the lockout is refused without it, it cannot be closed while the repair goes on, a permit that has run out stops the zero-energy check, the search for the cause and the repair until a new one is signed (decision 127), and the restart waits for it to close |
| 13 Energy and water meters | Partly | `consumption` gives what each station took from each buffer and the electricity it used. A plant names its meters (`meters`), each reading what was taken from a buffer or what a buffer that only fills holds, and `plantOverview` gives each with its use per tonne shipped; the overview shows them. Totals per batch are not there |
| 14 Output in sold units | Partly | A plant names the piece it sells, and a unit holds a number of pieces (`perUnit`), so the overview counts the pieces made at the piece's station against the plan by now. The shift figures beside the drawing, and OEE, still count the end of the line's units, which are pallets |
| 15 Downtime by cause, stack light | Partly | `stackLight` reads one lamp per machine on the drawing from the stations that run it, or from the tank or conveyor it is, with the state in words (decisions 60 to 63). Downtime is counted by cause for each station: breakdown, waiting for a technician, waiting for a spare part, planned maintenance, calibration, cleaning, minor stops, waiting for an operator, quality hold, starved and blocked, shown under the shift figures. A tripped station is red and waits for an operator's restart, after the supervisor's approval where the reading names one |
| 16 Floor map for a big plant | Built, another way | The station map: areas in bands of at most six stations, a long line running on in the next band, areas of unconnected stations in rows, flows from elsewhere as chips, tank levels at the station that fills them. No area setting was needed. Tanks and vessels are drawn with their level on the process flow drawing, which the plant places itself |
| 17 History of states and batches | Partly | Each batch's phases with their times, waits and takes; `batchNow` gives the batch a station is making, its phase and its progress, which the screen shows under the vessel and in the strip of batches. Each station keeps every change of its state with its time (`statuses`), and the shift timeline under the drawing shows each area's stops from it. The batches' phases are kept but not drawn over the shift |
| 18 A plant's own role table | Partly | An operator or team leader may call maintenance to a machine with no alarm and hold a station's work, and a plant may ask for the operator's sign-off between the test and the approval, with proof of zero energy and the cause before the repair. The role table is still one table for every plant |

The next step (quality, safety and roles) added `assurance.ts`, `quality.ts` and `safety.ts` to the layer, `assurance.ts` and its tests (`assurance.test.ts`, `safety.test.ts`) to the plant, and the Quality and Safety panels (`Assurance.tsx`) to the screen. The build also added what the list above did not foresee:

- **The overview** (decisions 110 to 115): `overview.ts` in the layer with `plantOverview`, the `meters` and `perUnit` of a definition and the `overview` panel of the role table, and `Overview.tsx` on the screen as a third drawing beside the process flow and the station map. Its tests are `overview.test.ts` in the layer, on the lemonade plant, `overview.test.ts` beside the plant, and `Overview.test.tsx`.

- **Quality and safety** (decisions 95 to 109): a batch's sample, results and decision, the fill weight chart, codes and the trace of a bottle, emergency stop zones, trips, protective equipment, permits, bypasses and spills, each by its role.

- **A material balance.** A plant names the measure its material is balanced in; the definition is refused if a station's inputs and outputs do not balance, and `materialBalance` gives what came in, what is held, what left and what is unaccounted for.
- **Side outputs.** A station sends set amounts down other routes each cycle.
- **Waiting for room.** A station may start only into an empty output, or only once its output has room for all it makes; while it waits with its material ready it reads as blocked.
- **Material passed on.** A station may move material on under the name and lot it came with.
- **What a check finds.** An inspection may name the defects it can find.
- **Data sheets.** A plant may carry a typed data sheet per machine. The layer checks its tag, its area, its place in the plant and that a failure reading's limits say what they rest on; that all nine parts are filled and every sourced fact has its link is checked by the plant's own `machines.test.ts`.
- **Kilowatt-hours** as a measure, and each measure's unit written out on the screen.
- **A process flow drawing.** A plant may place its machines and the lines between them on a drawing (`flowsheet`), checked against its data sheets, stations and buffers. The readings a drawing shows are the layer's: `stackLight`, `contents`, `flowing`, `carrying`, `waitsFor` and `batchNow`. A stack light also says whether its amber is a maintenance warning or a wait alone. The screen draws it with twenty-four machine shapes, each named for what is drawn and not for a plant's machine, opens a machine's data sheet with a drawing of it, and follows the batches under way.
- **A shift from any seed.** The screen starts the shift again from a seed a person types.
- **A list of the plants** in the screen's header, so each plant is one click from the other.
- **The crew's planning.** Urgent work, a stopped machine or a reading past its alarm level, gets a technician at once and before work that can wait, which is sent after the plant's planning time; a free technician is preferred; and an order whose part another order has just renewed is closed with it.
- **A quantity in its buffer's unit** (`amountIn`), so the layer's lines about a correction, a rejection and a spill name no fixed unit, and a code's trace counts items and finished units without naming a plant's.
- **The store read once** (`spareLevels`): every part with its stock, reorder level, what is on order and whether it is low, for every screen that shows the store.
- **Names inside sentences.** The screen lowers a plain name's first letter inside a sentence and leaves a tag or an abbreviation, such as P-361, UV or pH, as written.
- **Waiting for an operator** (decision 122): a jam or a disturbance's trip counts as a minor stop for its first five minutes (`MINOR_STOP_SECONDS`, `bookCause`) and as waiting for an operator after that.
- **A trip on a process limit** (decision 126): a station that trips on its own reading counts under a cause of its own until its restart, and a stop with a repair still waiting for its technician counts under the stop's own cause.
- **A laboratory's places and scale** (decision 123): a batch test may name the decimal places its result is reported and judged to (`decimals`) and the ends of its scale (`least`, `most`).
- **The shift handover** (decision 125): the supervisor's `hand-over` action, the whole shift's rather than a station's, and `handOver`, which writes a `handover` entry into the shift log from the overview's counts.

## Design decisions

Each decision below says what was chosen and why. Where a published source settles a point it is linked in the section that uses it.

| # | Decision | Why |
| --- | --- | --- |
| 1 | The plant runs on the shared plant layer in `src/plant/sim/`, with no engine of its own; it registers as `dish-soap` and opens at `?workspace=plant&plant=dish-soap` | One engine for every plant keeps one set of rules for wear, failures, work orders, roles and OEE, and what the soap plant needs is added to it generically |
| 2 | The plant definition was built on the layer as it stood on the car plant's branch, brought onto the plant's branch as commits of their own, rather than waiting for the layer to land on `main` | The first design chose to wait, so the definition would not be written twice against changing code. The layer had still not landed when the build was due, and it had settled enough to build on. The layer has landed since, and the brought-in commits fell away when the plant's branch was rebased onto it; the additions the plant made are listed in [What is built](#what-is-built) for the layer's owner |
| 3 | The product is a 22% active hand dishwashing liquid of LAS, SLES and CAPB in a 500 mL bottle, 12 to a case | The most common surfactant system in the category, inside the published range ([The product](#the-product)); 500 mL is a common retail size |
| 4 | Batches of 10 t, with a separate neutralisation reactor before the main mixer | Most liquid detergent plants are batch plants; the reactor keeps the heat and the corrosive raw materials in one small cooled vessel and lets the next premix be made while the mixer finishes. A continuous plant ([Bran+Luebbe AutoBlend][autoblend]) suits larger outputs of fewer products |
| 5 | LABSA is neutralised with about 1% excess caustic, then citric acid brings the pH back | A small excess makes sure no free acid is left; the citric acid turns the excess into sodium citrate and sets the pH ([Recipe](#recipe)) |
| 6 | Tanks are measured in kilograms in the simulation, each with its density so litres can be shown | The recipe and the mass balance are by mass, so the simulation accounts for every kilogram from tanker to pallet |
| 7 | Caustic soda is kept above 20 °C | Near 50% it starts to crystallise at about 12 °C, and at about 22 °C if slightly stronger ([Wikipedia][naoh-wiki]) |
| 8 | Hot water at 85 °C serves cleaning and sanitisation, a tempered circuit at most 60 °C heats the tank coils and the mixer's jacket, and there is no steam boiler | SLES paste is warmed with water at most 60 °C, never steam ([Texapon N 70 specification][texapon-spec]); the caustic cleaning step wants 70 to 85 °C ([Tractian CIP][tractian-cip]); no step needs steam, and a boiler would add its own hazards and inspections |
| 9 | An air-cooled glycol chiller rather than a cooling tower | No open warm water in which Legionella grows ([CDC][cdc-legionella]) |
| 10 | An oil-injected screw compressor with activated carbon at the air rinser, rather than an oil-free compressor | Only the rinser's air touches the product; carbon filtration brings that air to ISO 8573-1 oil class 1 ([Atlas Copco][iso8573]) at a lower cost than making all the plant's air oil-free (*estimate*) |
| 11 | Filler and capper as one monoblock | A stop of either stops both, so there is no buffer between them to fill; the plant is simpler to run and to show. Accumulation before the filler, the labeller and the case packer absorbs short stops |
| 12 | One packaging line at 120 bottles a minute, its machines rated 125 to 150% | The fastest machine downstream can catch up after a stop upstream, and the filler is the line's pace |
| 13 | A 100 µm bag filter and a vacuum deaerator before the holding tanks | Foam is the problem at filling ([GEA][gea-dish]); the bag catches gel lumps and undissolved salt (*estimate*) |
| 14 | 108 cases a pallet, 18 a layer and 6 layers | A common pallet pattern for 12-bottle cases on a 1,200 by 1,000 mm pallet (*estimate*) |
| 15 | Fill target 520.0 g, and the checkweigher rejects every bottle under T1 | 2.5 standard deviations above the nominal 517.5 g, so the average-quantity rules are met with 0.48% giveaway ([Fill quantity](#fill-quantity)) |
| 16 | Microbes under 100 CFU/g | No household detergent standard was found; the plant takes the tighter of ISO 17516's two cosmetics limits |
| 17 | Microbe results are entered with the others after 45 minutes in the model, where the design has them 48 hours after sampling (the batch's pallets are not held until they are in); the design's practice was: microbe results come after release: a batch may be filled once its chemical results pass, and its pallets stay on hold until the microbe result is in | Frees the holding tanks two days earlier while nothing ships untested (*estimate*) |
| 18 | ISO 22716 structures the quality system | A detergent is not a cosmetic, but the cosmetics practice covers what the plant needs, and many plants make both |
| 19 | Labels meet both Regulation 648/2004 and Regulation 2026/405 | The new regulation applies from 23 September 2029; meeting both now avoids a label change later |
| 20 | Failures are named by ISO 14224 codes and severities | The failure history then reads like a real plant's and can be compared with published data |
| 21 | Four alarm priorities used: critical, only for an emergency stop and a high-high trip, then high, medium and low. They are drawn with the layer's marks, the same for every plant: critical a square marked 1, high a triangle marked 2, medium a diamond marked 3 and low a circle marked 4 | ISA-18.2 practice splits about 80% low, 15% medium and 5% high, and treats a fourth priority as optional ([Alarms](#alarms)); the plant keeps it for the two alarms a safety function raises when it stops a station. One set of marks for every plant means a priority reads the same wherever a person works; shape and number beside the colour keep colour from being the only cue |
| 22 | One stack light colour per machine, in the precedence red, blue, amber, green | The common stack light colours ([Wikipedia][stack-light]); one colour at a time keeps the overview readable |
| 23 | OEE leaves only breaks and time without orders out of planned production time; cleaning, changeovers and planned maintenance are availability losses | The definition on [OEE.com][oee-calc]; it matches the layer's downtime statuses |
| 24 | Packaging machines follow PackML: held for their own trouble, suspended when starved or blocked | Each stop then falls to its cause by itself ([Downtime by cause](#downtime-by-cause)); the layer's starved and blocked statuses are PackML's suspended |
| 25 | A hot-work fire watch lasts 60 minutes after the work | NFPA 51B asks one hour and OSHA at least 30 minutes; the plant takes the longer ([Permits](#permits)) |
| 26 | An interlock bypass needs a second person's approval and expires on its own | IEC 61511 asks for key or password protection and indication but sets no two-person rule; the second approval is the plant's own choice, as NIST SP 800-53's dual authorisation. Nothing that stops the plant waits for approval |
| 27 | After a repair the technician verifies, the operator signs off, the supervisor approves the restart and the operator restarts | The layer's rule of verify, approve and restart, with the operator's sign-off added generically (addition 18), so the person who runs the machine confirms it before production depends on it; the soap plant does not use the layer's team leader role |
| 28 | Five roles plus the plant engineer for drills | The split real plants use ([People in the loop](#people-in-the-loop)); the engineer sets the faults a training run or a video shows |
| 29 | The plant view uses option A, the process flow, with option B as a drawer and options C and D as tabs | Chosen when the preview was reviewed; reasons in [The chosen layout](#the-chosen-layout) |
| 30 | The plant's videos are their own numbered series, `soap-plant`, starting at 01 | They stay apart from the project's other video series |
| 31 | Every figure is sourced or marked *estimate*; standards that are sold are read through published summaries | So a reader can tell what rests on a source and what on judgement, and a better figure can replace an estimate later |
| 32 | R-311 makes a 35% premix from 2,000 kg of water; the rest of the water goes into M-321 | The smaller charge warms about 18 K on the reaction's whole heat, so a cooling loss can reach the 40 °C trip; with 3,500 kg it warmed about 11 K and the trip guarded nothing. The trip protects the premix's quality, since the heat cannot boil the batch (*estimate*) |
| 33 | CAPB is delivered by tanker into a bulk tank of its own, TK-114, through a fourth coupling at U-101 | The recipe takes 500 kg a batch, 15 t a week, which is three IBCs a day through U-115 or one tanker in ten days; the dosing skid already meters it through FT-305, and the first design gave it no tank (*estimate*) |
| 34 | Each raw material has an unloading route of its own in the simulation: four at U-101 and four at U-115 | A station in the layer fills one buffer. One route per material keeps each tank's interlock, room for the whole load, and each delivery's name apart. U-101's one pump serves all four, so its electricity is counted only while a route unloads |
| 35 | Deliveries are whole loads: 24,000 kg by tanker, a 180 to 250 kg drum of each minor, 1,000 kg of bagged salt. A load waits at its station until the tank has room for all of it, and the next is always there | The data sheet's overfill interlock lets a transfer start only when the tank's free volume exceeds the delivery. A road tanker's payload and the drum sizes are *estimates*. Deliveries on a schedule come with lots (addition 4); until then no raw material runs out |
| 36 | A shift opens as a running plant does: bulk and day tanks part full, a finished premix in R-311, 8,000 kg of released product in the holding tanks, the mixer cleaned, the utilities' stores full | The line fills from the first minute and the shift's first batch starts at once, so a 12-hour run shows the plant at work rather than starting up. The opening amounts are *estimates* |
| 37 | The water train makes 4.5 m³/h of purified water from 6 m³/h of mains water, and sends 1.5 m³/h of reject to the sewer | RO-203's data sheet gives 5 m³/h of permeate at 75% recovery, which needs 6.7 m³/h of feed; F-201 and SF-202 pass 6 m³/h. The simulation takes the filters as the limit: 6 × 0.75 = 4.5 m³/h. A shift's three batches and their cleaning use about 9 m³ each, well inside it |
| 38 | P-206's loop is a station that moves 200 kg a minute into a 600 kg loop | Every user's draw is then limited to the loop pump's 12 m³/h together, and a stopped loop pump starves all of them at once |
| 39 | Brine is made in 4,000 kg lots whenever TK-131 has room for one | One dissolving run serves ten batches; making 400 kg for each batch would tie the dissolver to the mixer's clock for no gain (*estimate*) |
| 40 | The premix is made ahead and waits in R-311 until the mixer takes it; the reactor starts again only into an empty vessel | Decision 4's reason for a separate reactor: the next premix is ready while the mixer finishes |
| 41 | A batch is held for quality once it is in a holding tank, not in the mixer, and the simulated inspector releases it after 30 minutes | The mixer is cleaned while the laboratory works, as the first design intended with addition 4. The layer holds a station, not a lot, so the hold sits on the transfer station P-322 and a held batch keeps the next one out of the holding tanks; at three batches a shift that never binds. 30 minutes is the short end of the 30 to 60 minute release |
| 42 | The two holding tanks are one buffer of both tanks' capacity | The layer draws from a buffer, not from whichever of two tanks is released; telling the tanks apart comes with lots (addition 4) |
| 43 | The mixer and its transfer line are cleaned in place after every batch, and nothing else is cleaned in a shift | A product that relies on its preservative is kept apart from the last batch's residue (*estimate*). The holding tanks, the filler and the reactor are cleaned at a changeover or weekly, which comes with changeovers (addition 5). The mixer starts a batch only with the "cleaned and ready" token the cleaning hands back |
| 44 | The mixer's batch takes 155 minutes, and with the 30 minute transfer and the 36 minute clean a batch starts every 221 minutes: three in a 12-hour shift | The times of [Timing and capacity](#timing-and-capacity) as phases, with a 60 second prepare phase; three batches a shift is the six a day the plant is sized for |
| 45 | Each loss of [Out of the batch](#out-of-the-batch) is a route: 3 kg to the laboratory and 2 kg retained from the mixer, 5 kg to the spent filter bags and 30 kg left for cleaning at the transfer, and the line purge as 0.1 kg of every 99.6 kg fed to the filler | The purge is spread over the batch instead of taken at its start and end, since the layer has no start and end of a batch at the filler yet; it adds up to the same 10 kg. With about ten rejected bottles a batch, TK-363 receives the table's 15 kg |
| 46 | A rejected bottle is emptied at the rework bench into TK-363 and the bottle goes for recycling; TK-363's content is not yet returned to a later batch | The return needs a lot's genealogy and quality's rework decision (addition 4), so the tank only fills for now: about 15 kg a batch into a 2 m³ tank |
| 47 | Bottles, caps, labels, cases, pallets and film are counted, not weighed | The balance follows the liquid. A pallet carries 1,296 bottles and their 673.92 kg of product |
| 48 | CW-407 finds every underfilled bottle and nothing else; VI-408 finds 99% of misplaced labels and unreadable codes | A checkweigher weighs every bottle and cannot see a label; the vision system's 99% is an *estimate* |
| 49 | A healthy line underfills 0.02% of bottles, misplaces the label on 0.02% and prints an unreadable code on 0.01% | *Estimates* for a line in good order, so a shift shows a few rejects. Wear raises them: a worn seal, a clogging nozzle or a fouled print head makes up to 2% of bottles bad at its limit (`failures.ts`) |
| 50 | Utilities are stores the users draw from: a 3,000 L air receiver, 20 kWh of chilled glycol and 45 kWh of hot water | The reactor draws the reaction's 224 MJ, 62.2 kWh, from the glycol as the acid is dosed; the store covers about six of the nineteen doses, so a stopped chiller halts the dosing within minutes, as the temperature trip would. The stores' sizes, the mixer's 30 kWh of cooling and 60 kWh of heat, the clean's 75 kWh, the rinser's 10 L a bottle and the gripper's 20 L a case are *estimates* |
| 51 | Electricity is each station's drive rating times the time it worked | No power meter is simulated yet. Motors rarely draw their rating, so the figure is an upper *estimate* |
| 52 | The sewer, the laboratory's samples, the retained samples, the spent filter bags and the emptied bottles are buffers that only fill | The balance can then say where every kilogram went, not only that it left |
| 53 | The wastewater plant passes on what it receives; its sludge and its pH chemicals are not simulated | Both are small beside 2 t of rinse water a clean, and the pH limit needs process readings (addition 3) |
| 54 | A station waiting only for room, such as a tanker at a full tank, reads as blocked | Its material is there; "starved" would send a reader looking for a missing delivery |
| 55 | The shift figures still read the line in pallets at PL-415, and each quality hold counts as time the line was down while PL-415 waits for a pallet | The layer's rule: the line is down while some station is stopped and none at the end of the line is working, and it does not trace which stop holds the end up. The overview counts bottles against the plan beside them, with the downtime by cause (decision 112) |
| 56 | On the floor map only flows between neighbours are lines; what a station takes from elsewhere is a chip, several of them one chip that counts them | The mixer takes from twelve buffers across three areas; twelve lines across the map would hide the flow they are meant to show. The faceplate lists every input with its level |
| 57 | Station names on the map are short, such as "U-101 unloading SLES" and "P-322 transfer to holding" | A name has two lines of a map box; the faceplate and the data sheet say the rest |
| 58 | The line under the plant's name in the header is one short sentence: "Makes dish soap in 10,000 kg batches and fills 500 mL bottles, 12 to a case, 108 cases to a pallet." | The header gives it one line, and a longer sentence was cut off in a window 1,280 px wide |
| 59 | The process flow drawing is placed by hand in the plant's definition: where each of its 63 symbols stands and where its 39 lines run. The definition check refuses a drawing that leaves out a data sheet or a station, names one the plant does not have, puts a symbol off the drawing, or draws a line for a movement neither of its ends takes part in | The first design had the drawing generated from the definition. A generated layout is the station map: bands of boxes. A process flow reads as a plant only when the tanks stand as a tank farm, the raw materials meet in one dosing header and the packaging line is one line, and that is a designer's placement. The check keeps what generation was for: the drawing cannot disagree with the simulation, and what each symbol shows is read from the simulation, never typed |
| 60 | A machine's lamp is read from its station's state: red for faulted, a safety stop, locked out and in repair; blue for held for quality, paused and awaiting a restart; amber for starved, blocked, a planned stop, and a maintenance warning on a machine that still runs; green for working and for a routine | Decision 22's colours on the layer's station states. Blue is every state that ends only when a person decides; a starved or blocked machine is PackML's suspended, which needs attention and no repair |
| 61 | Where several stations run one machine, such as the tanker bay's four unloading routes, the lamp is the worst of theirs in the order red, blue, a maintenance warning, running, waiting. A route at work outranks one that only waits | Decision 22's order, with one change for a machine with several routes: a bay with one tanker unloading and three waiting for room is at work, and amber would send a reader looking for trouble that is not there. The data sheet names each route's own state |
| 62 | A machine's lamp stays green in the gap between two units: for three of its cycles, and a minute at most, after a cycle ends with nothing to take or no room. A phase has such a gap, of three of its steps, only when it takes counted units, as the palletiser's layers take cases. A vessel waiting for a charge says so at once, and so does a machine that has not run yet or comes back from a stop with nothing to work on | A filler at 120 bottles a minute is starved for an instant between bottles, and a palletiser between cases; a lamp that turned amber each time could not be read. The gap is counted from the end of a cycle, so it never hides a machine that is really waiting. Three cycles and a minute are *estimates* |
| 63 | A tank's lamp is green in service and amber when a station waits for more than it holds, and its name says who waits ("low: P-361 feed to the filler waits for it"). A conveyor's is green while something moves onto it or off it, amber when it is full, and dark while it stands still. The control system, which the simulation does not run as a machine, is dark and says "not simulated" | A tank has no running state of its own; what a reader needs from it is whether anything waits on it. A full conveyor is what backs a line up, so it asks for attention. A dark lamp is the honest reading for what is not simulated: its data sheet says the simulation itself does the control system's work |
| 64 | The drawing writes no state words. A symbol is grey with one lit lamp. Its outline takes colour only for red and blue, each with a badge, and amber for a maintenance warning, and is dashed while the machine waits for material or room. The state in words is in the symbol's name for a screen reader, on hover, and in its data sheet. The legend under the drawing says what the lamps, the dashed outline, the two fills and a dashed line mean | ISA-101's grey at rest, and 63 state words would be the densest thing on the drawing. Colour is never the only cue: the lamp's place in the stack, the badge's shape, the dashed outline and the words carry it too |
| 65 | A vessel that makes a batch (the reactor, the mixer and the brine dissolver) carries its batch and phase by its tag ("Batch 1, phase 4 of 10", "Add SLES paste"), and a strip under the drawing follows the reactor, the mixer, the transfer and the clean-in-place programme: the phase, how far the batch is, and what it waits for. Between batches a card says why the vessel stands and which batch it made last | The batch is what a batch plant is about, so it is on Level 1 where the vessel is. The strip holds what does not fit under a symbol, and is the start of option D's batch tab |
| 66 | A vessel shows all the material its own batch has taken as its level while the batch is under way. What another station is pumping into a tank, or has pumped and quality has not released, shows lighter and dashed above the level, less what that station sends down its side routes | The mixer fills as it is charged, as a real vessel does, though the layer puts the batch into the buffer only when the cycle ends. The 9,960 kg waiting for release in the holding tanks are in the tank and not yet the filler's to take; the 35 kg the transfer leaves in the filter bags and for cleaning never arrive |
| 67 | A line on the drawing moves while a station that takes or sends along it is at work. A station with phases moves an input line only in the phase that takes from it, and its outlet line in its last phase. The count at the end of the line is the pallets that have left for the warehouse | A line that moved for a whole 155 minute batch would say nothing; the SLES line moves while SLES is added. The layer makes a station's product at the end of its cycle, so its outlet is read as moving in the last phase. Finished units are no longer in any buffer, so the count is the simulation's own |
| 68 | The shift starts again from any seed a person types, a whole number from 1 to 999,999; anything else is refused in words and the shift keeps its seed. The screen opens on seed 7 | The same seed gives the same shift, so a person can replay a run or try another. Six digits is room enough and short enough to read aloud; the upper end is the screen's own choice |
| 69 | The plant opens on its process flow, with the station map one click away behind "Station map" | The process flow answers where the plant is and where it is in trouble; the station map still shows what waits between stations and reaches every station's panel directly, and the car plant, which has no process flow drawing, keeps it as its only drawing |
| 70 | The drawing is 960 by 580 units, so it fits a 1,440 by 900 window with its legend, without scrolling; the batches are under it and the shift figures beside it. Narrower than 760 px it scrolls sideways instead of shrinking. The seed field's hint is not drawn in windows from 1,160 to 1,319 px wide | Below about 760 px the tags are too small to read, and a drawing that reflowed would no longer show how the machines connect. In that band the hint alone would push the clock onto a toolbar row of its own |
| 71 | The plant is reached from the app's start screen by the "Plant simulation" link in the workspace header, which opens the first plant, and then by the list of plants in the plant screen's header; `?workspace=plant&plant=dish-soap` opens it directly | The layer's way in for every plant. One link in the workspace header stays one link however many plants there are, and the list in the plant screen names each plant and marks the open one |
| 72 | One data sheet may stand for several machines on the drawing, as P-101 to P-502 does for fifteen pumps, P-101A to D among them since decision 124. Opened from one of them, the sheet says which, lists that machine's station first, and shows only that machine's light, state and batch | A reader who clicks P-322 wants P-322. The sheet's nine parts are the same for the fifteen pumps, so they are written once |
| 73 | Each packaging machine is drawn as the machine it is: a hopper over a sorting disc for the unscrambler, air jets for the rinser, a label roll for the labeller and the pallet labeller, a print head for the coder, a scale for the checkweigher, a camera for vision, an open, a packed and a sealed case for the erector, the packer and the sealer, and a turntable for the wrapper. The filler and the capper keep the rotary shape and the palletiser the robot. The layer names the ten new shapes for what is drawn (`hopper`, `jets`, `reel`, `printer`, `scale`, `camera`, `case-open`, `case-packed`, `case-sealed`, `turntable`) and keeps the plain box for a machine no shape fits | A data sheet opens with a drawing of its machine, and a box enlarged shows none. Shapes named for the picture keep soap names out of the layer, so another plant can draw its own labeller or scale with them. The two labellers share a shape because both put on a label from a roll. Each mark keeps clear of the box's top right corner, where the stack light stands |
| 74 | What typing a seed brings up, the button that restarts from it or the words that refuse it, hangs under the seed field over the page. The hint stays in the toolbar | In the toolbar's row they pushed the field and the clock onto a second row while a person typed, and the legend off a 900 px screen (decision 70). Hung under the field, they move nothing; they cover a few words of the page only while a seed is typed or stands refused |
| 75 | The failure the engine runs is generated from the data sheet (`failures.ts`), by the kind of failure a line's name matches; nothing about a failure is typed twice | The sheet a person opens and the failure they watch are then one list, and a sheet that changes changes the simulation. What a sheet does not give, a life, a repair time and a spare part, is set once per kind and called an estimate |
| 76 | A sheet line with numeric levels is a reading that trends; a jam, misfeed, break or miscount is a stop an operator clears; every other line happens at random at its kind's mean time between failures | A level is what a condition reading is watched against; a line without one gives nothing to trend |
| 77 | A reading may fall toward trouble (`falls`), and the meter draws and says it so | The capper's torque, the gripper's vacuum and the membrane's flow are lost, not gained |
| 78 | A level a sheet gives as a band is read on the side its failure moves to | One reading has one direction in the layer; the failure a sheet's line names moves one way |
| 79 | A reading whose sheet gives no trip never stops its machine: it warns, alarms and asks for work | The sheet is the limit's only source, and inventing a trip would stop machines the design lets run |
| 80 | A tank's or a conveyor's sheet becomes a piece of equipment on the station that draws from it; a station's sheet gives each line to the equipment sharing most words with it; a sheet shared by several stations gives each line to the stations it names, or to all; a sheet for two instruments gives each line to the instrument it names, short words such as pH counted | Each failure then stops, and is repaired at, the station a person would walk to. Seen on screen before the last rule: the pH probe offered "viscometer drift" |
| 81 | A machine's wear at the start of the shift is fixed by its name, and seven readings and two planned tasks are set close to a level ([The shift's wear](#the-shifts-wear)) | Every run is the same plant, and one shift shows a warning, an alarm, a repair, a calibration and a part running out. At a life's pace a shift would show nothing |
| 82 | A part a repair renews wears at its life's pace from then on | The feed pump's new bearing must not reach its warning again twenty minutes later |
| 83 | Planned work that falls due raises a work order and an amber lamp, and no alarm | An alarm asks an operator to act now (ISA-18.2); a task that is due asks maintenance to plan |
| 84 | Work that can wait gets a technician 90 minutes after it is asked for; urgent work, a stopped machine or a reading past its alarm level, at once and first | A planner fits waiting work into the day; 90 minutes is an estimate that keeps both kinds visible in one shift |
| 85 | A repair that renews a part closes the other open order for that part, and its queued dispatch with it | Seen in the shift: the capper's planned insert change and its torque warning asked for the same inserts |
| 86 | Only a technician's tasks with an interval in running hours or cycles run as planned work | Run-hour and cycle counters are how a machine asks for its planned maintenance; a task by the calendar never falls due in a shift |
| 87 | A high or critical alarm is never shelved, and a shelf lasts two hours at most | Shelving is for nuisance alarms; the limits are the plant's own choice within ISA-18.2's rule that a shelved alarm has a reason and returns |
| 88 | A drive tripped by a disturbance reads "tripped, waiting for a restart", red, and an operator restarts it; no work order is raised | Nothing is broken, so there is nothing to repair; the time counts as a minor stop |
| 89 | The electrical supply and the control system run as four disturbances, not as stations | Neither makes anything; what a plant sees of them is which machines stop |
| 90 | The laboratory's modes, the UPS battery, the historian disk, the frozen screen, and the lines that point at another sheet do not run | The laboratory and the controller are not simulated as machines; a line that points at the pump sheet would run twice |
| 91 | Availability's line-down time is read at the station that makes the piece the plant sells, the filler, and waiting for a part is counted from the technician's arrival | The palletiser, the line's last station, works only once a pallet, so it would read as down between pallets; before the technician arrives the time is waiting for a technician |
| 92 | The recipe's timing is tested on the plant with its failures taken out | The plan is the recipe's; what failures cost is tested apart, in `failures.test.ts` |
| 93 | Waiting for the cleaned mixer counts as cleaning, and starved and blocked time is said in a sentence apart from the stop bars | The mixer stands for its clean-in-place, which downtime by cause counts as cleaning; a station that waits has nothing wrong with it, and its hours would dwarf every real stop |
| 94 | A technician on a job sees the offer to take another order greyed out, naming the job that holds them; an order a person called for says who called; a closed order no longer says it is due now; the alarm list counts what it calls not acknowledged; a planned task's share used is rounded down | Each was seen wrong while walking the screen: an offer that was then refused, a call that read "Planned from a warning", a finished order that read "due now", a tab that counted shelved alarms, and a task at 99.98% that read 100% before it was due |
| 95 | A held batch is released only after quality has sampled it, the laboratory has had its 45 minutes and quality has entered the results; a release of a failing batch is refused | The design makes the test the gate to the filler; 45 minutes is an estimate for the laboratory's time |
| 96 | A batch's true values are drawn from a stream of their own, from the seed and the batch number, and the laboratory reads them with an error of a tenth of the spread between batches (reported as decision 123 says) | The main stream and every seed's shift stay as they were, so earlier tests and counts do not move |
| 97 | Six checks (viscosity, pH, active matter, salt, colour, microbes) with the limits of the specification and a mean and spread within them. Each check names its own correction for each side: viscosity and salt too low take brine and too high take water, pH too high takes citric acid solution, active matter too high takes water, colour too weak takes dye solution; any other failure, such as pH too low, active matter too low or a microbial count, is rejected | A correction can bring a measured property back only in the direction it works; a microbial failure cannot be corrected in the tank. The quantities of each correction are estimates |
| 98 | A rework stirs the corrections its failed results call for (40 kg of brine or water, 10 kg of citric acid solution, 5 kg of dye solution) from their tanks into the held batch, puts each correction's lot on the batch's record, and samples it again; after two rounds, or when a tank lacks the correction, the batch is rejected; a rejected batch goes to an off-specification ledger buffer that holds its mass, so the balance still closes and the batch is not counted as lost | Mass is conserved; the quantities and the two rounds are estimates. A rework or reject with no reason gets the failed results as its reason |
| 99 | The fill weight chart takes a subgroup of five bottles every five minutes, its limits rest on a fixed spread of 1.7 g, the mean drifts by 0.5 g an hour until the operator adjusts the process, and the Western Electric rules read it | Shewhart's chart with the usual rules; a rule can break on a centred mean now and then, and the operator's check then says the signal was false |
| 100 | A unit carries the lots it was made from, a bottle the lot of its soap, and the stock the shift starts with is lot 0000, made the day before | A trace of the opening stock has to stop somewhere that is true: it was made before the shift |
| 101 | A bottle's code is the lot number, the production date and a best-before date 36 months on, such as `L0002 2027-01-04 BB 2030-01-04` | The design's code (batch number, line, best-before date and the minute of filling, line 1020) is not built: the layer's coder prints a lot, a day and a best-before day, with no line and no minute; the shelf life is an estimate |
| 102 | An emergency stop stops a zone of stations at once; reset is zone-wide, a restart is each station's and nothing starts by itself; an administrator may press neither | IEC 60204-1: a reset must not restart; the zones follow the design's cells |
| 103 | Levels and temperatures are read every 60 seconds; a level warns at 90 % of the brim and trips at 95 %, the reactor warns at 35 °C and trips at 40 °C | The design's high and high-high limits; the sampling period is an estimate that sees every trip in a drill |
| 104 | A restart after a trip is refused while the reading is still above its high level; after the reactor's trip the supervisor approves the restart and then an operator restarts | A restart into a still-high reading would trip again; the design gives the neutralisation reactor's restart to the supervisor's approval |
| 105 | A person at the screen must put on the protective equipment of a hazardous station before locking out, finding the cause, repairing, clearing a jam, cleaning a spill or taking a sample; a simulated person dresses by themselves and the log says so | The equipment is the design's; people the simulation plays should not stall on a step they would never skip |
| 106 | A repair in a vessel or hot work needs a permit that maintenance asks for and a supervisor, not the person who asked, signs; the lockout is refused without it and the restart is refused while it is open | The design's confined space and hot work permits; the 120 and 90 minutes are estimates |
| 107 | A bypass of a cell's interlocks is asked for with a reason by an operator, team leader or technician, goes through the permit flow so a supervisor signs it, lasts 30 minutes at most and keeps an alarm up while it lasts; a guard opened under it does not stop the machine, and the stop latches if the bypass ends with the guard open | A bypass must be signed, bounded and never left in place |
| 108 | A spill drill puts 200 kg of a tank into its bund; cleaning it up, in protective equipment, pumps the bund to the equalisation tank, so the balance still closes | The drill's quantity is an estimate; the bund is an off-balance buffer the cleaning empties |
| 109 | A run that waits for a person stops when the laboratory's results are in, and the first batch of the journey's seed fails its colour, is reworked with 5 kg of dye solution and is released at the second sample | The enter-results step is offered only once it is due, so the run has a moment to stop at; the seed's draw gives the journey a rework to show |
| 110 | The overview is a third view beside the process flow and the station map, and takes the place of the drawing and of the shift figures beside it while it is open | It is the supervisor's Level 1 page of the chosen layout: one page read from the top at handover. Beside the drawing it would need a second screen; as a tab it would hide behind the panel a person has open |
| 111 | Only the shift supervisor and the plant engineer are offered the overview | Least privilege: the other roles work one station or one batch and already have the panels for it. The administrator, who runs no machine, has no use for the shift's figures. The plant overview the operator's row of [People in the loop](#people-in-the-loop) names is the process flow drawing, which every role on the floor has |
| 112 | The overview counts output in bottles made at the filler against the plan by now, 1,296 bottles for every pallet the takt asks for, and keeps pallets shipped and OEE beside it | The bottle is what the plant sells, and a count in pallets hides most of a shift's work until a pallet is wrapped. OEE stays in pallets because the layer's figures read the end of the line (decision 55) |
| 113 | Three meters beside electricity: mains water taken, water sent to the sewer and natural gas, each also for a tonne shipped | They are what the plant buys and discharges. Per tonne shipped is the usual way a plant compares shifts; early in a shift it reads high, since the batch in the mixer has taken its water and shipped nothing |
| 114 | The Handover card lists what is left open and the latest of the log; the incoming supervisor's acceptance is not built | An acceptance belongs to the incoming shift, which the simulation of one shift does not have. The list is what the acceptance would be given on, so it is useful without it |
| 115 | The whole workflow is a gate journey of its own, `soap-plant`, with the steps `plant.machines`, `plant.runs`, `plant.signals`, `plant.repair`, `plant.soap-quality`, `plant.safety`, `plant.roles` and `plant.overview`; the closer look that restarts the shift between its parts is now the journey `soap-plant-shift`, with its step ids unchanged | A gate job must stay under 70% of its limit and a limit is not raised to make room, so twenty-four steps do not fit one job. The batch step is not `plant.quality` because that id is the car plant's inspection step, and the gate refuses an id used twice |
| 116 | The screen opens with the layer's guide strip (what the view is for, what is going on, the next step) in place of the plant's "How this works" note, and the strip's region is named Guide | The strip is the layer's frame for every plant and says the same three things in a fixed place. Its region was named Overview, which a person using a screen reader could not tell from the plant overview, so the strip took the other name and the overview kept the one the requirement gives it |
| 117 | The alarm list stands beside the drawing for every role that has it and is no longer a tab; the overview's "Open the alarm list" scrolls to it | The layer's frame keeps alarms in view at all times, as ISA-18.2 asks of an operator's screen, and a list that is always there needs no tab |
| 118 | A planned stop that stands for want of its part counts as waiting for a part, and planned work is left out of the mean repair time, as work done on a warning already was | The downtime by cause is read to decide what to change: a missing part is the store's loss whatever the work was. A mean time to repair is about failures, and planned work would lower it without any repair getting faster |
| 119 | One rule marks a spare part low on every screen: at or under its reorder level | The maintenance panel marked only an empty shelf while the overview marked the reorder level, so the two disagreed about the same store. The reorder level is when the plant orders more, which is when a person should know |
| 120 | A hold put on a batch that quality has already released is ordinary held work, which a plain release lifts | The batch's tests are decided and cannot be asked for again, so treating the hold as a batch hold left it with no way off |
| 121 | The data sheets of the electrical supply and the control system say that their failures reach the plant as a voltage dip, a breaker trip, a network loss and a controller supply failure | They are no stations of their own, but the simulation does run those four disturbances, and a sheet that denied them contradicted the alarms a person sees |
| 122 | A jam or a disturbance's trip counts as a minor stop for its first 5 minutes only; the rest of its time counts as waiting for an operator | Minor stops are a minute or two and well under five minutes, and need no technician ([OEE.com][oee-losses]). Booking a jam left for hours wholly as a minor stop made the overview call the line's biggest loss a minor stop, when the loss was that nobody was there to clear it |
| 123 | The laboratory reports each test to a set number of decimal places, inside the ends of its scale, and the reported figure is judged | Results such as 923.155 mPa·s and a plate count of 23.731 or below none read as no laboratory writes them, and a result shown as 1,200 could fail on the digits it hid ([ASTM E29][astm-e29]) |
| 124 | Each material has an unloading pump and a drum pump of its own, P-101A to D and P-115A to D, lettered as the coupling switches ZS-101A to D are | One P-101 for LABSA and caustic would neutralise acid against caustic inside the pump, and one P-115 would carry dye into fragrance. The simulation already gave each material's route its own pump (decision 34), so the maintenance list showed four rows for one "P-115 drum pump", each with its own running hours |
| 125 | The supervisor, and only the supervisor, hands the shift over from the overview's Handover card, with an optional note; the handover is an entry in the shift log that sums up the output against plan, the OEE, the open work orders and alarms and each thing left open | The goal has the supervisor keep the shift log for handover, and the overview showed what to hand over with no way to hand it over. The entry is written from the same counts the overview shows, so the two cannot disagree. It is not offered as a next step, nor taken by the simulated crew, so a shift run without a person is unchanged; a second handover is a second entry, as a corrected handover is on paper |
| 126 | A station that trips on its own reading past its high-high limit counts as a trip on a process limit until its restart; a stop counts under its own cause while a repair asked for at the station still waits for its technician | A high-high trip waits for the process to come back and for the supervisor's approval, so booking it as a minor stop, and after five minutes as waiting for an operator, blamed the wrong person. A requested work order stops nothing until its technician arrives, so an emergency stop at a station with one waiting was booked as planned maintenance or as waiting for a technician |
| 127 | A work permit holds for the whole job: it cannot be closed while the repair goes on, and once it has run out, the zero-energy check, the search for the cause and the repair each wait for a new one, which the technician asks for and a supervisor signs | Only the lockout checked the permit, so work went on inside a vessel under a permit that had been closed mid-repair or had run out, which a permit-to-work system exists to prevent |
| 128 | A restart clears only the alarms whose condition it ends: the emergency stop, the guard stop, the trip and a cleared jam's; a bypass in force, a guard open under it and a spill in the bund stay on the list until the bypass ends, the guard closes or the spill is cleaned up | ISA-18.2 returns an alarm to normal when its condition ends, never by an unrelated action ([Yokogawa, implementing alarm management per ISA-18.2][yokogawa-alarms]). A restart had cleared every safety alarm at the station, so a bypass still in force and a spill still in the bund vanished from the list |
| 129 | OEE quality counts bottles: the bottles right first time over the bottles in the pallets shipped | Counting pallets let one faulty bottle spoil the 1,296 on its pallet, so a coder printing one bad code in fifty showed quality near zero while 98% of the bottles were good. Good count over total count is read in the unit the plant sells ([OEE.com][oee-calc]) |
| 130 | Each soap-plant video after the first is set up out of the film, with `cut`, by taking the earlier videos' steps again from 06:00: video 03 opens with the pump's warning acknowledged and its work order taken, and video 04 at 10:35 after the repair, the quality hold, the guard stop and the bypass with its alarm acknowledged. Video 02's call to maintenance on the mixer is not carried, and video 02 ends by saying so | The plant is seeded, so the same steps reach the same shift, and each video can be filmed and checked on its own. Carried, the call would add a work order to the shift that videos 03 and 04 read out, so a viewer is told it is left aside |
| 131 | The videos' words call the operator Inés Duarte "the operator" and never say her name; the screen still shows it | Kokoro reads "Inés" as letters. A role the viewer can see beside her name on screen reads naturally, where a misread name does not |
| 132 | The plant, shop, cell and repair levels show on the station map only; a work order picked on the shift timeline opens the station map at the repair level | The levels name shops, cells and stations, which the station map draws and the process flow does not: the process flow draws machines, so a shop or cell level has nothing to mark on it |
| 133 | This plant's branch is rebased onto the main branch, replacing the earlier merge of the main branch's changes | The merge kept the commits that other work built on, but the finishing step asked for a branch rebased onto the latest main branch, with no merge commits. The rebased branch holds the same files as merging the main branch would, and the main branch's later repair level, shift timeline and waiting words were put back where the plant's own earlier commits had replaced them |

## Sources

Formulation and process:

- [Clariant, US6897187B2, light duty liquid cleaners, example I][us6897187]
- [Procter & Gamble, US11884898B2, liquid hand dishwashing composition][us11884898]
- [US11160741B2, salt curves of surfactant blends][us11160741]
- [US4153625A, neutralisation process for sulfonic acids][us4153625]
- [ARS 1465:2018 draft, liquid detergents for hand dishwashing][ars1465]
- [Moeve (Cepsa), DetenLAS 320 technical data sheet][labsa]
- [BASF, Texapon N 70 technical information][texapon]
- [Texapon N 70 specification, third-party copy][texapon-spec]
- [Stepan, STEOL CS-270 C][steol]
- [Silverson, dilution of high-active surfactants][silverson-sles]
- [Rheology Lab, ahead of the salt curve][saltcurve]
- [NOAA CAMEO Chemicals, sodium hydroxide solution][cameo-naoh]
- [NOAA CAMEO Chemicals, dodecylbenzenesulfonic acid][cameo-labsa]
- [LibreTexts, enthalpy change of neutralisation][neutralisation-heat]
- [ITT Bran+Luebbe, AutoBlend continuous production of liquid detergent][autoblend]
- [Process Technology Online, change-over advisable][batchshare]
- [ISA-88.00.01-2010, batch control part 1: models and terminology][isa88]
- [Wikipedia, ISA-88][isa88-wiki]
- [GEA, dishwashing detergent plants][gea-dish]
- [Lab Manager, USP Purified Water][usp-water]
- [CPTC Labs, production water for cosmetics][cptc-water]
- [Tractian, clean-in-place][tractian-cip]
- [ABB, conductivity measurement in CIP][abb-cip]

Machines and their makers' data:

- [Silverson, batch mixers technical information][silverson-batch]
- [Chemical Engineering, backwash tuning for sand filtration][mmf-backwash]
- [Chemical Processing, sodium softening][softening]
- [Solenis, troubleshooting softener capacity][softener]
- [Water Technology, membrane cleaning and normalisation of reverse osmosis][ro-cleaning]
- [University of New Hampshire, UV lamps and sleeves][uv-guide]
- [Sanitron S17A UV steriliser manual][uv-sanitron]
- [Wyckomar, UV monitor manual][uv-wyckomar]
- [Atlas Copco, ISO 8573-1 compressed air classes][iso8573]
- [Atlas Copco, compressor overheating][ac-overheat]
- [Ingersoll Rand, rotary screw compressor manual][ir-manual]
- [Trane CVGF chiller, standard protections][trane]
- [CDC, Legionella in cooling towers][cdc-legionella]
- [Paul Mueller, plate heat exchanger maintenance][phe-mueller]
- [Alfa Laval, cleaning gasketed plate heat exchangers][phe-alfa]
- [BW Packaging, Hema QCARE weigh filler][hema]
- [UNITEC-D, labelling machine maintenance][unitec-label]
- [Videojet 1000 Line continuous inkjet][videojet]
- [Thermo Fisher, checkweigher performance][checkweigher]
- [Emerson, Micro Motion Smart Meter Verification][micromotion-smv]
- [OnRobot, VGP30 vacuum gripper datasheet][vgp30]
- [eBottles, application and removal torque][ebottles]
- [Enercon, application and removal torque][enercon]
- [Lantech, film breaks on stretch wrappers][lantech]
- [40 CFR 417.162, soap and detergent effluent limits][cfr417]
- [PG&E, drive trips on voltage sags][pge-vfd]
- [PG&E, power quality bulletin on SEMI F47][pge-sag]

Failure modes, limits and maintenance intervals:

- [Tetra Pak maintenance system, ISO 14224 failure modes][tetra-modes]
- [Tetra Pak maintenance system, failure mechanisms][tetra-mechanisms]
- [Selvik and Isaksen, ISO 14224 seminar][iso14224-seminar]
- [Reliamag, asset hierarchy in a maintenance system][iso14224-hierarchy]
- [Europump, guidelines on pump vibration][europump]
- [Vibromera, ISO 20816-3 zones][vibromera]
- [TECO-Westinghouse, RTD alarm and trip settings][teco]
- [Reliamag, pump reliability and MTBF statistics][pump-mtbf]
- [Texas A&M Turbomachinery Laboratory, API 682 tutorial][api682]
- [ANSI/HI 9.6.1-2017, NPSH margin][hi961]
- [Schneider Electric, TeSys overload relays][tesys]
- [Siemens Flender B3..E gear unit manual][flender]
- [EC&M, motor bearing relubrication][regrease]
- [OIML R76-1, non-automatic weighing instruments][oiml-r76]
- [Beall, control valve performance, AIChE][stiction]
- [Yokogawa, pH troubleshooting][ph-yokogawa]
- [Rosedale, when to replace a filter bag][rosedale]
- [Schroeder, liquid bag elements][schroeder]
- [Pall, Poly-Fine II cartridges][pall]
- [INL, motor-driven pumps component performance][inl-pumps]
- [Reliamag, large motor reliability studies][motor-mtbf]
- [Wikipedia, sodium hydroxide][naoh-wiki]
- [HSE, reaction control measures][hse-reaction]
- [PROCESS Worldwide, API 2350 overfill protection][api2350]
- [OSHA 29 CFR 1910.147, lockout/tagout][osha-loto]
- [ISEA, emergency eyewash and shower equipment][eyewash]

Downtime, OEE, stack lights and alarms:

- [OEE.com, calculating OEE][oee-calc]
- [OEE.com, six big losses][oee-losses]
- [OEE.com, world-class OEE][oee-world]
- [OPC UA PackML, state machine][packml-states]
- [Beckhoff, PackML overview][packml-beckhoff]
- [OPC 30050 PackML, PackTags][packtags]
- [Wikipedia, stack light][stack-light]
- [ICONICS, alarm state transition diagram][iconics-states]
- [Siemens, setting a new standard in alarm management (2010)][siemens-2010]
- [Siemens, alarm management white paper (2021)][siemens-2021]
- [OPC UA Part 9, alarms and conditions][opc-alarms]
- [exida, the alarm shelving ebook][exida-shelving]
- [IChemE Safety Centre, lead metrics for alarm rationalisation][icheme-alarms]
- [Yokogawa, implementing alarm management per ISA-18.2][yokogawa-alarms]
- [ISA, the high-performance HMI][isa-hphmi]
- [Ignition, high-performance HMI techniques][ignition-hphmi]

Quality, labelling and fill quantity:

- [DIN, EN ISO 22716 table of contents][iso22716]
- [Umbrex, ISO 17516 microbiological limits][iso17516]
- [ASTM E29, significant digits in test data and conformance with specifications][astm-e29]
- [Microchem Laboratory, ISO 11930 acceptance criteria][iso11930]
- [CPSC, Fabuloso multi-purpose cleaner recall][recall-fabuloso]
- [CPSC, The Laundress detergent and household cleaner recall][recall-laundress]
- [CPSC, Dr. Brown's bottle and dish soap recall][recall-drbrowns]
- [CPSC, Woolite Delicates recall][recall-woolite]
- [PCI Magazine, plant hygiene][hygiene]
- [Directive 76/211/EEC annexes, UK legislation copy][eec76-211]
- [Directive 76/211/EEC, EUR-Lex][eec76-211-eurlex]
- [GOV.UK, packaged goods weights and measures][packers-rules]
- [NIST Handbook 133 appendix][hb133]
- [NIST/SEMATECH, Shewhart X-bar and R charts][nist-xbar]
- [NIST/SEMATECH, what are control charts, run rules][nist-rules]
- [SAS, tests for special causes (Nelson)][nelson]
- [Regulation (EC) 648/2004 on detergents][reg648]
- [Regulation (EU) 2026/405 on detergents][reg2026]

Safety:

- [ITW Reagents, sodium hydroxide 50% safety data sheet][sds-naoh]
- [Ittehad Chemicals, LABSA safety data sheet][sds-labsa]
- [Redox, SLES safety data sheet][sds-sles]
- [Sigma-Aldrich, citric acid safety data sheet][sds-citric]
- [Sigma-Aldrich, sodium chloride safety data sheet][sds-nacl]
- [Thor, ACTICIDE MBS safety data sheet][sds-preservative]
- [Scent Memory, lemon crème fragrance oil safety data sheet][sds-fragrance]
- [IEC 61511-1:2003, Indian standard copy][iec61511]
- [Directive 2006/42/EC on machinery][mach-directive]
- [Lenze, stop categories][stop-cats]
- [Machinebuilding.net, EN ISO 14119][iso14119]
- [OSHA 29 CFR 1910.146, permit-required confined spaces][osha-confined]
- [OSHA 29 CFR 1910.252, welding, cutting and brazing][osha-hotwork]
- [Bonneville Power Administration, NFPA 51B hot work permit][nfpa51b]
- [HSE, secondary containment][hse-bunds]
- [GOV.UK, storing oil at a home or business][gov-oil]

People, access and handover:

- [NIST SP 800-53 Rev. 5][nist-800-53]
- [NIST SP 800-82 Rev. 3][nist-800-82]
- [HSE, shift handover][hse-handover]
- [CCPS Process Safety Beacon, shift handover][ccps-handover]

Plant screens and maintenance tools:

- [ISA, Modern DCS graphics: Level 1 overview displays][isa-level1]
- [Ignition, moving analog indicator][ignition-mai]
- [Ignition, Perspective alarm status table][ignition-alarms]
- [Inductive Automation, price list][ignition-price]
- [AVEVA, InTouch HMI data sheet][aveva-datasheet]
- [AVEVA, InTouch HMI pricing][aveva-price]
- [Siemens, WinCC Unified plant overview][wincc-overview]
- [Siemens, Performance Insight][siemens-pi]
- [MaintainX, view and filter work orders][maintainx-wo]
- [MaintainX, condition-based maintenance][maintainx-cbm]
- [MaintainX, lockout/tagout procedure][maintainx-loto]
- [MaintainX, pricing][maintainx-price]
- [Fiix, work orders][fiix-wo]
- [Fiix, pricing][fiix-price]
- [Atlas CMMS][atlas-cmms]
- [Atlas CMMS source][atlas-gh]
- [FUXA][fuxa]
- [Rapid SCADA][rapidscada]
- [Vorne XL][vorne]
- [Evocon, OEE software][evocon]
- [Evocon, pricing][evocon-price]

[us6897187]: https://patents.google.com/patent/US6897187B2/en
[us11884898]: https://patents.google.com/patent/US11884898B2/en
[us11160741]: https://patents.google.com/patent/US11160741B2/en
[us4153625]: https://patents.google.com/patent/US4153625A/en
[ars1465]: https://members.wto.org/crnattachments/2018/TBT/RWA/18_2056_00_e.pdf
[labsa]: https://chemicals.moeveglobal.com/stfls/chemicals/Ficheros/DetLAS_320_Cepsa_(Eng)_2019.pdf
[texapon]: https://promo.basf.com/campaign/Projetos/CaringForYou/Documentos/Geral/Texapon%C2%AE%20N%2070.pdf
[texapon-spec]: https://www.slideshare.net/slideshow/texaponn70specificationpdf/252553355
[steol]: https://www.knowde.com/stores/stepan-company/products/steol-cs-270-c
[silverson-sles]: https://www.silverson.com/us/resource-library/application-reports/dilution-of-high-active-surfactants/
[saltcurve]: https://www.rheologylab.com/ahead-of-the-salt-curve-unleashing-surfactant-rheology/
[cameo-naoh]: https://cameochemicals.noaa.gov/report?key=CH1499
[cameo-labsa]: https://cameochemicals.noaa.gov/chemical/3336
[neutralisation-heat]: https://chem.libretexts.org/Bookshelves/Physical_and_Theoretical_Chemistry_Textbook_Maps/Supplemental_Modules_(Physical_and_Theoretical_Chemistry)/Thermodynamics/Energies_and_Potentials/Enthalpy/Enthalpy_Change_of_Neutralization
[autoblend]: https://www.ittflowtechnologies.com/assets/pdf/bran-luebbe-1622-us-continuous-production-of-liquid-detergent.pdf
[batchshare]: https://process-technology-online.com/plant-processing/change-over-advisable/
[isa88]: https://www.isa.org/standard/isa-88-00-01
[isa88-wiki]: https://en.wikipedia.org/wiki/ISA-88
[gea-dish]: https://www.gea.com/en/home-personal-care/home-care/dishwashing
[usp-water]: https://www.labmanager.com/pharmaceutical-grade-water-meeting-usp-purified-water-and-wfi-standards-in-the-lab-35260
[cptc-water]: https://cptclabs.com/?p=3822
[tractian-cip]: https://tractian.com/en/glossary/clean-in-place-cip
[abb-cip]: https://library.e.abb.com/public/96a860fcfa48bb14c12569580054601a/AG_CIP.pdf
[silverson-batch]: https://silverson.com/images/uploads/products/Silverson-Batch-Mixer-Technical-Info.pdf
[mmf-backwash]: https://chemengonline.com/backwash-tuning-for-reliable-sand-filtration
[softening]: https://www.chemicalprocessing.com/utilities-energy/water-steam/article/55380508/sodium-softening-the-workhorse-of-industrial-boiler-makeup-water-treatment
[softener]: https://www.solenis.com/en/resources/blog/troubleshooting-water-softener-capacity-problems/
[ro-cleaning]: https://www.watertechonline.com/home/article/14171304/membrane-cleaning-fundamentals-cleaning-criteria-and-normalization-of-reverse-osmosis-systems
[uv-guide]: https://www.unh.edu/wttac/WTTAC_Water_Tech_Guide_Vol2/uv_lampnsleeve.html
[uv-sanitron]: https://www.manualslib.com/manual/1162453/Sanitron-S17a.html?page=8
[uv-wyckomar]: https://cdn.shopify.com/s/files/1/0808/5553/1840/files/Wyckomar_UVMonitorManual-V3.pdf
[iso8573]: https://www.atlascopco.com/en-pk/compressors/air-compressor-blog/understanding-iso-classes-for-compressed-air-quality
[ac-overheat]: https://www.atlascopco.com/en-uk/compressors/air-compressor-blog/compressor-overheating
[ir-manual]: https://marine.manualsonline.com/manuals/mfg/ingersollrand/80445364.html?p=35
[trane]: https://www.manualslib.com/manual/181063/Trane-Cvgf.html?page=16
[cdc-legionella]: https://www.cdc.gov/control-legionella/php/toolkit/cooling-towers-module.html
[phe-mueller]: https://www.paulmueller.com/academy/good-maintenance-habits-for-plate-heat-exchangers
[phe-alfa]: https://www.alfalaval.com/en-us/microsites/gasketed-plate-heat-exchangers/service/cleaning/
[hema]: https://www.bwpackaging.com/products/rigid-filling/fillers-liquid-viscous/hema-qcare
[micromotion-smv]: https://www.emerson.com/en-us/automation/brands/micro-motion/smart-meter-verification
[vgp30]: https://onrobot.com/storage/datasheets/vgp30/datasheet_vgp30_v1.5_en.pdf
[unitec-label]: https://www.unitecd.com/en/precision-maintenance-guide-labeling-machine-sensor-adjustment-peeling-edge-optimization-and-adhesive-roller-cleaning/
[videojet]: https://global.videojet.com/wp-content/uploads/dam/pdf/NA%20-%20English/Brochure/br-1000-line-us.pdf
[checkweigher]: https://www.thermofisher.com/blog/food/10-tips-for-top-checkweigher-performance/
[ebottles]: https://ebottles.com/blogs/articles/application-and-removal-torque-guidelines
[enercon]: https://www.enerconind.com/sealing/library-resource/understanding-application-removal-torque/
[lantech]: https://www.lantech.com/7-reasons-film-breaks-on-a-stretch-wrapper-and-why-you-should-care/
[cfr417]: https://www.law.cornell.edu/cfr/text/40/417.162
[pge-vfd]: https://PGE.com/assets/pge/docs/contact-us/report-an-issue/VFDSag_Impact_Mitigation.pdf
[pge-sag]: https://PGE.com/assets/pge/docs/contact-us/report-an-issue/Power_Quality_Bulletin_Issue3.pdf
[tetra-modes]: https://maintenance.tetrapak.com/service/tpms/help/b-features/ampc/maintenance-plan-development/failure-analysis-configuration/failure-modes/failure-modes.html
[tetra-mechanisms]: https://maintenance.tetrapak.com/service/tpms/help/b-features/ampc/maintenance-plan-development/failure-analysis-configuration/failure-mechanisms/failure-mechanisms.html
[iso14224-seminar]: https://standard.no/globalassets/fagomrader-sektorer/petroleum/stavanger/1350-2016-04-26-iso-seminar-iso-14224-presentation-by-selvik-and-isaksen.pdf
[iso14224-hierarchy]: https://reliamag.com/guides/how-to-build-asset-hierarchy-cmms/
[europump]: https://www.europump.net/files/Publications/Guides/Guidelines%200n%20Pump%20Vibration%20First%20edition%20Final%20July%202013.pdf
[vibromera]: https://vibromera.eu/glossary/iso-20816-3
[teco]: https://www.tecowestinghouse.com/Stock_Motor_PDF/RTD_Alarm_Trip_Settings.pdf
[pump-mtbf]: https://reliamag.com/topics/guides/pump-reliability-mtbf-statistics
[api682]: https://turbolab.tamu.edu/wp-content/uploads/2018/08/Tutorial_10.pdf
[hi961]: https://law.resource.org/pub/us/cfr/ibr/inc/ansi/ansi.hi.9.6.1.2017.pdf
[tesys]: https://images.kempstoncontrols.com/page_assets/manu_landing/schneider/TeSys%20Overload%20Relays.pdf
[flender]: https://manualslib.com/manual/1621116/Siemens-Flender-B3-E-Series.html?page=87
[regrease]: https://www.ecmweb.com/maintenance-repair-operations/motors/article/21269810/best-practices-for-electric-motor-bearing-relubrication
[oiml-r76]: https://www.oiml.org/en/files/pdf_r/r076-1-e06.pdf
[stiction]: https://www.aiche.org/sites/default/files/community/291721/aiche-community-site-page/3556681/2243sptcbeall.pdf
[ph-yokogawa]: https://www.yokogawa.com/us/library/resources/media-publications/succeed-at-ph-troubleshooting/
[rosedale]: https://www.rosedaleproducts.com/when-to-replace-a-filter-bag-i-56.html
[schroeder]: https://catalog.schroederindustries.com/Asset/PPM_catalogPgs_F.pdf
[pall]: https://www.pall.com/content/dam/pall/chemicals-polymers/literature-library/non-gated/PolyFineII.pdf
[inl-pumps]: https://nrcoe.inl.gov/publicdocs/CompPerf/mdp-2011.pdf
[motor-mtbf]: https://reliamag.com/articles/large-motor-reliability-studies/
[naoh-wiki]: https://en.wikipedia.org/wiki/Sodium_hydroxide
[hse-reaction]: https://www.hse.gov.uk/comah/sragtech/techmeasreaction.htm
[api2350]: https://www.process-worldwide.com/reducing-the-risk-of-overfillswhat-you-should-consider-now-a-f3e6e57af890592a3bee703829163984/
[osha-loto]: https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.147
[eyewash]: https://safetyequipment.org/emergency-eyewash-shower-equipment/
[oee-calc]: https://www.oee.com/calculating-oee/
[oee-losses]: https://www.oee.com/oee-six-big-losses/
[oee-world]: https://www.oee.com/world-class-oee/
[packml-states]: https://reference.opcfoundation.org/v104/PackML/v100/docs/6.3.8
[packml-beckhoff]: https://beckhoff-usa-community.github.io/SPT-Libraries/Getting_Started/PackML%20Overview.html
[packtags]: https://reference.opcfoundation.org/specs/OPC-30050/6.3.4
[stack-light]: https://en.wikipedia.org/wiki/Stack_light
[iconics-states]: https://documentation.iconics.com/v10.97.3/Content/Alarming/Alarm%20Server/Alarm%20References/alarm-state-transition-diagram.htm
[siemens-2010]: https://cache.industry.siemens.com/dl/files/836/109772836/att_1002094/v1/WP_Alarm_Management_ISA_18.pdf
[siemens-2021]: https://assets.new.siemens.com/siemens/assets/api/uuid:234f1026-298f-49dc-8961-0c5223c38588/white-paper-alarm-management-2021-final.pdf
[opc-alarms]: https://reference.opcfoundation.org/Core/Part9/4.8
[exida-shelving]: https://www.exida.com/Resources/Whitepapers/the-alarm-shelving-ebook
[icheme-alarms]: https://www.icheme.org/media/17392/lc-0151_21-lead-process-safety-metrics-alarm-rationalisation-final.pdf
[yokogawa-alarms]: https://www.yokogawa.com/in/library/resources/media-publications/implementing-alarm-management-per-the-ansi-isa-182-standard-control-engineering/
[isa-hphmi]: https://www.isa.org/web/acom/article/the-high-performance-hmi
[ignition-hphmi]: https://docs.inductiveautomation.com/docs/8.3/ignition-modules/vision/common-tasks-in-vision/high-performance-hmitechniques
[iso22716]: https://www.din.de/de/mitwirken/normenausschuesse/nal/veroeffentlichungen/wdc-beuth:din21:105014072/toc-1402077/download
[iso17516]: https://umbrex.com/resources/frameworks/cosmetics-personal-care-frameworks/iso-17516-cosmetic-microbiological-limits/
[astm-e29]: https://store.astm.org/e0029-13r19.html
[iso11930]: https://microchemlab.com/information/iso-11930-acceptance-criteria/
[recall-fabuloso]: https://www.cpsc.gov/Recalls/2023/Colgate-Palmolive-Recalls-Fabuloso-Multi-Purpose-Cleaners-Due-to-Risk-of-Exposure-to-Bacteria
[recall-laundress]: https://www.cpsc.gov/Recalls/2023/The-Laundress-Recalls-Laundry-Detergent-and-Household-Cleaning-Products-Due-to-Risk-of-Exposure-to-Bacteria
[recall-drbrowns]: https://www.cpsc.gov/Recalls/2017/Dr-Browns-Natural-Bottle-Dish-Soaps-Recalled-by-Handi-Craft-Company
[recall-woolite]: https://www.cpsc.gov/Recalls/2025/Woolite-Delicates-Detergent-Recalled-by-Reckitt-Due-to-Risk-of-Exposure-to-Bacteria-Sold-Exclusively-on-Amazon-com
[hygiene]: https://www.pcimag.com/articles/86257-plant-hygiene-a-vital-component-of-the-manufacturing-process
[eec76-211]: https://legislation.gov.uk/eudr/1976/211/annexes/data.htm?view=plain
[eec76-211-eurlex]: https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:31976L0211
[packers-rules]: https://www.gov.uk/guidance/packaged-goods-weights-and-measures-regulations
[hb133]: https://www.nist.gov/document/2026-hb-133-appendix
[nist-xbar]: https://itl.nist.gov/div898/handbook/pmc/section3/pmc321.htm
[nist-rules]: https://itl.nist.gov/div898/handbook/pmc/section3/pmc32.htm
[nelson]: https://support.sas.com/documentation/cdl/en/qcug/66857/HTML/default/qcug_shewhart_sect540.htm
[reg648]: https://eur-lex.europa.eu/eli/reg/2004/648/oj
[reg2026]: https://eur-lex.europa.eu/eli/reg/2026/405/oj/eng
[sds-naoh]: https://www.itwreagents.com/download_file/sds/141571/gb/sds_141571_en.pdf
[sds-labsa]: https://ittehadchemicals.com/wp-content/uploads/2026/02/MSDS-LABSA.pdf
[sds-sles]: https://redox.com/wp-content/sds/3414.pdf
[sds-citric]: https://gustavus.edu/chemistry/concertFiles/media/Citric_Acid_SDS.pdf
[sds-nacl]: https://isolab.ess.washington.edu/laboratory/safety/sds/sodium-chloride.pdf
[sds-preservative]: https://www.hommel-hercules.com/uploads/datenblaetter/42202100_SDB.pdf
[sds-fragrance]: https://cdn.shopify.com/s/files/1/0536/2194/8596/files/LEMON_CREME_SDS.pdf
[iec61511]: https://law.resource.org/pub/in/bis/S05/is.iec.61511.1.2003.pdf
[mach-directive]: https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32006L0042
[stop-cats]: https://www.lenze.com/en-de/go/akb/200502242/1
[iso14119]: https://machinebuilding.net/en-iso-141192013-the-standard-for-guard-interlocking-devices
[osha-confined]: https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.146
[osha-hotwork]: https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.252
[nfpa51b]: https://www.bpa.gov/-/media/Aep/customers-and-contractors/safety/hot-work-permit.pdf
[hse-bunds]: https://hse.gov.uk/comah/sragtech/techmeascontain.htm
[gov-oil]: https://www.gov.uk/storing-oil-at-a-home-or-business
[nist-800-53]: https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-53r5.pdf
[nist-800-82]: https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-82r3.pdf
[hse-handover]: https://www.hse.gov.uk/humanfactors/topics/shift-handover.htm
[ccps-handover]: https://aiche.org/sites/default/files/beacon-article/202409beaconenglish.pdf
[isa-level1]: https://www.isa.org/web/acom/article/modern-dcs-graphics-level-1-overview-displays
[ignition-mai]: https://docs.inductiveautomation.com/docs/7.9/appendix/components/display/moving-analog-indicator
[ignition-alarms]: https://docs.inductiveautomation.com/docs/8.3/appendix/components/perspective-components/perspective-display-palette/perspective-alarm-status-table
[ignition-price]: https://inductiveautomation.com/pricing/list
[aveva-datasheet]: https://www.aveva.com/content/dam/aveva/documents/perspectives/datasheets/Datasheet_InTouchHMI.pdf.coredownload.inline.pdf
[aveva-price]: https://www.aveva.com/en/info/intouch-hmi-pricing/
[wincc-overview]: https://docs.tia.siemens.cloud/r/en-us/v20/configuring-plant-hierarchies-rt-unified/visualizing-plant-objects-in-runtime-rt-unified/operating-plant-overview-in-runtime-rt-unified
[siemens-pi]: https://www.siemens.com/en-us/products/simatic-apps/performance-insight/
[maintainx-wo]: https://help.getmaintainx.com/view-and-filter-work-orders
[maintainx-cbm]: https://help.getmaintainx.com/set-up-condition-based-maintenance
[maintainx-loto]: https://www.getmaintainx.com/procedures/d/IfcAcAZVaW4/lockout-tagout-procedure
[maintainx-price]: https://getmaintainx.com/pricing
[fiix-wo]: https://fiixsoftware.com/cmms/work-orders
[fiix-price]: https://fiixsoftware.com/pricing/
[atlas-cmms]: https://atlas-cmms.com/
[atlas-gh]: https://github.com/Grashjs/cmms
[fuxa]: https://github.com/frangoteam/FUXA
[rapidscada]: https://github.com/rapidscada/scada-v6
[vorne]: https://www.vorne.com/xl
[evocon]: https://evocon.com/oee-software/
[evocon-price]: https://evocon.com/pricing/
