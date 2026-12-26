/* The dish soap plant as a process flow drawing: where each machine stands and which lines join them. Raw materials
 * come in at the top left, are stored, dosed through one header into the reactor and the mixer on the right, come back
 * through the filter and the holding tanks, and run left to right along the packaging line to the pallets. Only the
 * places are written here; what each symbol shows is read from the simulation (docs/dish-soap-plant.md, the chosen
 * layout). */
import type { FlowLink, FlowPipe, FlowShape, FlowSymbol, FlowsheetDef } from '../../sim';

type Point = [number, number];

const symbol = (id: string, sheet: string, shape: FlowShape, box: [number, number, number, number], rest: Partial<FlowSymbol> = {}): FlowSymbol => {
  const [x, y, w, h] = box;
  return { id, sheet, shape, x, y, w, h, ...rest };
};

const link = (station: string, buffer: string): FlowLink => ({ station, buffer });
const pipe = (id: string, from: string, to: string, carries: FlowLink[], points: Point[]): FlowPipe => ({ id, from, to, carries, points });

// The header every raw material is dosed through: along the top of the tank farm and down into the dosing skid.
const HEADER_Y = 30;
const SKID_INLET: Point = [544, 64];
const header = (id: string, from: string, carries: FlowLink, start: Point[]): FlowPipe => {
  const last = start[start.length - 1];
  return pipe(id, from, 'wd-301', [carries], [...start, [last[0], HEADER_Y], [SKID_INLET[0], HEADER_Y], SKID_INLET]);
};

const UNLOADING = ['unload-sles', 'unload-labsa', 'unload-caustic', 'unload-capb'];
const DECANTING = ['decant-fragrance', 'decant-dye', 'decant-preservative', 'decant-citric'];
const PUMPS = 'P-101 to P-502';
const DAY_TANKS = 'TK-121 to TK-124';

const receiving: FlowSymbol[] = [
  symbol('u-101', 'U-101', 'bay', [16, 92, 50, 56], { stations: UNLOADING, note: 'tanker bay' }),
  symbol('tk-111', 'TK-111', 'tank', [80, 48, 38, 100], { buffer: 'tk-111', note: 'SLES' }),
  symbol('tk-112', 'TK-112', 'tank', [128, 48, 38, 100], { buffer: 'tk-112', note: 'LABSA' }),
  symbol('tk-113', 'TK-113', 'tank', [176, 48, 38, 100], { buffer: 'tk-113', note: 'caustic' }),
  symbol('tk-114', 'TK-114', 'tank', [224, 48, 38, 100], { buffer: 'tk-114', note: 'CAPB' }),
  symbol('u-115', 'U-115', 'bay', [273, 58, 40, 46], { stations: DECANTING, note: 'drums' }),
  symbol('tk-121', DAY_TANKS, 'tank', [329, 48, 28, 40], { buffer: 'tk-121', tag: 'TK-121', note: 'fragrance' }),
  symbol('tk-122', DAY_TANKS, 'tank', [373, 48, 28, 40], { buffer: 'tk-122', tag: 'TK-122', note: 'dye' }),
  symbol('tk-123', DAY_TANKS, 'tank', [417, 48, 28, 40], { buffer: 'tk-123', tag: 'TK-123', note: 'preserv.' }),
  symbol('tk-124', DAY_TANKS, 'tank', [461, 48, 28, 40], { buffer: 'tk-124', tag: 'TK-124', note: 'citric' }),
  symbol('tk-131', 'TK-131', 'tank', [396, 134, 44, 40], { stations: ['brine'], buffer: 'tk-131', note: 'brine', label: 'left' }),
];

const water: FlowSymbol[] = [
  symbol('f-201', 'F-201', 'filter', [30, 232, 26, 44], { stations: ['water-treatment'], note: 'media filter' }),
  symbol('sf-202', 'SF-202', 'column', [96, 232, 40, 44], { stations: ['water-treatment'], note: 'softener' }),
  symbol('ro-203', 'RO-203', 'skid', [176, 236, 56, 40], { stations: ['water-treatment'], note: 'reverse osmosis' }),
  symbol('uv-204', 'UV-204', 'skid', [272, 252, 44, 24], { stations: ['water-treatment'], note: 'UV' }),
  symbol('tk-205', 'TK-205 and P-206', 'tank', [350, 226, 48, 50], { buffer: 'tk-205', tag: 'TK-205', note: 'purified water' }),
  symbol('p-206', 'TK-205 and P-206', 'pump', [440, 254, 22, 22], { stations: ['water-loop'], tag: 'P-206', note: 'loop' }),
];

const processing: FlowSymbol[] = [
  symbol('wd-301', 'WD-301', 'skid', [522, 64, 44, 56], { stations: ['reactor', 'mixer'], note: 'dosing' }),
  symbol('r-311', 'R-311', 'vessel', [590, 50, 70, 86], { stations: ['reactor'], buffer: 'r-311', note: 'premix reactor' }),
  symbol('p-312', PUMPS, 'pump', [690, 110, 22, 22], { stations: ['mixer'], tag: 'P-312' }),
  symbol('m-321', 'M-321', 'vessel', [730, 44, 96, 120], { stations: ['mixer'], buffer: 'm-321', note: 'main mixer' }),
  symbol('at-323', 'AT-323 and AT-324', 'skid', [826, 66, 26, 30], { stations: ['mixer'], tag: 'AT-323/4', note: 'pH, viscosity', label: 'right' }),
  symbol('p-322', PUMPS, 'pump', [800, 234, 22, 22], { stations: ['transfer'], tag: 'P-322' }),
  symbol('f-331', 'F-331', 'filter', [752, 223, 24, 44], { stations: ['transfer'], note: 'bag filter' }),
  symbol('da-341', 'DA-341', 'column', [690, 220, 36, 50], { stations: ['transfer'], note: 'deaerator' }),
  symbol('tk-361', 'TK-361 and TK-362', 'tank', [592, 206, 64, 70], { buffer: 'holding', tag: 'TK-361/362', note: 'holding' }),
  symbol('p-361', PUMPS, 'pump', [548, 234, 22, 22], { stations: ['filler-feed'], tag: 'P-361' }),
  symbol('qc-371', 'QC-371', 'bench', [846, 214, 44, 36], { buffer: 'qc-lab', note: 'quality lab' }),
  symbol('tk-363', 'TK-363', 'tank', [908, 200, 34, 56], { buffer: 'tk-363', note: 'rework' }),
];

// The packaging line: machines 44 high on one centre line, joined by the conveyor's sections.
const LINE_Y = 380;
const BELT_Y = 398;
const machine = (id: string, sheet: string, shape: FlowShape, x: number, station: string, note: string, rest: Partial<FlowSymbol> = {}): FlowSymbol =>
  symbol(id, sheet, shape, [x, LINE_Y, 40, 44], { stations: [station], note, ...rest });
const belt = (buffer: string, x: number, w: number): FlowSymbol => symbol(`cv-${buffer}`, 'CV-409', 'conveyor', [x, BELT_Y, w, 8], { buffer, label: 'none' });
// An accumulation table: a wider stretch of the conveyor, drawn deeper than a belt.
const table = (buffer: string, x: number, rest: Partial<FlowSymbol> = {}): FlowSymbol =>
  symbol(`cv-${buffer}`, 'CV-409', 'conveyor', [x, BELT_Y - 2, 40, 12], { buffer, label: 'none', ...rest });
const CASES = 'CE-410, PK-411 and CS-412';
const PALLETS = 'SW-414 and PL-415';

const packaging: FlowSymbol[] = [
  machine('un-401', 'UN-401', 'hopper', 23, 'unscrambler', 'unscrambler'),
  belt('unscrambled', 63, 23),
  machine('ar-402', 'AR-402', 'jets', 86, 'rinser', 'air rinser'),
  table('acc-filler', 126),
  machine('fl-403', 'FL-403', 'rotary', 166, 'filler', 'filler', { w: 46, buffer: 'filler-bowl' }),
  machine('cp-404', 'CP-404', 'rotary', 212, 'filler', 'capper', { w: 46 }),
  table('acc-labeller', 258),
  machine('lb-405', 'LB-405', 'reel', 298, 'labeller', 'labeller'),
  belt('labelled', 338, 26),
  machine('cd-406', 'CD-406', 'printer', 364, 'coder', 'coder'),
  belt('coded', 404, 26),
  machine('cw-407', 'CW-407', 'scale', 430, 'checkweigher', 'checkweigher'),
  belt('weighed', 470, 26),
  machine('vi-408', 'VI-408', 'camera', 496, 'vision', 'vision'),
  table('acc-packer', 536),
  machine('pk-411', CASES, 'case-packed', 576, 'case-packer', 'case packer', { tag: 'PK-411' }),
  belt('packed-cases', 616, 26),
  machine('cs-412', CASES, 'case-sealed', 642, 'case-sealer', 'case sealer', { tag: 'CS-412' }),
  belt('case-conveyor', 682, 36),
  machine('pz-413', 'PZ-413', 'robot', 718, 'palletiser', 'palletiser', { w: 50 }),
  belt('pallets-to-wrap', 768, 26),
  machine('sw-414', PALLETS, 'turntable', 794, 'wrapper', 'wrapper', { tag: 'SW-414', w: 44 }),
  belt('wrapped', 838, 26),
  machine('pl-415', PALLETS, 'reel', 864, 'pallet-labeller', 'pallet labels', { tag: 'PL-415' }),
  symbol('ce-410', CASES, 'case-open', [574, 338, 36, 24], { stations: ['case-erector'], tag: 'CE-410', note: 'case erector', label: 'right' }),
  symbol('cv-erected-cases', 'CV-409', 'conveyor', [578, 362, 8, 18], { buffer: 'erected-cases', label: 'left' }),
  symbol('rework', 'TK-363', 'bench', [396, 344, 36, 20], { stations: ['rework'], tag: 'Rework', note: 'bench', label: 'left' }),
];

const services: FlowSymbol[] = [
  symbol('cip-501', 'CIP-501', 'skid', [40, 490, 64, 46], { stations: ['cip'], buffer: 'cip-recovered', note: 'cleaning in place' }),
  symbol('ww-601', 'WW-601', 'tank', [196, 490, 64, 46], { stations: ['wastewater'], buffer: 'ww-eq', note: 'wastewater' }),
  symbol('ac-701', 'AC-701 and AD-702', 'utility', [325, 492, 60, 44], { stations: ['compressor'], buffer: 'air', tag: 'AC-701/AD-702', note: 'compressed air' }),
  symbol('ch-711', 'CH-711', 'utility', [423, 492, 60, 44], { stations: ['chiller'], buffer: 'glycol', note: 'chilled glycol' }),
  symbol('hw-721', 'HW-721 and E-722', 'utility', [522, 492, 60, 44], { stations: ['hot-water-generator'], buffer: 'hot-water', tag: 'HW-721/E-722', note: 'hot water' }),
  symbol('el-731', 'EL-731', 'cabinet', [628, 492, 44, 44], { note: 'power supply' }),
  symbol('plc-801', 'PLC-801 to CMMS-806', 'cabinet', [790, 492, 80, 44], { note: 'control system' }),
];

const MIXER_FEEDS = ['pw-loop', 'tk-111', 'tk-114', 'tk-121', 'tk-122', 'tk-123', 'tk-124', 'tk-131'];
const WATER_Y = 265;
const FILTER_Y = 245;

// Tankers and drums are emptied into storage by a line over the tanks, which drops into each one.
const FILL_Y = 40;
const TANK_TOP = 48;
const filled = (id: string, from: string, start: Point[], to: string, x: number, station: string): FlowPipe =>
  pipe(id, from, to, [link(station, to)], [...start, [x, FILL_Y], [x, TANK_TOP]]);
const TANKERS: Point[] = [[41, 92], [41, FILL_Y]];
const DRUMS: Point[] = [[313, 68], [321, 68], [321, FILL_Y]];

const pipes: FlowPipe[] = [
  filled('unload-tk-111', 'u-101', TANKERS, 'tk-111', 88, 'unload-sles'),
  filled('unload-tk-112', 'u-101', TANKERS, 'tk-112', 136, 'unload-labsa'),
  filled('unload-tk-113', 'u-101', TANKERS, 'tk-113', 184, 'unload-caustic'),
  filled('unload-tk-114', 'u-101', TANKERS, 'tk-114', 232, 'unload-capb'),
  filled('decant-tk-121', 'u-115', DRUMS, 'tk-121', 336, 'decant-fragrance'),
  filled('decant-tk-122', 'u-115', DRUMS, 'tk-122', 380, 'decant-dye'),
  filled('decant-tk-123', 'u-115', DRUMS, 'tk-123', 424, 'decant-preservative'),
  filled('decant-tk-124', 'u-115', DRUMS, 'tk-124', 468, 'decant-citric'),

  // Storage into the dosing skid, by one header.
  header('dose-tk-111', 'tk-111', link('mixer', 'tk-111'), [[102, TANK_TOP]]),
  header('dose-tk-112', 'tk-112', link('reactor', 'tk-112'), [[150, TANK_TOP]]),
  header('dose-tk-113', 'tk-113', link('reactor', 'tk-113'), [[198, TANK_TOP]]),
  header('dose-tk-114', 'tk-114', link('mixer', 'tk-114'), [[246, TANK_TOP]]),
  header('dose-tk-121', 'tk-121', link('mixer', 'tk-121'), [[348, TANK_TOP]]),
  header('dose-tk-122', 'tk-122', link('mixer', 'tk-122'), [[392, TANK_TOP]]),
  header('dose-tk-123', 'tk-123', link('mixer', 'tk-123'), [[436, TANK_TOP]]),
  header('dose-tk-124', 'tk-124', link('mixer', 'tk-124'), [[480, TANK_TOP]]),
  header('dose-tk-131', 'tk-131', link('mixer', 'tk-131'), [[418, 174], [418, 186], [267, 186]]),

  // Mains water through the treatment train into the loop.
  pipe('water-f-201', 'f-201', 'sf-202', [link('water-treatment', 'mains')], [[56, WATER_Y], [96, WATER_Y]]),
  pipe('water-sf-202', 'sf-202', 'ro-203', [link('water-treatment', 'mains')], [[136, WATER_Y], [176, WATER_Y]]),
  pipe('water-ro-203', 'ro-203', 'uv-204', [link('water-treatment', 'tk-205')], [[232, WATER_Y], [272, WATER_Y]]),
  pipe('water-uv-204', 'uv-204', 'tk-205', [link('water-treatment', 'tk-205')], [[316, WATER_Y], [350, WATER_Y]]),
  pipe('water-tk-205', 'tk-205', 'p-206', [link('water-loop', 'tk-205')], [[398, WATER_Y], [440, WATER_Y]]),
  pipe('loop-brine', 'p-206', 'tk-131', [link('brine', 'pw-loop')], [[462, WATER_Y], [494, WATER_Y], [494, 154], [440, 154]]),
  pipe('loop-dosing', 'p-206', 'wd-301', [link('reactor', 'pw-loop'), link('mixer', 'pw-loop')], [[462, WATER_Y], [512, WATER_Y], [512, 104], [522, 104]]),

  // The dosing skid into the reactor and the mixer, and the premix across.
  pipe('dose-r-311', 'wd-301', 'r-311', ['pw-loop', 'tk-113', 'tk-112'].map(buffer => link('reactor', buffer)), [[566, 92], [590, 92]]),
  pipe('dose-m-321', 'wd-301', 'm-321', MIXER_FEEDS.map(buffer => link('mixer', buffer)), [[558, 64], [558, 40], [778, 40], [778, 44]]),
  pipe('premix-p-312', 'r-311', 'p-312', [link('mixer', 'r-311')], [[660, 121], [690, 121]]),
  pipe('premix-m-321', 'p-312', 'm-321', [link('mixer', 'r-311')], [[712, 121], [730, 121]]),

  // The batch out of the mixer: samples to the lab, the rest filtered, deaerated, held and fed to the filler.
  pipe('sample-qc-371', 'm-321', 'qc-371', [link('mixer', 'qc-lab'), link('mixer', 'retained')], [[826, 130], [868, 130], [868, 214]]),
  pipe('batch-p-322', 'm-321', 'p-322', [link('transfer', 'm-321')], [[826, 150], [838, 150], [838, FILTER_Y], [822, FILTER_Y]]),
  pipe('batch-f-331', 'p-322', 'f-331', [link('transfer', 'm-321')], [[800, FILTER_Y], [776, FILTER_Y]]),
  pipe('batch-da-341', 'f-331', 'da-341', [link('transfer', 'm-321')], [[752, FILTER_Y], [726, FILTER_Y]]),
  pipe('batch-tk-361', 'da-341', 'tk-361', [link('transfer', 'holding')], [[690, FILTER_Y], [656, FILTER_Y]]),
  pipe('feed-p-361', 'tk-361', 'p-361', [link('filler-feed', 'holding')], [[592, FILTER_Y], [570, FILTER_Y]]),
  pipe('feed-fl-403', 'p-361', 'fl-403', [link('filler-feed', 'filler-bowl')], [[548, FILTER_Y], [532, FILTER_Y], [532, 334], [189, 334], [189, LINE_Y]]),

  // Rejected bottles to the rework bench, and their soap back to the rework tank.
  pipe('reject-cw-407', 'cw-407', 'rework', [link('rework', 'rejects')], [[450, LINE_Y], [450, 354], [432, 354]]),
  pipe('reject-vi-408', 'vi-408', 'rework', [link('rework', 'rejects')], [[516, LINE_Y], [516, 354], [432, 354]]),
  pipe('rework-tk-363', 'rework', 'tk-363', [link('rework', 'tk-363')], [[414, 344], [414, 324], [950, 324], [950, 228], [942, 228]]),

  // Rinse water from cleaning to the wastewater plant.
  pipe('rinse-ww-601', 'cip-501', 'ww-601', [link('cip', 'ww-eq')], [[104, 513], [196, 513]]),
];

export const flowsheet: FlowsheetDef = {
  width: 960,
  height: 580,
  sections: [
    { area: 'receiving', x: 6, y: 6, w: 494, h: 196 },
    { area: 'water', x: 6, y: 208, w: 494, h: 104 },
    { area: 'processing', x: 506, y: 6, w: 448, h: 306 },
    { area: 'packaging', x: 6, y: 318, w: 948, h: 138 },
    { area: 'cleaning', x: 6, y: 462, w: 144, h: 112 },
    { area: 'wastewater', x: 156, y: 462, w: 144, h: 112 },
    { area: 'utilities', x: 306, y: 462, w: 394, h: 112 },
    { area: 'control', x: 706, y: 462, w: 248, h: 112 },
  ],
  symbols: [...receiving, ...water, ...processing, ...packaging, ...services],
  pipes,
  outlets: [{ sink: 'warehouse', x: 930, y: 402 }],
  // The product's own way: premix, batch, filter and holding, then the vessel's cleaning.
  batches: ['reactor', 'mixer', 'transfer', 'cip'],
};
