/* What a custom part should have done to it, and what each recommendation rests on. It reads
 * the part and a few facts from the designs that use it, and changes nothing. Every
 * recommendation cites a standard, a published page, the material catalog or a process rule,
 * or says it is a rule of thumb. */

import data from '../../data/fabrication.seed.json';
import materials from '../../schema/materials.json';
import {
  isMoldSetup, type CadDocument, type CitedReference, type DecisionBasis, type FabricationAspect, type LimitSource,
  type PartDocument, type ProcessId, type StepAspect, isBoss,
} from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { partExtent } from '../precision/partSolid';
import { defaultProfile, limitText, processes } from '../precision/processRules';
import { analysisOf, type PartAnalysis } from './analysis';
import { isLaminate, stepChoices, termOf } from './label';

/** What the designs using a part say about how it is used. */
export interface FabricationFacts {
  /** A component of it turns on a joint. */
  turning: boolean;
  /** A component of it slides on a joint. */
  sliding: boolean;
  /** A study puts a force or moment on it. */
  loaded: boolean;
  /** A design brief says it is used outdoors. */
  outdoor: boolean;
  /** The current solved study of it. No process is recommended while there is none. */
  analysis: PartAnalysis | null;
}
export const noFacts: FabricationFacts = { turning: false, sliding: false, loaded: false, outdoor: false, analysis: null };

export function factsFor(part: PartDocument, documents: CadDocument[]): FabricationFacts {
  const facts = { ...noFacts, analysis: analysisOf(part, documents) };
  const loads = (document: CadDocument, instanceId: string | null) =>
    (document.studies ?? []).some(study => study.instanceId === instanceId && study.loads.some(load => load.kind !== 'gravity'));
  facts.loaded = loads(part, null);
  for (const design of documents) {
    if (design.kind !== 'assembly') continue;
    const own = new Set(design.instances.filter(instance => instance.reference.documentId === part.id).map(instance => instance.id));
    const used = own.size > 0 || design.nodes.some(node => node.part?.documentId === part.id);
    if (!used) continue;
    if (/\b(outdoors?|outside|marine|rain|salt ?water)\b/i.test(design.brief?.statement ?? '')) facts.outdoor = true;
    for (const id of own) if (loads(design, id)) facts.loaded = true;
    for (const mate of design.mates) {
      if (mate.motion === 'static' || !mate.ends.some(end => own.has(end.instanceId))) continue;
      if (mate.kind === 'revolute' || mate.kind === 'cylindrical') facts.turning = true;
      if (mate.kind === 'slider' || mate.kind === 'cylindrical' || mate.kind === 'planar') facts.sliding = true;
    }
  }
  return facts;
}

export interface Choice {
  id: string;
  label: string;
  /** Why it is not the recommended one; empty on the one that is. */
  whyNot: string;
}

export interface Recommendation {
  aspect: FabricationAspect;
  chosen: string;
  options: Choice[];
  why: string;
  basis: DecisionBasis[];
  /** Standards it relies on, for the compliance matrix. */
  standards: CitedReference[];
}

export interface Advice {
  /** The process the steps assume: the part's own, else the recommended one. */
  process: ProcessId | 'pcb' | null;
  /** Null when the part already has a process, or none can be recommended. */
  processAdvice: Recommendation | null;
  steps: Recommendation[];
  /** Why there is no advice. */
  problem?: string;
  /** There is none yet because the part has not been analyzed. */
  needsAnalysis?: boolean;
}

export const NEEDS_ANALYSIS = 'Not decided. A process is recommended after analysis: solve a study of the part, or choose its process yourself.';

/** A circuit board's laminate is the one material that leaves no process to choose. */
export const awaitsAnalysis = (part: PartDocument, documents: CadDocument[]): boolean =>
  !part.manufacturing && !isLaminate(part.material?.materialId) && !analysisOf(part, documents);

const twoFigures = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 2 });
/** What the analysis adds to the reason for a process. */
function analysisNote(analysis: PartAnalysis | null | undefined, process: string): string {
  if (!analysis) return '';
  const { study, safetyFactor } = analysis;
  if (safetyFactor === null) return ` ${study} is solved.`;
  const factor = safetyFactor > 100 ? 'over 100' : twoFigures.format(safetyFactor);
  if (safetyFactor < 1) return ` ${study} gives a safety factor of ${factor}, below 1: it yields under that load. Change the part or its material before settling how to make it.`;
  return ` ${study} gives a safety factor of ${factor}.`
    + (process === 'fdm' || process === 'sla' || process === 'sls' ? ' A print is weaker across its layers, so solve it again once the process is set.' : '');
}

/* Citations */

const sources = data.sources as Record<string, { title: string; url: string | null }>;
const sourceOf = (id: keyof typeof data.sources): LimitSource => {
  const { title, url } = sources[id];
  return { title, url: url! };
};
const published = (id: keyof typeof data.sources, text: string): DecisionBasis => ({ kind: 'published', text, source: sourceOf(id) });
const thumb = (text: string): DecisionBasis => ({ kind: 'rule-of-thumb', text, source: null });
const catalog = (text: string): DecisionBasis => ({ kind: 'material-data', text, source: null });

interface Cited { basis: DecisionBasis; reference: CitedReference }
function standard(id: keyof typeof data.standards, text: string): Cited {
  const entry = data.standards[id];
  return {
    basis: { kind: 'standard', text: `${entry.identifier}: ${text}`, source: { title: `${entry.identifier}: ${entry.title}`, url: entry.url } },
    reference: { ...entry, kind: 'standard' },
  };
}

/* The material */

type Family = 'aluminum' | 'mild-steel' | 'alloy-steel' | 'filament' | 'soft-filament' | 'resin' | 'nylon-powder' | 'molded-plastic' | 'cast-metal' | 'laminate';
const families: Record<string, Family> = {
  'mat-aluminum-6061-t6': 'aluminum', 'mat-low-carbon-steel': 'mild-steel', 'mat-alloy-steel-4140': 'alloy-steel',
  'mat-pla-generic': 'filament', 'mat-petg-generic': 'filament', 'mat-carbon-fiber-nylon': 'filament',
  'mat-tpu-generic': 'soft-filament',
  'mat-sla-resin-generic': 'resin', 'mat-pa12-sls': 'nylon-powder', 'mat-fr4-generic': 'laminate',
};
const catalogProcesses: Record<string, ProcessId> = {
  additive_fdm: 'fdm', additive_sla: 'sla', additive_sls: 'sls', cnc_machining: 'cnc-milling', sheet_metal: 'sheet-metal',
};
/** How the material catalog and decision records name a process, where they do. */
export const catalogProcessOf = (process: string | undefined): string | null => !process ? null : process === 'pcb' ? 'pcb_fabrication'
  : Object.entries(catalogProcesses).find(([, id]) => id === process)?.[0] ?? process;

function familyOf(part: PartDocument): Family | null {
  const setup = part.manufacturing;
  if (setup && isMoldSetup(setup)) return setup.process === 'sand-casting' ? 'cast-metal' : 'molded-plastic';
  return families[part.material?.materialId ?? ''] ?? null;
}

/** Sizes of the part's box, longest first. Null while it has no solid. */
function sizesOf(part: PartDocument): Vec3 | null {
  const extent = partExtent(part);
  if (!extent) return null;
  const { min, max } = extent;
  const [long, middle, short] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].sort((a, b) => b - a);
  return [long, middle, short];
}

const WEAR_NAME = /\b(pin|shaft|axle|gear|pinion|cam|spindle|bushing|sprocket|ratchet)s?\b/i;

/* The choices */

type Pick = { why: string; basis: (DecisionBasis | Cited)[]; rejected: Record<string, string> };

function step(aspect: StepAspect, chosen: string, { why, basis, rejected }: Pick): Recommendation {
  return recommendation(aspect, chosen, id => stepChoices(aspect)[id].name, why, basis, rejected);
}

function recommendation(aspect: FabricationAspect, chosen: string, label: (id: string) => string, why: string, basis: (DecisionBasis | Cited)[], rejected: Record<string, string>): Recommendation {
  return {
    aspect, chosen, why,
    options: [{ id: chosen, label: label(chosen), whyNot: '' }, ...Object.entries(rejected).map(([id, whyNot]) => ({ id, label: label(id), whyNot }))],
    basis: basis.map(item => 'reference' in item ? item.basis : item),
    standards: basis.flatMap(item => 'reference' in item ? [item.reference] : []),
  };
}

interface Subject {
  part: PartDocument;
  family: Family;
  process: ProcessId | 'pcb';
  facts: FabricationFacts;
  wearName: boolean;
  sizes: Vec3 | null;
}

/** Why the part's surfaces or strength matter, in words. */
function duties({ wearName, facts }: Subject): string[] {
  return [
    ...wearName ? ['its name says it is a wearing part'] : [],
    ...facts.turning ? ['it turns on a joint'] : [],
    ...facts.sliding ? ['it slides on a joint'] : [],
    ...facts.loaded ? ['its study puts a load on it'] : [],
  ];
}
const sentence = (words: string[]) => {
  const joined = words.join(' and ');
  return `${joined[0].toUpperCase()}${joined.slice(1)}`;
};

function heatTreatment(subject: Subject): Recommendation {
  const { family, facts, wearName, part } = subject;
  const pick = (chosen: string, choice: Pick) => step('heat-treatment', chosen, choice);
  switch (family) {
    case 'aluminum': return pick('none', {
      why: '6061-T6 is bought already solution heat treated and aged, so nothing more is done to it.',
      basis: [published('aluminum-6061', 'The T6 temper of 6061 is treated to give its maximum precipitation hardening.'), catalog('The part’s material is the T6 temper.')],
      rejected: {
        'quench-temper': 'Aluminum is not hardened by the quench and temper cycle used for steel, and reheating would undo the T6 temper.',
        anneal: 'It would soften the part and lose the T6 strength.',
      },
    });
    case 'alloy-steel': {
      const reasons = duties(subject);
      if (!reasons.length) return pick('none', {
        why: 'Nothing recorded moves, loads or wears it, so it is used as supplied.',
        basis: [thumb('Harden alloy steel only where the part needs the strength or the wear resistance.')],
        rejected: {
          'quench-temper': 'Worth its cost once the part is loaded or wears, and nothing recorded says it is.',
          'case-harden': '4140 hardens right through, so adding surface carbon is not needed.',
        },
      });
      return pick('quench-temper', {
        why: `${sentence(reasons)}. Quench and temper raises 4140’s strength and hardness right through.`,
        basis: [
          published('voestalpine-4140', '4140 is hardened at 830 to 860 °C with an oil quench and tempered at 540 to 680 °C for at least an hour; sections of 10 to 100 mm then reach at least 740 MPa yield and 269 to 331 HB.'),
          thumb('Buy it already hardened, or rough machine first and finish after hardening, so distortion can be taken out.'),
        ],
        rejected: {
          none: 'Annealed 4140 gives away the strength and hardness it is chosen for.',
          'case-harden': '4140 hardens right through, so adding surface carbon is not needed.',
        },
      });
    }
    case 'mild-steel': {
      if (wearName || facts.sliding) return pick('case-harden', {
        why: `${sentence(duties(subject))}. Case hardening gives low-carbon steel a hard skin where it rubs.`,
        basis: [published('carburizing', 'Carburizing adds carbon to the surface of low-carbon steel, so quenching hardens the outside while the core stays soft and tough.')],
        rejected: {
          none: 'Soft mild steel wears where it rubs.',
          'quench-temper': 'Low-carbon steel has too little carbon to harden much when quenched.',
        },
      });
      return pick('none', {
        why: 'No rubbing surface is recorded, so it is used as supplied.',
        basis: [thumb('Low-carbon steel is left soft unless a surface has to resist wear.')],
        rejected: {
          'case-harden': 'Adds cost and distortion for a surface nothing is recorded to rub.',
          'quench-temper': 'Low-carbon steel has too little carbon to harden much when quenched.',
        },
      });
    }
    case 'filament': {
      const material = materials.find(item => item.materialId === part.material?.materialId);
      const limit = material?.heatDeflectionTempC ? ` above about ${material.heatDeflectionTempC} °C, its catalog heat deflection temperature` : '';
      return pick('none', {
        why: 'The part is used as printed.',
        basis: [
          published('prusa-anneal', 'Annealing printed PLA or PETG raises heat resistance, but the material shrinks and warps.'),
          thumb('Anneal only when the part must keep its shape warm.'),
        ],
        rejected: { anneal: `It changes the size of holes and fits. Consider it only if the part must hold its shape${limit}.` },
      });
    }
    case 'soft-filament': return pick('none', {
      why: 'The part is used as printed.',
      basis: [thumb('Flexible prints are used as printed; heat can distort them.')],
      rejected: { anneal: 'Heat can distort a soft part and change how it fits.' },
    });
    case 'resin': return pick('post-cure', {
      why: 'A resin print has not reached its properties until it is post-cured.',
      basis: [published('formlabs-cure', 'A printed part reaches its full mechanical properties only after post-curing with light and heat.')],
      rejected: { none: 'An uncured part is weaker and softer than the resin can be.' },
    });
    case 'nylon-powder': return pick('none', {
      why: 'Sintered nylon is used as it comes out of the powder.',
      basis: [thumb('SLS nylon parts are not normally heat treated.')],
      rejected: { anneal: 'Not usual for sintered nylon, and it can distort the part.' },
    });
    case 'molded-plastic': return pick('none', {
      why: 'The part is used as molded.',
      basis: [thumb('Molded plastic parts are not normally heat treated.')],
      rejected: { anneal: 'Only if molded parts turn out to warp or crack in service.' },
    });
    case 'cast-metal': return pick('none', {
      why: 'The part is used as cast. Some casting alloys are heat treated, and the alloy grade is not recorded here.',
      basis: [thumb('Ask the foundry whether the grade it pours is heat treated.')],
      rejected: { anneal: 'Depends on the alloy grade, which is not recorded.' },
    });
    case 'laminate': return pick('none', {
      why: 'A circuit board is not heat treated after fabrication.',
      basis: [thumb('Board laminate is used as fabricated.')],
      rejected: { anneal: 'Heating a finished board risks the laminate and its joints.' },
    });
  }
}

function finish(subject: Subject): Recommendation {
  const { family, facts, wearName, process } = subject;
  const pick = (chosen: string, choice: Pick) => step('finish', chosen, choice);
  switch (family) {
    case 'aluminum': {
      if (wearName || facts.sliding) return pick('anodize-3', {
        why: `${sentence(wearName ? ['its name says it is a wearing part'] : ['it slides on a joint'])}, so it gets the thick, hard anodize.`,
        basis: [standard('mil-8625', 'Type III is hard anodizing of aluminum.'), thumb('Allow for the coating’s thickness on close fits.')],
        rejected: {
          'anodize-2': 'Thinner and softer, so it would wear through where surfaces rub.',
          'as-made': 'Bare aluminum galls and wears where it rubs.',
        },
      });
      return pick('anodize-2', {
        why: 'Anodizing protects the aluminum from corrosion and scratches.',
        basis: [standard('mil-8625', 'Type II is sulfuric acid anodizing of aluminum.'), thumb('Type II anodize is the usual finish for machined aluminum.')],
        rejected: {
          'anodize-3': 'Costs more and changes size more, and nothing recorded says its surfaces wear.',
          'as-made': 'Bare aluminum scratches and dulls.',
          'powder-coat': 'Builds up thickly on fits and threads.',
        },
      });
    }
    case 'mild-steel':
    case 'alloy-steel': {
      const fits = facts.turning || facts.sliding || wearName;
      if (facts.outdoor) return pick('zinc-plate', {
        why: 'The design is used outdoors, so rust protection comes first.',
        basis: [standard('astm-b633', 'electroplated zinc protects iron and steel from corrosion.'), thumb('Choose plating over black oxide where the part gets wet.')],
        rejected: {
          'black-oxide': 'Gives only light protection outdoors.',
          'as-made': 'Bare steel rusts.',
        },
      });
      if (process === 'sheet-metal' && !fits) return pick('powder-coat', {
        why: 'A baked coating protects flat sheet where no close fit depends on it.',
        basis: [published('protolabs-finishing', 'Powder coating is offered as a sheet metal finish.'), thumb('Coat sheet parts that have no close fits.')],
        rejected: {
          'zinc-plate': 'A thinner barrier, with no fit here that needs it thin.',
          'as-made': 'Bare steel rusts.',
        },
      });
      if (fits || family === 'alloy-steel') return pick('black-oxide', {
        why: 'Black oxide leaves fits as machined; keep it oiled against rust.',
        basis: [
          standard('mil-13924', 'black oxide coating of ferrous metals.'),
          published('black-oxide-page', 'Black oxide has no significant dimensional impact and must be impregnated with oil or wax for corrosion resistance.'),
        ],
        rejected: {
          'zinc-plate': 'Adds thickness to fits, and plating hardened steel needs treatment against hydrogen embrittlement.',
          'as-made': 'Bare steel rusts.',
        },
      });
      return pick('zinc-plate', {
        why: 'Zinc is inexpensive rust protection for a part with no close fit recorded.',
        basis: [standard('astm-b633', 'electroplated zinc protects iron and steel from corrosion.'), thumb('Plate general steel parts that have no close fits.')],
        rejected: {
          'black-oxide': 'Protects less against rust.',
          'powder-coat': 'Builds up thickly on fits and threads.',
          'as-made': 'Bare steel rusts.',
        },
      });
    }
    case 'filament': return pick('as-made', {
      why: 'Remove the supports and use it as printed.',
      basis: [thumb('Printed parts work as printed; sanding or paint is for looks.')],
      rejected: { 'bead-blast': 'Softens printed edges and does little for the part.' },
    });
    case 'soft-filament': return pick('as-made', {
      why: 'Remove the supports and use it as printed.',
      basis: [thumb('Trim strings and support marks; a soft part is not sanded smooth.')],
      rejected: { 'bead-blast': 'Tears and roughens a soft surface.' },
    });
    case 'resin': return pick('as-made', {
      why: 'Sand off the support marks; no coating is needed.',
      basis: [thumb('Resin prints are used as printed once supports are cleaned up.')],
      rejected: { 'bead-blast': 'Wears fine detail, which resin is chosen for.' },
    });
    case 'nylon-powder': return pick('bead-blast', {
      why: 'Blasting clears the powder left on the part and in its holes.',
      basis: [published('formlabs-blast', 'Media blasting is recommended to fully depowder an SLS part.')],
      rejected: { 'as-made': 'Powder stays stuck in corners and holes.' },
    });
    case 'molded-plastic': return pick('as-made', {
      why: 'Molded surfaces come out of the mold finished.',
      basis: [thumb('Set the surface texture in the mold rather than coating the part.')],
      rejected: { 'powder-coat': 'Many molding plastics cannot take the curing heat.' },
    });
    case 'cast-metal': return pick('bead-blast', {
      why: 'Blasting clears sand and scale from a casting. Machine the mating faces afterwards.',
      basis: [thumb('Blast sand castings before machining and inspection.')],
      rejected: { 'as-made': 'Sand and scale stay on the surface.' },
    });
    case 'laminate': return pick('as-made', {
      why: 'The board’s surface finish is set in the fabrication order.',
      basis: [thumb('Choose the board finish with the board fabricator.')],
      rejected: { 'powder-coat': 'Would cover pads and connectors.' },
    });
  }
}

/** The smallest face, in mm, that can carry a readable label. */
const MARKABLE_MM = [10, 5] as const;

function marking({ family, process, sizes, part }: Subject): Recommendation {
  const pick = (chosen: string, choice: Pick) => step('marking', chosen, choice);
  if (family === 'laminate') return pick('none', {
    why: 'Board text belongs in the board’s own artwork.',
    basis: [thumb('Put identification in the silkscreen layer of the board design.')],
    rejected: { laser: 'A second operation for what the board’s printing already does.' },
  });
  if (sizes && (sizes[0] < MARKABLE_MM[0] || sizes[1] < MARKABLE_MM[1])) {
    const why = `No face is big enough to read: the part is ${sizes.map(size => Number(size.toPrecision(3))).join(' × ')} mm.`;
    return pick('none', {
      why,
      basis: [thumb(`Do not mark parts with no face of at least ${MARKABLE_MM[0]} × ${MARKABLE_MM[1]} mm.`)],
      rejected: { laser: 'The text would be too small to read.', 'molded-in': 'The text would not form cleanly at this size.' },
    });
  }
  if (process === 'cnc-milling' || process === 'sheet-metal') {
    const anodized = family === 'aluminum';
    return pick('laser', {
      why: 'A laser mark after finishing changes no dimension.',
      basis: [
        ...anodized ? [published('epilog-anodized', 'A laser bleaches anodized aluminum to a contrasting mark without harming the protective layer.')] : [],
        thumb('Mark after finishing, on a face that stays visible once assembled.'),
      ],
      rejected: {
        engrave: 'Cuts through the finish and can raise a burr.',
        'molded-in': 'Milled text adds machining time.',
        none: `Nothing on the part would tell ${part.name} from another version of it.`,
      },
    });
  }
  const formed = process === 'sand-casting' ? 'pattern' : process === 'injection-molding' ? 'mold' : 'print';
  return pick('molded-in', {
    why: `Text modeled into the ${formed} marks every copy with no extra operation.`,
    basis: process === 'sls'
      ? [published('formlabs-fuse-design', 'On Formlabs Fuse printers, engraved text needs a font height of at least 3 mm and embossed text at least 4.5 mm.')]
      : [thumb(formed === 'print' ? 'Model the text at least 5 mm tall so it prints legibly.' : `Cut the text into the ${formed} where it does not obstruct release.`)],
    rejected: {
      laser: 'A separate operation on every part.',
      none: `Nothing on the part would tell ${part.name} from another version of it.`,
    },
  });
}

const tooBig = (sizes: Vec3, volume: Vec3) => [...volume].sort((a, b) => b - a).some((limit, i) => sizes[i] > limit);

/** A plain extrusion thin enough for sheet and much wider than it is thick. */
function sheetThickness(part: PartDocument, sizes: Vec3 | null): number | null {
  const extrude = part.features.find(feature => feature.id === part.body?.featureId);
  if (!sizes || extrude?.kind !== 'extrude' || part.features.filter(isBoss).length > 1 || part.features.some(feature => feature.kind === 'fillet' || feature.kind === 'chamfer')) return null;
  const [low, high] = defaultProfile('sheet-metal').limits.thicknessMm!.value;
  const depth = extrude.depthMm;
  return depth >= low && depth <= high && sizes[1] >= depth * 5 ? depth : null;
}

function processAdvice(part: PartDocument, family: Family, sizes: Vec3 | null): Recommendation | null {
  const material = materials.find(item => item.materialId === part.material?.materialId)!;
  const allowed = material.processes.flatMap(id => catalogProcesses[id] ?? []);
  if (!allowed.length) return null;
  const name = (id: string) => processes[id as ProcessId].name;
  const listed = catalog(`The material catalog lists ${allowed.map(name).join(' and ')} for ${material.name}.`);
  const pick = (chosen: ProcessId, why: string, basis: DecisionBasis[], rejected: Record<string, string>) =>
    recommendation('process', chosen, name, why, basis, rejected);
  const tooling = 'Needs a mold or pattern, which small quantities do not pay back.';

  if (family === 'filament' || family === 'soft-filament' || family === 'resin' || family === 'nylon-powder') {
    const chosen = allowed[0];
    const profile = defaultProfile(chosen as 'fdm');
    const volume = profile.limits.buildVolumeMm!;
    const over = sizes !== null && tooBig(sizes, volume.value);
    return pick(chosen, `${material.name} is printed, with no tooling to pay for.${over ? ` The part is larger than the ${limitText(volume.value, 'mm')} of the generic printer: check yours, or split the part.` : ''}`, [
      listed,
      thumb('Print small quantities; molding pays back only over many copies.'),
      ...over ? [{ kind: 'process-rule' as const, text: `The generic printer prints within ${limitText(volume.value, 'mm')}.`, source: volume.source }] : [],
    ], {
      ...Object.fromEntries(allowed.slice(1).map(id => [id, `Costs more per part than ${name(chosen)}.`])),
      'injection-molding': tooling,
    });
  }

  const thickness = sheetThickness(part, sizes);
  if (thickness !== null && allowed.includes('sheet-metal')) {
    const limit = defaultProfile('sheet-metal').limits.thicknessMm!;
    return pick('sheet-metal', `It is a flat part ${thickness} mm thick, which can be cut from sheet.`, [
      { kind: 'process-rule', text: `The generic sheet profile takes ${limitText(limit.value, 'mm')} sheet.`, source: limit.source },
      thumb('Cut flat parts of one thickness from sheet instead of milling them.'),
    ], {
      'cnc-milling': 'Mills the same flat shape from thicker stock and wastes most of it.',
      'sand-casting': tooling,
    });
  }
  return pick('cnc-milling', `${material.name} is machined from stock, which holds close fits with no tooling.`, [
    listed, thumb('Machine one-off metal parts.'),
  ], {
    ...allowed.includes('sheet-metal') ? { 'sheet-metal': 'It is not a flat part of one sheet thickness.' } : {},
    'sand-casting': tooling,
  });
}

export function recommend(part: PartDocument, facts: FabricationFacts): Advice {
  const none = (problem: string): Advice => ({ process: part.manufacturing?.process ?? null, processAdvice: null, steps: [], problem });
  const family = familyOf(part);
  if (!family) {
    if (part.material?.materialId === 'mat-eva-foam-generic') return none(`${part.material.name} is cut by hand, so there is no process or finish to recommend.`);
    return none(part.material
      ? `There are no recommendations for ${part.material.name}. Choose a catalog material.`
      : 'Set the part’s material first: every recommendation depends on it.');
  }
  const sizes = sizesOf(part);
  const unformed = !part.manufacturing && !isLaminate(part.material?.materialId);
  // Facts recorded before analysis was asked for leave it out, and are taken as they are.
  if (unformed && facts.analysis === null) return { ...none(NEEDS_ANALYSIS), needsAnalysis: true };
  const found = unformed ? processAdvice(part, family, sizes) : null;
  const advised = found && { ...found, why: found.why + analysisNote(facts.analysis, found.chosen) };
  const process = part.manufacturing?.process ?? (isLaminate(part.material?.materialId) ? 'pcb' : advised?.chosen as ProcessId | undefined) ?? null;
  if (!process) return none('No process is listed for this material. Choose one on the part.');
  const subject: Subject = { part, family, process, facts, wearName: WEAR_NAME.test(part.name), sizes };
  return { process, processAdvice: advised, steps: [heatTreatment(subject), finish(subject), marking(subject)] };
}

/** The name of a choice of any aspect. */
export const choiceName = (aspect: FabricationAspect, id: string): string => termOf(aspect, id)?.name ?? id;
