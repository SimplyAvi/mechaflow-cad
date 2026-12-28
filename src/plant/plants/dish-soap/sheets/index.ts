/* Every machine's data sheet, each with where the machine is in the simulation: the station that runs it, the piece
 * of equipment it is inside one, or the tank it is. A machine the simulation does not run says why instead. */
import type { DataSheet, SheetPlace } from '../../../sim';
import { packagingSheets } from './packaging';
import { processingSheets } from './processing';
import { receivingSheets, waterSheets } from './receiving';
import { servicesSheets } from './services';

const station = (id: string, equipment?: string): SheetPlace => (equipment ? { station: id, equipment } : { station: id });
const buffer = (id: string): SheetPlace => ({ buffer: id });

const places: Record<string, SheetPlace[] | { outside: string }> = {
  'U-101': ['unload-sles', 'unload-labsa', 'unload-caustic', 'unload-capb'].map(id => station(id)),
  'TK-111': [buffer('tk-111')],
  'TK-112': [buffer('tk-112')],
  'TK-113': [buffer('tk-113')],
  'TK-114': [buffer('tk-114')],
  'U-115': ['decant-fragrance', 'decant-dye', 'decant-preservative', 'decant-citric'].map(id => station(id)),
  'TK-121 to TK-124': ['tk-121', 'tk-122', 'tk-123', 'tk-124'].map(buffer),
  'TK-131': [station('brine'), buffer('tk-131')],
  'F-201': [station('water-treatment', 'f-201')],
  'SF-202': [station('water-treatment', 'sf-202')],
  'RO-203': [station('water-treatment', 'ro-203')],
  'UV-204': [station('water-treatment', 'uv-204')],
  'TK-205 and P-206': [buffer('tk-205'), station('water-loop', 'p-206'), buffer('pw-loop')],
  'WD-301': [station('reactor', 'wd-301'), station('mixer', 'wd-301')],
  'R-311': [station('reactor'), buffer('r-311')],
  'M-321': [station('mixer'), buffer('m-321')],
  'P-101 to P-502': [
    ...['unload-sles', 'unload-labsa', 'unload-caustic', 'unload-capb'].map(id => station(id, 'p-101')),
    station('mixer', 'p-111'), station('reactor', 'p-112'), station('reactor', 'p-113'), station('mixer', 'p-114'), station('brine', 'p-131'),
    station('water-loop', 'p-206'), station('mixer', 'p-312'), station('transfer', 'p-322'), station('filler-feed', 'p-361'),
    station('cip', 'p-501'), station('cip', 'p-502'),
  ],
  'AT-323 and AT-324': [station('mixer', 'at-323'), station('mixer', 'at-324')],
  'F-331': [station('transfer', 'f-331')],
  'DA-341': [station('transfer', 'da-341')],
  'TK-361 and TK-362': [buffer('holding'), station('filler-feed', 'agitators')],
  'TK-363': [buffer('tk-363'), station('rework')],
  'QC-371': [buffer('qc-lab'), buffer('retained')],
  'UN-401': [station('unscrambler')],
  'AR-402': [station('rinser')],
  'FL-403': [station('filler', 'filling-heads'), buffer('filler-bowl')],
  'CP-404': [station('filler', 'capping-heads')],
  'LB-405': [station('labeller')],
  'CD-406': [station('coder')],
  'CW-407': [station('checkweigher')],
  'VI-408': [station('vision')],
  'CV-409': [
    'unscrambled', 'acc-filler', 'acc-labeller', 'labelled', 'coded', 'weighed', 'acc-packer', 'erected-cases', 'packed-cases', 'case-conveyor',
    'pallets-to-wrap', 'wrapped',
  ].map(buffer),
  'CE-410, PK-411 and CS-412': [station('case-erector'), station('case-packer'), station('case-sealer')],
  'PZ-413': [station('palletiser')],
  'SW-414 and PL-415': [station('wrapper'), station('pallet-labeller')],
  'CIP-501': [station('cip'), buffer('cip-recovered')],
  'WW-601': [station('wastewater'), buffer('ww-eq')],
  'AC-701 and AD-702': [station('compressor'), buffer('air')],
  'CH-711': [station('chiller'), buffer('glycol')],
  'HW-721 and E-722': [station('hot-water-generator'), buffer('hot-water')],
  'EL-731': {
    outside: 'Every station\'s drives draw on it, and the electricity each station meters is its load. No material passes through it. '
      + 'It is no station of its own: its failures reach the plant as a voltage dip that trips the drives of packaging, the filler feed, the water loop, the compressor and the chiller, '
      + 'and as a breaker trip on the utilities board; nothing is broken, and an operator restarts each station.',
  },
  'PLC-801 to CMMS-806': {
    outside: 'The simulation itself does its work: the batch phases, the interlocks that make a phase wait, the alarms, the work orders and the log. '
      + 'It is no station of its own: its failures reach the plant as a network loss to the packaging rack, which stops packaging, '
      + 'and as a failure of the batch controller\'s supply, which holds the reactor, the mixer, the transfer, cleaning in place and the brine; an operator restarts each station.',
  },
};

export const machines: DataSheet[] = [...receivingSheets, ...waterSheets, ...processingSheets, ...packagingSheets, ...servicesSheets].map(sheet => {
  const place = places[sheet.tag] ?? [];
  return Array.isArray(place) ? { ...sheet, at: place } : { ...sheet, at: [], outside: place.outside };
});
