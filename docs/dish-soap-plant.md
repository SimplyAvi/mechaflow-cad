# Dish soap plant

This is the research and design basis for the simulated dish soap plant: a plant that makes liquid hand dishwashing detergent in 500 mL bottles, from the tanker that delivers its raw materials to the wrapped pallet. It sets out the recipe and its process steps with a mass balance per batch, every machine with its data sheet, each machine's failure modes with the reading that shows each one and its limits, the planned maintenance, the quality specification and checks, the safety hazards and interlocks, the people who run the plant and what each may see and do, and the things a plant owner would otherwise miss. It then maps the plant onto the shared plant simulation layer and records every design decision.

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

The steps follow the ISA-88 procedural model: each batch runs a procedure of unit procedures (one per vessel), each made of operations and phases. Every phase below is a phase the simulation runs.

### Receiving and storage

1. **Tanker delivery.** A tanker of LABSA, SLES or caustic soda arrives with a certificate of analysis. Quality samples it and checks identity and the key figure (LABSA total acidity, SLES active matter, caustic concentration by density) before releasing it. Only then may the unloading station U-101 couple the tanker to the matching tank, and the transfer starts only when the tank selected matches the delivery's material and has room for it.
2. **Storage.** LABSA is kept at 30 to 40 °C, the range in which it pumps, in 316 stainless steel; sulfur trioxide can collect in the tank's headspace, and its shelf life is 6 months ([LABSA data sheet][labsa]). SLES 70% paste is kept warm too: it pumps poorly below 20 °C and not at all below 10 °C, and is warmed with water at most 60 °C, never steam ([Texapon N 70 specification][texapon-spec]); Stepan's grade asks for 32 to 43 °C with rotary positive displacement pumps ([STEOL CS-270][steol]). Caustic soda 50% must stay warm enough not to crystallise (about 12 °C, *estimate* until sourced), so its tank and lines are heat traced.
3. **Minor ingredients.** Fragrance, dye solution, preservative and citric acid arrive in drums and IBCs at the drum and IBC station U-115, are released by quality, and are pumped into their day tanks TK-121 to TK-124.
4. **Brine.** The brine dissolver TK-131 dissolves bagged salt in purified water to 25% and filters it. Solid salt is never added to the batch: Texapon's maker asks for salt as a solution ([Texapon N 70][texapon]).

### Purified water

5. **Water treatment.** Mains water passes a multimedia filter F-201, a softener SF-202, a reverse osmosis unit RO-203 and a UV unit UV-204 into the purified water tank TK-205, from which P-206 circulates it round a loop and back. Cosmetics and detergents have no legal water-purity rule; many makers adopt the USP Purified Water figures (conductivity 1.3 µS/cm at 25 °C, total organic carbon 500 ppb, action level 100 CFU/mL) ([Lab Manager][usp-water], [CPTC Labs][cptc-water]). The plant's own target is permeate conductivity at or below 20 µS/cm, at most 100 CFU/mL and no Pseudomonas in 100 mL (*estimate*).

### Neutralisation in R-311

6. **Charge water.** 3,500 kg of purified water at 25 °C through the dosing skid WD-301's mass flow meter.
7. **Charge caustic.** 318 kg of 50% caustic soda, caustic into water and never the reverse ([caustic soda][cameo-naoh]). This is 2% more than the LABSA's certificate acidity needs (1,200 kg × 0.130 = 156 kg of NaOH, 312 kg of 50% solution), so the premix ends slightly alkaline and no free sulfonic acid reaches the mixer.
8. **Dose acid under cooling.** 1,200 kg of LABSA, dosed under agitation with chilled glycol on the jacket. The neutralisation is strongly exothermic ([US4153625][us4153625]): a strong acid and base release 57 to 58 kJ per mole of water formed ([LibreTexts][neutralisation-heat]), about 222 MJ for this charge, enough to raise the 5,018 kg charge by about 11 K if no heat were removed. The dosing rate is set by the temperature: the skid slows the acid above 45 °C and stops it at 55 °C, and the safety controller closes the acid valve at 60 °C (all *estimate*; the continuous process in [US4153625][us4153625] runs at 50 to 100 °C, and the plant keeps well below to protect the SLES that follows). Heat-sensitive additives never go into the hot premix ([Bran+Luebbe AutoBlend][autoblend]).
9. **Check and hold.** Agitate 15 minutes; the inline pH probe AT-324 confirms the premix is alkaline. The premix (5,018 kg, about 25% sodium LAS) waits in R-311 until M-321 calls for it.

### Blending in M-321

10. **Charge water.** 2,822 kg of purified water at 30 °C.
11. **Transfer premix.** The 5,018 kg premix from R-311 by the lobe pump P-312.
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
| Purified water | 3,500 | 2,822 | 6,322 |
| Sodium hydroxide 50% | 318 | | 318 |
| LABSA 96% | 1,200 | | 1,200 |
| Premix from R-311 | | 5,018 | (internal) |
| SLES 70% | | 1,200 | 1,200 |
| CAPB 30% | | 500 | 500 |
| Brine 25% | | 400 | 400 |
| Citric acid 50% | | 10 | 10 |
| Preservative | | 10 | 10 |
| Fragrance | | 30 | 30 |
| Dye solution 1% | | 10 | 10 |
| **Total** | **5,018** | **10,000** | **10,000** |

### Inside R-311

The LABSA's 1,200 kg is 1,156.8 kg of sulfonic acid (3,615 mol at 320 g/mol), 15.6 kg of free sulfuric acid (159 mol), 20.4 kg of free oil and the rest water ([LABSA data sheet][labsa]: 96.4% active, 1.3% free sulfuric acid, 1.7% free oil). The certificate's total acidity of 130 mg NaOH per gram calls for 156.0 kg of NaOH (3,900 mol); 159.0 kg is charged (3,975 mol). The reaction turns the acids into 1,236 kg of sodium LAS and 22.6 kg of sodium sulfate and forms 70.3 kg of water, all inside the same 5,018 kg: neutralisation changes what the mass is, not how much there is. The 75 mol of caustic left over is taken up in M-321 by the citric acid (5.0 kg, 26 mol, which can take 78 mol), leaving sodium citrate.

Heat: 3,900 mol × 57 kJ/mol = 222 MJ. With a heat capacity of 3.9 kJ/(kg·K) (*estimate* for a dilute surfactant slurry) the charge would rise 11.4 K with no cooling; dosing the acid over 38 minutes asks about 100 kW of the jacket, inside the chiller's duty (see [CH-711](#ch-711-glycol-chiller)).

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
| Quality release | 30 to 60 min | Lab checks while the batch waits in a holding tank; the microbe result follows within 48 h, so released batches are kept traceable until it is in |
| Filling 19,125 bottles | 2.66 h at 120 bottles a minute | 3.7 t an hour at full rate |

One mixer making a batch every 3 to 3.5 hours keeps one line at 120 bottles a minute busy at an OEE near 80%, so the plant is balanced: two shifts make about 6 batches, 60 t, or 115,000 bottles a day. The 12 m³ mixer and two 15 m³ holding tanks give one and a half batches of buffer between making and filling.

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
- [GEA, dishwashing detergent plants][gea-dish]
- [Lab Manager, USP Purified Water][usp-water]
- [CPTC Labs, production water for cosmetics][cptc-water]
- [Tractian, clean-in-place][tractian-cip]
- [ABB, conductivity measurement in CIP][abb-cip]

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
[gea-dish]: https://www.gea.com/en/home-personal-care/home-care/dishwashing
[usp-water]: https://www.labmanager.com/pharmaceutical-grade-water-meeting-usp-purified-water-and-wfi-standards-in-the-lab-35260
[cptc-water]: https://cptclabs.com/?p=3822
[tractian-cip]: https://tractian.com/en/glossary/clean-in-place-cip
[abb-cip]: https://library.e.abb.com/public/96a860fcfa48bb14c12569580054601a/AG_CIP.pdf
