/* The published sources the plant's figures rest on, under the keys docs/dish-soap-plant.md cites them by. A figure
 * in the plant's data names one of these or says it is an estimate. A source is listed here once a figure cites it;
 * the design's whole reference list stays in the document. */
import type { Basis } from '../../sim';

export const sources = {
  us11884898: { title: 'Procter & Gamble, US11884898B2, liquid hand dishwashing composition', url: 'https://patents.google.com/patent/US11884898B2/en' },
  labsa: { title: 'Moeve (Cepsa), DetenLAS 320 technical data sheet', url: 'https://chemicals.moeveglobal.com/stfls/chemicals/Ficheros/DetLAS_320_Cepsa_(Eng)_2019.pdf' },
  'texapon-spec': { title: 'Texapon N 70 specification, third-party copy', url: 'https://www.slideshare.net/slideshow/texaponn70specificationpdf/252553355' },
  steol: { title: 'Stepan, STEOL CS-270 C', url: 'https://www.knowde.com/stores/stepan-company/products/steol-cs-270-c' },
  'silverson-sles': { title: 'Silverson, dilution of high-active surfactants', url: 'https://www.silverson.com/us/resource-library/application-reports/dilution-of-high-active-surfactants/' },
  saltcurve: { title: 'Rheology Lab, ahead of the salt curve', url: 'https://www.rheologylab.com/ahead-of-the-salt-curve-unleashing-surfactant-rheology/' },
  'cameo-naoh': { title: 'NOAA CAMEO Chemicals, sodium hydroxide solution', url: 'https://cameochemicals.noaa.gov/report?key=CH1499' },
  'cameo-labsa': { title: 'NOAA CAMEO Chemicals, dodecylbenzenesulfonic acid', url: 'https://cameochemicals.noaa.gov/chemical/3336' },
  'neutralisation-heat': { title: 'LibreTexts, enthalpy change of neutralisation', url: 'https://chem.libretexts.org/Bookshelves/Physical_and_Theoretical_Chemistry_Textbook_Maps/Supplemental_Modules_(Physical_and_Theoretical_Chemistry)/Thermodynamics/Energies_and_Potentials/Enthalpy/Enthalpy_Change_of_Neutralization' },
  isa88: { title: 'ISA-88.00.01-2010, batch control part 1: models and terminology', url: 'https://www.isa.org/standard/isa-88-00-01' },
  'usp-water': { title: 'Lab Manager, USP Purified Water', url: 'https://www.labmanager.com/pharmaceutical-grade-water-meeting-usp-purified-water-and-wfi-standards-in-the-lab-35260' },
  'tractian-cip': { title: 'Tractian, clean-in-place', url: 'https://tractian.com/en/glossary/clean-in-place-cip' },
  'abb-cip': { title: 'ABB, conductivity measurement in CIP', url: 'https://library.e.abb.com/public/96a860fcfa48bb14c12569580054601a/AG_CIP.pdf' },
  'silverson-batch': { title: 'Silverson, batch mixers technical information', url: 'https://silverson.com/images/uploads/products/Silverson-Batch-Mixer-Technical-Info.pdf' },
  'mmf-backwash': { title: 'Chemical Engineering, backwash tuning for sand filtration', url: 'https://chemengonline.com/backwash-tuning-for-reliable-sand-filtration' },
  softening: { title: 'Chemical Processing, sodium softening', url: 'https://www.chemicalprocessing.com/utilities-energy/water-steam/article/55380508/sodium-softening-the-workhorse-of-industrial-boiler-makeup-water-treatment' },
  softener: { title: 'Solenis, troubleshooting softener capacity', url: 'https://www.solenis.com/en/resources/blog/troubleshooting-water-softener-capacity-problems/' },
  'ro-cleaning': { title: 'Water Technology, membrane cleaning and normalisation of reverse osmosis', url: 'https://www.watertechonline.com/home/article/14171304/membrane-cleaning-fundamentals-cleaning-criteria-and-normalization-of-reverse-osmosis-systems' },
  'uv-guide': { title: 'University of New Hampshire, UV lamps and sleeves', url: 'https://www.unh.edu/wttac/WTTAC_Water_Tech_Guide_Vol2/uv_lampnsleeve.html' },
  'uv-wyckomar': { title: 'Wyckomar, UV monitor manual', url: 'https://cdn.shopify.com/s/files/1/0808/5553/1840/files/Wyckomar_UVMonitorManual-V3.pdf' },
  iso8573: { title: 'Atlas Copco, ISO 8573-1 compressed air classes', url: 'https://www.atlascopco.com/en-pk/compressors/air-compressor-blog/understanding-iso-classes-for-compressed-air-quality' },
  'ir-manual': { title: 'Ingersoll Rand, rotary screw compressor manual', url: 'https://marine.manualsonline.com/manuals/mfg/ingersollrand/80445364.html?p=35' },
  trane: { title: 'Trane CVGF chiller, standard protections', url: 'https://www.manualslib.com/manual/181063/Trane-Cvgf.html?page=16' },
  'cdc-legionella': { title: 'CDC, Legionella in cooling towers', url: 'https://www.cdc.gov/control-legionella/php/toolkit/cooling-towers-module.html' },
  'phe-mueller': { title: 'Paul Mueller, plate heat exchanger maintenance', url: 'https://www.paulmueller.com/academy/good-maintenance-habits-for-plate-heat-exchangers' },
  'phe-alfa': { title: 'Alfa Laval, cleaning gasketed plate heat exchangers', url: 'https://www.alfalaval.com/en-us/microsites/gasketed-plate-heat-exchangers/service/cleaning/' },
  hema: { title: 'BW Packaging, Hema QCARE weigh filler', url: 'https://www.bwpackaging.com/products/rigid-filling/fillers-liquid-viscous/hema-qcare' },
  'micromotion-smv': { title: 'Emerson, Micro Motion Smart Meter Verification', url: 'https://www.emerson.com/en-us/automation/brands/micro-motion/smart-meter-verification' },
  vgp30: { title: 'OnRobot, VGP30 vacuum gripper datasheet', url: 'https://onrobot.com/storage/datasheets/vgp30/datasheet_vgp30_v1.5_en.pdf' },
  'unitec-label': { title: 'UNITEC-D, labelling machine maintenance', url: 'https://www.unitecd.com/en/precision-maintenance-guide-labeling-machine-sensor-adjustment-peeling-edge-optimization-and-adhesive-roller-cleaning/' },
  videojet: { title: 'Videojet 1000 Line continuous inkjet', url: 'https://global.videojet.com/wp-content/uploads/dam/pdf/NA%20-%20English/Brochure/br-1000-line-us.pdf' },
  checkweigher: { title: 'Thermo Fisher, checkweigher performance', url: 'https://www.thermofisher.com/blog/food/10-tips-for-top-checkweigher-performance/' },
  ebottles: { title: 'eBottles, application and removal torque', url: 'https://ebottles.com/blogs/articles/application-and-removal-torque-guidelines' },
  lantech: { title: 'Lantech, film breaks on stretch wrappers', url: 'https://www.lantech.com/7-reasons-film-breaks-on-a-stretch-wrapper-and-why-you-should-care/' },
  cfr417: { title: '40 CFR 417.162, soap and detergent effluent limits', url: 'https://www.law.cornell.edu/cfr/text/40/417.162' },
  'pge-vfd': { title: 'PG&E, drive trips on voltage sags', url: 'https://PGE.com/assets/pge/docs/contact-us/report-an-issue/VFDSag_Impact_Mitigation.pdf' },
  europump: { title: 'Europump, guidelines on pump vibration', url: 'https://www.europump.net/files/Publications/Guides/Guidelines%200n%20Pump%20Vibration%20First%20edition%20Final%20July%202013.pdf' },
  vibromera: { title: 'Vibromera, ISO 20816-3 zones', url: 'https://vibromera.eu/glossary/iso-20816-3' },
  teco: { title: 'TECO-Westinghouse, RTD alarm and trip settings', url: 'https://www.tecowestinghouse.com/Stock_Motor_PDF/RTD_Alarm_Trip_Settings.pdf' },
  'pump-mtbf': { title: 'Reliamag, pump reliability and MTBF statistics', url: 'https://reliamag.com/topics/guides/pump-reliability-mtbf-statistics' },
  hi961: { title: 'ANSI/HI 9.6.1-2017, NPSH margin', url: 'https://law.resource.org/pub/us/cfr/ibr/inc/ansi/ansi.hi.9.6.1.2017.pdf' },
  tesys: { title: 'Schneider Electric, TeSys overload relays', url: 'https://images.kempstoncontrols.com/page_assets/manu_landing/schneider/TeSys%20Overload%20Relays.pdf' },
  flender: { title: 'Siemens Flender B3..E gear unit manual', url: 'https://manualslib.com/manual/1621116/Siemens-Flender-B3-E-Series.html?page=87' },
  'oiml-r76': { title: 'OIML R76-1, non-automatic weighing instruments', url: 'https://www.oiml.org/en/files/pdf_r/r076-1-e06.pdf' },
  stiction: { title: 'Beall, control valve performance, AIChE', url: 'https://www.aiche.org/sites/default/files/community/291721/aiche-community-site-page/3556681/2243sptcbeall.pdf' },
  'ph-yokogawa': { title: 'Yokogawa, pH troubleshooting', url: 'https://www.yokogawa.com/us/library/resources/media-publications/succeed-at-ph-troubleshooting/' },
  rosedale: { title: 'Rosedale, when to replace a filter bag', url: 'https://www.rosedaleproducts.com/when-to-replace-a-filter-bag-i-56.html' },
  'naoh-wiki': { title: 'Wikipedia, sodium hydroxide', url: 'https://en.wikipedia.org/wiki/Sodium_hydroxide' },
  'hse-reaction': { title: 'HSE, reaction control measures', url: 'https://www.hse.gov.uk/comah/sragtech/techmeasreaction.htm' },
  api2350: { title: 'PROCESS Worldwide, API 2350 overfill protection', url: 'https://www.process-worldwide.com/reducing-the-risk-of-overfillswhat-you-should-consider-now-a-f3e6e57af890592a3bee703829163984/' },
  eyewash: { title: 'ISEA, emergency eyewash and shower equipment', url: 'https://safetyequipment.org/emergency-eyewash-shower-equipment/' },
  'eec76-211': { title: 'Directive 76/211/EEC annexes, UK legislation copy', url: 'https://legislation.gov.uk/eudr/1976/211/annexes/data.htm?view=plain' },
  'mach-directive': { title: 'Directive 2006/42/EC on machinery', url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32006L0042' },
  'stop-cats': { title: 'Lenze, stop categories', url: 'https://www.lenze.com/en-de/go/akb/200502242/1' },
  isa182: { title: 'ISA-18.2, management of alarm systems for the process industries', url: 'https://www.isa.org/standards-and-publications/isa-standards/isa-18-series-of-standards' },
  osha147: { title: 'OSHA 29 CFR 1910.147, the control of hazardous energy (lockout/tagout)', url: 'https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.147' },
  iso14119: { title: 'Machinebuilding.net, EN ISO 14119', url: 'https://machinebuilding.net/en-iso-141192013-the-standard-for-guard-interlocking-devices' },
  ars1465: { title: 'ARS 1465, liquid dishwashing detergent specification', url: 'https://members.wto.org/crnattachments/2018/TBT/RWA/18_2056_00_e.pdf' },
  iso17516: { title: 'ISO 17516, microbiological limits for cosmetics, summary', url: 'https://umbrex.com/resources/frameworks/cosmetics-personal-care-frameworks/iso-17516-cosmetic-microbiological-limits/' },
  'nist-xbar': { title: 'NIST/SEMATECH, X-bar and R control charts', url: 'https://itl.nist.gov/div898/handbook/pmc/section3/pmc321.htm' },
  'nist-rules': { title: 'NIST/SEMATECH, run rules for control charts', url: 'https://itl.nist.gov/div898/handbook/pmc/section3/pmc32.htm' },
  'sds-naoh': { title: 'Safety data sheet, sodium hydroxide solution', url: 'https://www.itwreagents.com/download_file/sds/141571/gb/sds_141571_en.pdf' },
  'sds-labsa': { title: 'Safety data sheet, LABSA', url: 'https://ittehadchemicals.com/wp-content/uploads/2026/02/MSDS-LABSA.pdf' },
  'sds-sles': { title: 'Safety data sheet, sodium laureth sulfate', url: 'https://redox.com/wp-content/sds/3414.pdf' },
  'sds-citric': { title: 'Safety data sheet, citric acid', url: 'https://gustavus.edu/chemistry/concertFiles/media/Citric_Acid_SDS.pdf' },
  'sds-preservative': { title: 'Safety data sheet, isothiazolinone preservative', url: 'https://www.hommel-hercules.com/uploads/datenblaetter/42202100_SDB.pdf' },
  'sds-fragrance': { title: 'Safety data sheet, fragrance oil', url: 'https://cdn.shopify.com/s/files/1/0536/2194/8596/files/LEMON_CREME_SDS.pdf' },
  iec61511: { title: 'IEC 61511-1, functional safety of safety instrumented systems, Indian standard copy', url: 'https://law.resource.org/pub/in/bis/S05/is.iec.61511.1.2003.pdf' },
  'osha-confined': { title: 'OSHA 29 CFR 1910.146, permit-required confined spaces', url: 'https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.146' },
  'osha-hotwork': { title: 'OSHA 29 CFR 1910.252, welding, cutting and brazing', url: 'https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.252' },
  nfpa51b: { title: 'Bonneville Power Administration, hot work permit after NFPA 51B', url: 'https://www.bpa.gov/-/media/Aep/customers-and-contractors/safety/hot-work-permit.pdf' },
  'hse-bunds': { title: 'HSE, containment measures: bunds', url: 'https://hse.gov.uk/comah/sragtech/techmeascontain.htm' },
} as const satisfies Record<string, { title: string; url: string }>;

type SourceKey = keyof typeof sources;

/** A figure a published source gives. `text` says what the source gives; without it the source's title stands. */
export const cite = (key: SourceKey, text?: string): Basis => ({ text: text ?? sources[key].title, url: sources[key].url });

/** A figure worked out from what a published source gives, such as a warning level set inside a published range. */
export const citeEstimate = (key: SourceKey, text: string): Basis => ({ text, url: sources[key].url, estimate: true });

/** A figure that is the plant's own judgement. */
export const estimate = (text = 'Estimate, fitted to the batch and the line.'): Basis => ({ text, estimate: true });
