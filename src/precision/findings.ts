/* What the process rules say about one part: each rule that applies, the value measured on
 * its solid, the limit, and where the limit comes from. Nothing here is stored; it is worked
 * out from the document each time. A rule the model cannot answer yet says so rather than
 * passing. */

import type { KernelFace } from '../kernel/types';
import { faceKey } from '../kernel/references';
import { excessText, sizeCheck } from '../print/printerFit';
import { isMoldSetup, isPrintSetup, isSwept, type LimitSource, type MachineProfile, type ManufacturingSetup, type PartDocument } from './documents';
import { createGeometry, type Vec3 } from './model';
import { profileEntities } from './sketchGeometry';
import { needsKernel, solidFeature, type Rebuilt } from './partSolid';
import { buildFit, draft, overhangs, sharpInsideCorners, thickestSection, thinnestWall, type Mesh } from './printChecks';
import { isBuiltInProfile, isMetal, limitText, machineFor, materialName, moldRules, processes, type MoldRules } from './processRules';

export interface CheckedSolid {
  mesh: Mesh;
  /** The kernel's named faces and their triangles, where it has built them. */
  faces: KernelFace[];
}

/** The part's solid as triangles, or why there is none to check. */
export function solidToCheck(part: PartDocument, rebuilt: Rebuilt): CheckedSolid | { problem: string } | { building: true } {
  if (!part.body) return { problem: 'Model this part to check it.' };
  const base = part.features.find(feature => feature.id === part.body!.featureId);
  if (base?.kind === 'imported-primitive' && base.primitive.kind === 'stack') return { problem: 'This imported shape is made of overlapping pieces, so it cannot be checked.' };
  const exact = rebuilt(part);
  if (exact) return { mesh: exact.solid, faces: exact.solid.faces };
  if (needsKernel(part) || base?.kind === 'extrude') return { building: true };
  const geometry = createGeometry(solidFeature(part)!);
  const mesh = { positions: geometry.getAttribute('position').array.slice(), indices: geometry.getIndex()?.array.slice() ?? null };
  geometry.dispose();
  return { mesh, faces: [] };
}

export type FindingState = 'ok' | 'warning' | 'info' | 'not-needed' | 'not-checked';
export interface Finding {
  /** The rule, unique among a part's findings. */
  id: string;
  title: string;
  state: FindingState;
  detail: string;
  measured: string | null;
  limit: string | null;
  /** Where the limit comes from: null if the user entered it, absent if no page states it. */
  source?: LimitSource | null;
  /** What the limit rests on instead, where it is no published figure. */
  basis?: string;
  note?: string;
  /** Keys of the faces concerned, the largest first. */
  faces: string[];
}

const number = (value: number) => Number(value.toPrecision(3));
const mm = (value: number) => `${number(value)} mm`;
const degrees = (value: number) => `${Number(value.toFixed(1))}°`;
const box = (size: readonly number[]) => `${size.map(number).join(' × ')} mm`;
// A mesh sits a hair inside a curved surface.
const MESH_MM = 0.005;

interface Measured { state: FindingState; detail: string; measured?: string | null; faces?: string[] }
interface Cited { value: unknown; source: LimitSource | null; note?: string }

/** A finding held against a limit, which brings its source with it. */
const against = (id: string, title: string, limit: Cited | null, limitShown: string | null, found: Measured): Finding => ({
  id, title, state: found.state, detail: found.detail, measured: found.measured ?? null, limit: limitShown, faces: found.faces ?? [],
  ...limit ? { source: limit.source, ...limit.note ? { note: limit.note } : {} } : {},
});

function facesAt(solid: CheckedSolid, triangles: number[]): string[] {
  const chosen = new Set(triangles);
  return solid.faces.filter(face => Array.from({ length: face.triangleCount }, (_, i) => face.triangleStart + i).some(triangle => chosen.has(triangle)))
    .sort((a, b) => b.areaMm2 - a.areaMm2).map(face => faceKey(face.ref));
}

/** The round holes the part's own features make, with the depth where the model states it. */
export function roundHoles(part: PartDocument): { diameterMm: number; depthMm: number | null }[] {
  const extrude = part.features.find(feature => feature.id === part.body?.featureId);
  if (!extrude || !isSwept(extrude)) return [];
  // How deep a through hole goes is stated only by the first extrusion it goes through.
  const depth = extrude.kind === 'extrude' ? extrude.depthMm : null;
  return part.features.flatMap(feature => {
    if (feature.kind === 'hole') {
      // A hole through all from a side face is as deep as the part is there, which is not stated.
      const through = feature.face.featureId === extrude.id && ['start', 'end'].includes(feature.face.face) ? depth : null;
      return [{ diameterMm: feature.diameterMm, depthMm: feature.depthMm ?? through }];
    }
    if (feature.kind !== 'extrude' && feature.kind !== 'cut') return [];
    const sketch = part.features.find(item => item.id === feature.sketchId);
    if (sketch?.kind !== 'sketch') return [];
    const circles = profileEntities(sketch).flatMap(entity => entity.kind === 'circle' ? [entity.radius * 2] : []);
    const edges = profileEntities(sketch).length - circles.length;
    // A circle inside an outline is a hole through the extrusion, and an island in a cut.
    // With no edges the largest circle is the outline: the part itself, or the hole a cut makes.
    const inner = circles.sort((a, b) => b - a).slice(edges ? 0 : 1);
    const holes = feature.kind === 'extrude' ? inner : !edges && circles.length === 1 ? circles : [];
    const depthMm = feature.kind === 'extrude' ? feature.depthMm : feature.depthMm ?? depth;
    return holes.map(diameterMm => ({ diameterMm, depthMm }));
  });
}

interface Subject { part: PartDocument; solid: CheckedSolid; setup: ManufacturingSetup; name: string }

const materialOf = (part: PartDocument) => part.material?.materialId ?? null;

function fitFinding({ solid, setup }: Subject, title: string, limit: Cited & { value: Vec3 }, remedy: string): Finding {
  const { sizeMm, fits } = buildFit(solid.mesh, setup.buildDirection, limit.value);
  const placed = isPrintSetup(setup) ? 'this way up' : 'in this direction';
  return against('fit', title, limit, `within ${box(limit.value)}`, {
    state: fits ? 'ok' : 'warning', measured: box(sizeMm),
    detail: fits ? `${box(sizeMm)} ${placed}, inside ${box(limit.value)}.`
      : `${box(sizeMm)} ${placed} does not fit ${box(limit.value)}. ${remedy}`,
  });
}

/** `remedy` follows only a wall that is too thin; `context` follows either verdict. */
/** A printer is also asked whether the part fits turned or stood another way. */
function printFitFinding({ solid, setup }: Subject, machine: MachineProfile, limit: Cited & { value: Vec3 }): Finding {
  const { status, restand, how, sizeMm, excess } = sizeCheck(solid.mesh, setup.buildDirection, limit.value);
  // A printer of the user's own is named, since it may have been picked for them.
  const within = isBuiltInProfile(machine.id) ? box(limit.value) : `${box(limit.value)} of ${machine.name}`;
  return against('fit', 'Fits the printer', limit, `within ${box(limit.value)}`, {
    state: status === 'no' || restand ? 'warning' : 'ok', measured: box(sizeMm),
    detail: status === 'fits' ? `${box(sizeMm)} this way up, inside ${within}.`
      : status === 'no' ? `${box(sizeMm)} does not fit ${within} any way up checked: ${excess.map(excessText).join('; ')}. Print setup lists what can be done.`
        : restand ? `This way up does not fit ${within}. It fits only rotated: ${how}. Change the build direction to that.`
          : `Fits only rotated: ${how}, inside ${within}. The print file is turned that way.`,
  });
}

function wallFinding({ solid, name }: Subject, limit: Cited & { value: number }, context = '', remedy = ''): Finding {
  const thin = thinnestWall(solid.mesh);
  const tooThin = thin !== null && thin.thicknessMm < limit.value - MESH_MM;
  return against('wall', 'Wall thickness', limit, `at least ${mm(limit.value)}`, {
    state: tooThin ? 'warning' : 'ok', measured: thin ? mm(thin.thicknessMm) : null,
    faces: tooThin ? facesAt(solid, [thin.triangle]) : [],
    detail: tooThin
      ? `About ${mm(thin.thicknessMm)} at the thinnest, under the ${mm(limit.value)} limit for ${name}. It may not be made, or may break.${remedy}${context}`
      : `No wall under ${mm(limit.value)} found${thin ? `; the thinnest sampled is ${mm(thin.thicknessMm)}` : ''}.${context}`,
  });
}

function holeFinding(holes: { diameterMm: number }[], limit: Cited & { value: number }, name: string, shown = `at least ${mm(limit.value)}`): Finding {
  const smallest = holes.length ? Math.min(...holes.map(hole => hole.diameterMm)) : null;
  const small = smallest !== null && smallest < limit.value - MESH_MM;
  return against('hole', 'Hole size', limit, shown, {
    state: small ? 'warning' : 'ok', measured: smallest === null ? 'no round holes' : mm(smallest),
    detail: smallest === null ? 'No round holes to check.'
      : small ? `The smallest hole is ${mm(smallest)}, under the ${mm(limit.value)} limit for ${name}. Enlarge it, or drill it afterwards.`
        : `The smallest hole is ${mm(smallest)}.`,
  });
}

function materialFinding({ part }: Subject, machine: MachineProfile): Finding[] {
  const material = materialOf(part);
  if (!machine.materials.length) return [];
  const listed = machine.materials.map(materialName).join(', ');
  const usable = material !== null && machine.materials.includes(material);
  return [{
    id: 'material', title: 'Material', faces: [], measured: part.material?.name ?? 'none assigned', limit: listed,
    // Which materials go with a built-in machine is the app's own choice, not a vendor's list.
    ...isBuiltInProfile(machine.id) ? { basis: 'MechaFlow’s list for this profile, not a vendor’s' } : { source: null },
    state: material === null ? 'not-checked' : usable ? 'ok' : 'warning',
    detail: material === null ? 'No material is assigned.'
      : usable ? `${part.material!.name} is listed for ${machine.name}.` : `${part.material!.name} is not listed for ${machine.name}.`,
  }];
}

function printRules(subject: Subject, machine: MachineProfile): Finding[] {
  const { part, solid, setup, name } = subject, { limits } = machine, found: Finding[] = [];
  if (limits.buildVolumeMm) found.push(printFitFinding(subject, machine, limits.buildVolumeMm));
  if (limits.minWallMm) {
    const wall = limits.minWallMm.value, nozzle = limits.nozzleMm?.value;
    // A filament wall is laid as lines side by side, so its width comes in line widths.
    const lines = nozzle ? Math.ceil(wall / nozzle - 1e-6) : 0;
    const thicken = nozzle && lines > 1
      ? ` Thicken it to ${mm(lines * nozzle)} or more: ${lines} lines of the ${mm(nozzle)} nozzle.`
      : ` Thicken it to ${mm(wall)} or more.`;
    found.push(wallFinding(subject, limits.minWallMm, '', thicken));
  }
  const lean = limits.maxOverhangDeg;
  if (lean && lean.value === null) {
    found.push(against('overhang', 'Overhangs', lean, 'no support needed', { state: 'not-needed', detail: `${name} prints in a bed of powder, which holds overhangs without supports.` }));
  } else if (lean) {
    const hanging = overhangs(solid.mesh, setup.buildDirection, lean.value!);
    const needs = hanging.areaMm2 > 0.5;
    found.push(against('overhang', 'Overhangs', lean, `${degrees(lean.value!)} from vertical`, {
      state: needs ? 'warning' : 'ok', faces: needs ? facesAt(solid, hanging.triangles) : [],
      measured: hanging.steepestDeg > 0.05 ? `${degrees(hanging.steepestDeg)} from vertical` : 'nothing overhangs',
      detail: needs
        ? `${number(hanging.areaMm2)} mm² leans more than ${lean.value}° from vertical and needs support, or another way up.`
        : `Nothing leans more than ${lean.value}° from vertical, so no support is expected.`,
    }));
  }
  const layers = limits.layerHeightMm;
  if (layers && 'layerHeightMm' in setup) {
    const [low, high] = layers.value, height = setup.layerHeightMm;
    const outside = height < low - 1e-9 || height > high + 1e-9;
    found.push(against('layer-height', 'Layer height', layers, limitText(layers.value, 'mm'), {
      state: outside ? 'warning' : 'ok', measured: mm(height),
      detail: outside ? `${mm(height)} layers are outside what ${machine.name} prints.` : `${mm(height)} layers are within what ${machine.name} prints.`,
    }));
  }
  if ('layerHeightMm' in setup) found.push(wholeLayers(solid, setup.buildDirection, setup.layerHeightMm));
  if (limits.minHoleMm) found.push(holeFinding(roundHoles(part), limits.minHoleMm, name));
  return [...found, ...materialFinding(subject, machine)];
}

/** A print's height comes in whole layers, so any other height is rounded to one. */
function wholeLayers(solid: CheckedSolid, up: Vec3, layer: number): Finding {
  const height = buildFit(solid.mesh, up, [1e9, 1e9, 1e9]).sizeMm[2];
  const count = height / layer, whole = Math.abs(count - Math.round(count)) * layer < MESH_MM;
  const at = (layers: number) => mm(Number((layers * layer).toFixed(3)));
  return {
    id: 'layers', title: 'Whole layers', faces: [], limit: null,
    state: whole ? 'ok' : 'info', measured: `${mm(height)} tall`,
    detail: whole ? `${mm(height)} is ${Math.round(count)} layers of ${mm(layer)}.`
      : `${mm(height)} is not a whole number of ${mm(layer)} layers, so the top prints at ${at(Math.floor(count))} or ${at(Math.ceil(count))}. Round the height if it matters.`,
  };
}

function machiningRules(subject: Subject, machine: MachineProfile): Finding[] {
  const { part, solid, setup, name } = subject, { limits } = machine, found: Finding[] = [];
  if (limits.buildVolumeMm) found.push(fitFinding(subject, 'Fits the machine', limits.buildVolumeMm, 'Split it or use a larger machine.'));
  const material = materialOf(part), metal = material !== null && isMetal(material);
  const wall = metal ? limits.minWallMetalMm : limits.minWallPlasticMm;
  if (wall) found.push(wallFinding(subject, wall, material === null ? ' No material is assigned, so the limit for plastics applies.' : ''));
  const holes = roundHoles(part);
  if (limits.minHoleMm) found.push(holeFinding(holes, limits.minHoleMm, name));
  const ratio = limits.maxHoleDepthRatio;
  if (ratio) {
    const deep = Math.max(0, ...holes.flatMap(hole => hole.depthMm === null ? [] : [hole.depthMm / hole.diameterMm]));
    const over = deep > ratio.value + 0.01;
    found.push(against('hole-depth', 'Hole depth', ratio, `at most ${number(ratio.value)} × diameter`, {
      state: over ? 'warning' : 'ok', measured: deep ? `${number(deep)} × diameter` : 'no holes of stated depth',
      detail: over ? `A hole is ${number(deep)} times as deep as it is wide. Long drills wander: shorten or widen it.`
        : deep ? `The deepest hole is ${number(deep)} times as deep as it is wide.` : 'No hole of stated depth to check.',
    }));
  }
  const corner = limits.cornerRadiusDepthRatio;
  if (corner) {
    const sharp = sharpInsideCorners(solid.mesh, setup.buildDirection);
    const deepest = Math.max(0, ...sharp.map(item => item.depthMm));
    found.push(against('corner', 'Inside corners', corner, `radius at least ${number(corner.value)} × depth`, {
      state: sharp.length ? 'warning' : 'ok', faces: facesAt(solid, sharp.flatMap(item => item.triangles)),
      measured: sharp.length ? `${sharp.length} with no radius` : 'none sharp',
      detail: sharp.length
        ? `${sharp.length} inside ${sharp.length === 1 ? 'corner is' : 'corners are'} sharp along the tool direction, up to ${mm(deepest)} deep. A round cutter leaves a radius: fillet ${sharp.length === 1 ? 'it' : 'them'} at about ${mm(deepest * corner.value)}.`
        : 'No sharp inside corner runs along the tool direction.',
    }));
  }
  return [...found, ...materialFinding(subject, machine)];
}

function sheetRules(subject: Subject, machine: MachineProfile): Finding[] {
  const { part, solid, setup, name } = subject, { limits } = machine, found: Finding[] = [];
  // With no bends modeled, the part is a flat blank and its height along the chosen direction its thickness.
  const [, , thickness] = buildFit(solid.mesh, setup.buildDirection, limits.buildVolumeMm?.value ?? [1e9, 1e9, 1e9]).sizeMm;
  if (limits.buildVolumeMm) found.push(fitFinding(subject, 'Fits the sheet', limits.buildVolumeMm, 'Check the sheet direction, or split it.'));
  const range = limits.thicknessMm;
  if (range) {
    const [low, high] = range.value;
    const outside = thickness < low - MESH_MM || thickness > high + MESH_MM;
    found.push(against('thickness', 'Sheet thickness', range, limitText(range.value, 'mm'), {
      state: outside ? 'warning' : 'ok', measured: mm(thickness),
      detail: outside ? `${mm(thickness)} is not a sheet this process stocks. Draw the flat blank at sheet thickness, or pick another process.`
        : `A flat blank ${mm(thickness)} thick.`,
    }));
  }
  const ratio = limits.minHoleThicknessRatio;
  if (ratio) {
    const least = ratio.value * thickness;
    found.push(holeFinding(roundHoles(part), { ...ratio, value: least }, name, `at least ${number(ratio.value)} × thickness (${mm(least)})`));
  }
  const unbent = (id: string, title: string, limit: Cited, shown: string) => against(id, title, limit, shown, {
    state: 'not-checked', detail: 'Bends cannot be modeled yet, so this is not checked.',
  });
  if (limits.minFlangeThicknessRatio) found.push(unbent('flange', 'Flange length', limits.minFlangeThicknessRatio, `at least ${number(limits.minFlangeThicknessRatio.value)} × thickness`));
  if (limits.bendRadiusMm) found.push(unbent('bend', 'Bend radius', limits.bendRadiusMm, `at least ${mm(limits.bendRadiusMm.value)}`));
  return [...found, ...materialFinding(subject, machine)];
}

function moldingRules(subject: Subject, rules: MoldRules, feedstockId: string): Finding[] {
  const { part, solid, setup } = subject, found: Finding[] = [];
  const feedstock = rules.feedstocks.find(item => item.id === feedstockId);
  if (rules.maxSizeMm) found.push(fitFinding(subject, 'Fits the mold machine', rules.maxSizeMm, 'Split it or use a larger press.'));

  const pull = setup.buildDirection, limit = rules.draftDeg;
  const tilt = draft(solid.mesh, pull, limit.value, solid.faces);
  const stuck = tilt.triangles.length > 0;
  found.push(against('draft', 'Draft', limit, `at least ${degrees(limit.value)}`, {
    state: stuck ? 'warning' : 'ok', measured: tilt.minDeg === null ? null : degrees(tilt.minDeg),
    faces: stuck ? facesAt(solid, tilt.triangles) : [],
    detail: stuck
      ? `${solid.faces.length ? `${tilt.faces} ${tilt.faces === 1 ? 'face has' : 'faces have'}` : 'Side walls have'} less than ${degrees(limit.value)} of draft along the pull, so the part would drag in the mold. Draft features cannot be modeled yet: try another pull direction, or allow for it when the mold is made.`
      : `Every face has at least ${degrees(limit.value)} of draft along the pull. Undercuts are not checked.`,
  }));

  if (!feedstock) {
    found.push({ id: 'feedstock', title: rules.feedstockLabel, state: 'not-checked', measured: feedstockId, limit: null, faces: [], detail: 'There are no rules for this choice. Pick another under setup.' });
    return found;
  }
  found.push(wallFinding(subject, feedstock.minWallMm));
  if (feedstock.maxWallMm) {
    const most = feedstock.maxWallMm, thick = thickestSection(solid.mesh);
    const heavy = thick !== null && thick.thicknessMm > most.value * 1.03;
    found.push(against('thick', 'Thickest section', most, `at most ${mm(most.value)}`, {
      state: heavy ? 'warning' : 'ok', measured: thick ? mm(thick.thicknessMm) : null,
      faces: heavy ? facesAt(solid, [thick.triangle]) : [],
      detail: heavy ? `About ${mm(thick.thicknessMm)} at the heaviest, over the ${mm(most.value)} limit for ${feedstock.name}. It would sink or void: core it out.`
        : `Nothing heavier than ${mm(most.value)} found.`,
    }));
  }
  const shrink = feedstock.shrinkagePercent;
  if (shrink) {
    const [low, high] = shrink.value, longest = Math.max(...buildFit(solid.mesh, pull, [1e9, 1e9, 1e9]).sizeMm);
    const percent = low === high ? `${low}%` : `${low} to ${high}%`;
    const grown = (value: number) => Number((longest * (1 + value / 100)).toFixed(2));
    found.push(against('shrinkage', 'Shrinkage', shrink, percent, {
      state: 'info', measured: `longest side ${mm(longest)}`,
      detail: `${feedstock.name} shrinks ${percent} as it cools. Make the ${setup.process === 'sand-casting' ? 'pattern' : 'mold'} that much larger: ${mm(longest)} becomes ${low === high ? `${grown(low)}` : `${grown(low)} to ${grown(high)}`} mm.`,
    }));
  }
  const other = rules.feedstocks.find(item => item.materialIds.includes(materialOf(part) ?? ''));
  if (other && !feedstock.materialIds.includes(materialOf(part)!)) {
    found.push({
      id: 'material', title: 'Material', state: 'warning', measured: part.material!.name, limit: feedstock.name, basis: 'Your choice under setup', faces: [],
      detail: `The part’s material is ${part.material!.name}, but these rules are for ${feedstock.name}.`,
    });
  }
  return found;
}

/** Every rule of the part's process, against its solid. Empty with no process chosen. */
export function findingsFor(part: PartDocument, solid: CheckedSolid): Finding[] {
  const setup = part.manufacturing;
  if (!setup) return [];
  const subject: Subject = { part, solid, setup, name: processes[setup.process].shortName };
  if (isMoldSetup(setup)) {
    return moldingRules({ ...subject, name: processes[setup.process].name }, moldRules(setup.process), setup.feedstock);
  }
  const machine = machineFor(setup);
  if (setup.process === 'cnc-milling') return machiningRules(subject, machine);
  if (setup.process === 'sheet-metal') return sheetRules(subject, machine);
  return printRules(subject, machine);
}
