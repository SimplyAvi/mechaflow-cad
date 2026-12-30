import type { AssemblyDocument, CadDocument, Decision, DocumentFile, Frame, Layout, MachineProfile, MeasuredReference, PartDocument, PlaneFeature, PortEnd, Proposal, SketchFeature, Study } from './documents';
import { fittingProblem, spiderGrades } from '../library/fittingStandards';
import { referenceProblem } from '../library/standards';
import { sealSize } from '../library/seals';
import { ARM_REGIONS, BODY_REGIONS, DOCUMENT_SCHEMA_VERSION, LEG_REGIONS, ORIGIN, featureFaces, isModifier, isStandardPart, isBoss, resolvePart, sketchesUsedBy } from './documents';
import { assertShape } from './documentSchema';
import { EARLIER_VERSIONS, upgradeDocumentFile } from './documentUpgrade';
import { closedProfile } from './profile';
import { accepts, satisfied } from './sketchConstraints';
import { entityOf, profileOf } from './sketchGeometry';
import { validateManagedReference } from './managedPaths';

/* The generated schema checks shape (types, ranges, required and unknown fields).
 * What follows it here is what a schema cannot say: identities and references. */

const fail = (message: string): never => { throw Error(message); };
/** A range in a machine profile that runs from high to low, which its shape cannot rule out. */
export function rangeProblem({ limits }: MachineProfile): string | undefined {
  return [limits.layerHeightMm, limits.thicknessMm].some(range => range && range.value[0] > range.value[1])
    ? 'A range runs from its lowest value to its highest.' : undefined;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('Expected a native document object.');
  return value as Record<string, unknown>;
}
function unique(items: { id: string }[]): Set<string> {
  const ids = new Set<string>();
  for (const item of items) { if (ids.has(item.id)) fail(`Duplicate identity: ${item.id}.`); ids.add(item.id); }
  return ids;
}
function json(value: unknown, depth = 0): void {
  if (depth > 40) fail('Document metadata exceeds nesting limit.');
  if (typeof value === 'number' && !Number.isFinite(value)) fail('Non-finite metadata.');
  if (value === null || ['string', 'boolean', 'number'].includes(typeof value)) return;
  if (typeof value !== 'object') fail('Metadata must be JSON data.');
  Object.values(value as object).forEach(v => json(v, depth + 1));
}
function sketch(value: SketchFeature, planeIds: Set<string>): void {
  if ((value.planeId === null) === (value.face === undefined)) fail('A sketch is on one datum plane or on one face.');
  if (value.planeId !== null && !planeIds.has(value.planeId)) fail('Sketch has a missing datum plane.');
  const ids = unique(value.points), entityIds = unique(value.entities);
  if ([...ids, ...entityIds].includes(ORIGIN) || [...entityIds].some(id => ids.has(id))) fail('Sketch identities must be distinct.');
  const dimensionIds = unique(value.dimensions);
  if ([...unique(value.constraints)].some(id => dimensionIds.has(id))) fail('Sketch identities must be distinct.');
  for (const e of value.entities) {
    if (e.kind === 'circle') {
      if (!ids.has(e.center)) fail('Invalid circle.');
      continue;
    }
    if (!ids.has(e.start) || !ids.has(e.end) || e.start === e.end) fail('Invalid sketch endpoint topology.');
    if (e.kind === 'arc' && !ids.has(e.center)) fail('Invalid circular arc.');
  }
  const point = (id: string) => id === ORIGIN || ids.has(id);
  const kind = (id: string) => entityOf(value, id)?.kind;
  for (const d of value.dimensions) {
    const named = d.kind === 'distance' ? point(d.start) && point(d.end) && d.start !== d.end
      : d.kind === 'point-line' ? point(d.point) && kind(d.line) === 'line'
        : d.kind === 'diameter' ? kind(d.entityId) === 'arc' || kind(d.entityId) === 'circle'
          : kind(d.a) === 'line' && kind(d.b) === 'line' && d.a !== d.b;
    if (!named) fail('Unsupported or dangling sketch dimension.');
    if (!satisfied(value, d)) fail('Dimension disagrees with canonical sketch points.');
  }
  for (const c of value.constraints) {
    if (!accepts(value, c.kind, c.refs)) fail('Unsupported or dangling sketch constraint.');
  }
}
/** The same rules as the backend: unique ids, only earlier requirements, well-formed changes. */
function proposals(items: Proposal[]): void {
  unique(items);
  const earlier = new Set<string>();
  for (const proposal of items) {
    if (proposal.requires.some(id => !earlier.has(id))) fail('A proposal may only require an earlier proposal.');
    earlier.add(proposal.id);
    for (const { before, after } of proposal.changes) {
      if (!before && !after) fail('A proposed change needs a before or an after.');
      // A process setup has no identity of its own.
      if (before && after && (before as { id?: string }).id !== (after as { id?: string }).id) fail('A proposed change cannot rename a record identity.');
      json(before); json(after);
    }
  }
}
function frameAxes(frame: Frame | null): void {
  if (!frame) return;
  const { zAxis, xAxis } = frame;
  const off = [Math.hypot(...zAxis) - 1, Math.hypot(...xAxis) - 1, zAxis.reduce((sum, value, i) => sum + value * xAxis[i], 0)];
  if (off.some(value => Math.abs(value) > 1e-6)) fail('Frame axes must be perpendicular unit vectors.');
}
/** Each part or component has at most one study. Targets may dangle: a study reports that itself. */
function studies(items: Study[], subjects: Set<string | null>, what: string): void {
  unique(items);
  const seen = new Set<string | null>();
  for (const study of items) {
    json(study.metadata);
    unique(study.fixtures); unique(study.loads);
    if (!subjects.has(study.instanceId)) fail(`A study must analyze ${what}.`);
    if (seen.has(study.instanceId)) fail('A part has one study.');
    seen.add(study.instanceId);
  }
}
/** A decision outlives its component, so an assembly's need not name one that still exists. */
function decisions(items: Decision[]): void {
  unique(items);
  for (const decision of items) {
    json(decision.metadata);
    const ids = unique(decision.options);
    if (!ids.has(decision.chosenId)) fail('The chosen option must be one of those considered.');
    if (decision.options.some(option => (option.id === decision.chosenId) !== (option.rejectedReason === null))) {
      fail('Every option but the chosen one needs a reason for rejecting it.');
    }
    if ((decision.parameter === null) === (decision.kind === 'parameter')) fail('A parameter decision, and only that, names the parameter.');
    const fabrication = decision.kind === 'fabrication';
    if ((decision.aspect !== undefined) !== fabrication || (decision.basis !== undefined) !== fabrication) {
      fail('A fabrication decision, and only that, names its aspect and its basis.');
    }
    for (const basis of decision.basis ?? []) {
      if ((basis.kind === 'standard' || basis.kind === 'published') && basis.source === null) fail('A standard or a published basis names its source.');
      if ((basis.kind === 'rule-of-thumb' || basis.kind === 'your-choice') && basis.source !== null) fail('A rule of thumb or your own choice cites no source.');
    }
    unique(decision.evidence ?? []);
    for (const item of decision.evidence ?? []) {
      if ((item.kind === 'analysis') !== (item.check !== null)) fail('An analysis names its check, and nothing else does.');
      if ((item.kind === 'hand-calculation') !== (item.steps.length > 0)) fail('A hand calculation shows its steps, and nothing else does.');
    }
    if (decision.options.some(option => option.metrics.some(metric => (metric.basis === 'result') !== (metric.source !== null)))) {
      fail('A result names the run it came from and an estimate has none.');
    }
  }
}
function planeFeature(feature: PlaneFeature, planeIds: Set<string>, sketches: Map<string, SketchFeature>): void {
  const { definition } = feature;
  if (definition.kind === 'offset') {
    if (definition.from.kind === 'plane' && !planeIds.has(definition.from.planeId)) fail('A plane is offset from a datum plane or an earlier plane.');
    return;
  }
  for (const point of definition.points) {
    if (point.kind === 'sketch-point' && !sketches.get(point.sketchId)?.points.some(item => item.id === point.pointId)) {
      fail('A plane goes through a point of an earlier sketch.');
    }
  }
}
function measured(reference: MeasuredReference | undefined): void {
  if (!reference) return;
  unique(reference.readings);
  unique(reference.points);
}
function part(doc: PartDocument): void {
  json(doc.metadata);
  measured(doc.measuredReference);
  doc.managedDependencies?.forEach(validateManagedReference);
  if (doc.origin.some(v => v !== 0)) fail('Part origin is local zero.');
  const planeIds = unique(doc.datumPlanes);
  if (new Set(doc.datumPlanes.map(p => p.plane)).size !== 3) fail('The three default datum planes are required.');
  const featureIds = unique(doc.features);
  const priorSketches = new Map<string, SketchFeature>(), usedSketches = new Set<string>();
  const made = new Set<string>(); // features that make faces, in history order
  const copyable = new Set<string>(); // cuts, holes and patterns, which a pattern can copy
  const planes = new Set(planeIds); // datum planes, then each plane feature as it is made
  let solid: PartDocument['features'][number] | null = null;
  for (const f of doc.features) {
    json(f.metadata);
    if (f.kind === 'sketch') {
      sketch(f, planes);
      if (f.face && !made.has(f.face.featureId)) fail('A sketch is on a face that no earlier feature makes.');
      priorSketches.set(f.id, f);
      continue;
    }
    if (featureFaces(f).some(face => !made.has(face.featureId))) fail('A feature refers to a face that no earlier feature makes.');
    if (f.kind === 'plane') { planeFeature(f, planes, priorSketches); planes.add(f.id); continue; }
    if (f.kind === 'fastener') {
      // A standard part's shape is read from its table, so one the table does not list has none.
      const problem = referenceProblem(f.standard);
      if (problem) fail(problem);
    }
    if (f.kind === 'coupling-seat') {
      const { sizeMm, boreMm } = f.standard;
      const problem = fittingProblem({ component: 'coupling', sizeMm, boreMm, matingBoreMm: boreMm, spider: spiderGrades[0] });
      if (problem) fail(problem);
    }
    if (f.kind === 'seal-groove') {
      if (!sealSize(f.seal)) fail(f.seal.series === 'as568' ? `There is no AS568-${f.seal.dash} O-ring in the table.` : 'That seal cross-section is not in the table.');
      if (f.seal.series === 'cord' && f.placement.on === 'round') fail('A cord gasket sits on a flat face.');
      if (f.placement.on === 'face' && f.placement.path.shape === 'rectangle' && f.seal.series !== 'cord') fail('A rectangular groove takes cord.');
      if (f.squeeze?.minPercent !== undefined && f.squeeze.maxPercent !== undefined && f.squeeze.minPercent >= f.squeeze.maxPercent) fail('The least squeeze is under the most.');
    }
    for (const sketchId of sketchesUsedBy(f)) {
      const source = priorSketches.get(sketchId);
      if (!source) fail('A feature must depend on an earlier sketch.');
      if (usedSketches.has(sketchId)) fail('A sketch drives one feature.');
      usedSketches.add(sketchId);
      closedProfile(profileOf(source!));
      if (f.kind === 'revolve' && !source!.entities.some(entity => entity.id === f.axisId && entity.kind === 'line')) {
        fail(`${f.name} turns about a line of ${source!.name}. Keep that line, or give the revolve another axis first.`);
      }
    }
    if (isModifier(f)) {
      if (!solid || !isBoss(solid)) fail('Cut, hole, fillet and chamfer need an earlier extrusion, revolve or loft.');
      if (f.kind === 'pattern') {
        if (new Set(f.sources).size !== f.sources.length || f.sources.some(id => !copyable.has(id))) fail('A pattern copies earlier cuts, holes and patterns.');
        const about = f.layout.kind === 'mirror' ? f.layout.about : null;
        if (about?.kind === 'plane' && !planes.has(about.planeId)) fail('A mirror is about a datum plane, an earlier plane or a face.');
      }
      if (f.kind === 'cut' || f.kind === 'hole' || f.kind === 'pattern') copyable.add(f.id);
    } else if (f.kind === 'imported-primitive' || f.kind === 'fastener') {
      if (solid) fail('An imported primitive or a standard part is a part’s only solid.');
      solid = f;
    } else {
      // The first one makes the solid, and each later one adds to it.
      if (solid?.kind === 'imported-primitive' || solid?.kind === 'fastener') fail('An imported primitive or a standard part cannot be added to.');
      solid ??= f;
    }
    // A cosmetic thread makes no face of its own.
    if (f.kind !== 'thread') made.add(f.id);
  }
  proposals(doc.proposals);
  for (const change of doc.proposals.flatMap(item => item.changes)) {
    if (change.collection === 'features' && change.after?.kind === 'sketch') sketch(change.after, planes);
    if (change.collection === 'ports' && change.after) frameAxes(change.after.frame);
  }
  if (doc.body === null) { if (solid) fail('Solid feature is missing its body identity.'); }
  else if (doc.body.featureId !== solid?.id) fail('Invalid solid body or feature dependency.');
  studies(doc.studies ?? [], new Set([null]), 'this part');
  decisions(doc.decisions ?? []);
  if (doc.decisions?.some(decision => decision.instanceId !== null)) fail('A part decision has no component.');
  const targets = (doc.studies ?? []).flatMap(study => [...study.fixtures, ...study.loads]).flatMap(record => 'target' in record ? [record.target] : []);
  if (targets.some(target => target.kind === 'mate')) fail('A part study has no mates to bind to.');
  if (doc.manufacturing) {
    if (isStandardPart(doc)) fail('A standard part is bought, not made.');
    if (Math.abs(Math.hypot(...doc.manufacturing.buildDirection) - 1) > 1e-6) fail('A build direction is a unit vector.');
    if ('machine' in doc.manufacturing && doc.manufacturing.machine) {
      if (doc.manufacturing.machine.process !== doc.manufacturing.process) fail('The machine profile is for another process.');
      const backwards = rangeProblem(doc.manufacturing.machine);
      if (backwards) fail(backwards);
    }
  }
  if (doc.drawing) {
    if (isStandardPart(doc)) fail('A standard part is not drawn for manufacture.');
    if (new Set(doc.drawing.hidden).size !== doc.drawing.hidden.length) fail('A dimension is left off once.');
    if (new Set(doc.drawing.tolerances.map(item => item.dimension)).size !== doc.drawing.tolerances.length) fail('A dimension has one tolerance.');
  }
  if (doc.fabrication) {
    if (doc.fabrication.length && isStandardPart(doc)) fail('A standard part is bought, not made.');
    unique(doc.fabrication);
  }
  unique(doc.ports);
  for (const port of doc.ports) {
    json(port.metadata); frameAxes(port.frame);
    if (port.face && !featureIds.has(port.face.featureId)) fail('Port face refers to a missing feature.');
  }
}
/** Nets and cable routes name electrical ports and pins that exist. */
function wiring(doc: AssemblyDocument, placed: Map<string, PartDocument>): void {
  const electricalPort = (end: PortEnd, what: string) => {
    const target = placed.get(end.instanceId);
    if (!target) fail(`${what} refers to a missing instance.`);
    const port = target!.ports.find(item => item.id === end.portId);
    if (port?.kind !== 'electrical') fail(`${what} needs an electrical port on the instance.`);
    return port!;
  };
  unique(doc.nets);
  const wired = new Set<string>();
  for (const net of doc.nets) {
    json(net.metadata);
    const connectors = new Set<string>();
    for (const end of net.pins) {
      if (!electricalPort(end, 'Net').pins.includes(end.pin)) fail(`Net ${net.name} uses a pin ${end.pin} that its connector does not have.`);
      const pin = JSON.stringify([end.instanceId, end.portId, end.pin]), connector = JSON.stringify([end.instanceId, end.portId]);
      if (wired.has(pin)) fail('A pin belongs to one net.');
      if (connectors.has(connector)) fail('A net takes one pin from each connector.');
      wired.add(pin);
      connectors.add(connector);
    }
  }
  const left = new Set<string>();
  for (const unused of doc.unusedPins ?? []) {
    if (!electricalPort(unused, 'Unused pin').pins.includes(unused.pin)) fail(`An unused pin ${unused.pin} is not a pin of its connector.`);
    const pin = JSON.stringify([unused.instanceId, unused.portId, unused.pin]);
    if (wired.has(pin)) fail('A pin on a net is not unused.');
    if (left.has(pin)) fail('A pin is marked unused once.');
    if (!unused.reason.trim()) fail('An unused pin says why.');
    left.add(pin);
  }
  unique(doc.routes);
  const runs = new Set<string>();
  for (const route of doc.routes) {
    json(route.metadata);
    const ends = route.ends.map(end => { electricalPort(end, 'Cable route'); return JSON.stringify([end.instanceId, end.portId]); }).sort();
    if (ends[0] === ends[1]) fail('A cable route joins two different connectors.');
    if (runs.has(ends.join())) fail('Two cable routes join the same connectors.');
    runs.add(ends.join());
    if (route.via?.some(point => !placed.has(point.instanceId))) fail('Cable route passes a missing instance.');
  }
}
function layout({ points, standIns, cables }: Layout): void {
  const pointIds = unique(points);
  unique(standIns);
  unique(cables);
  for (const { shape, kgPerMetre } of standIns) {
    if (kgPerMetre !== undefined && shape.kind !== 'link') fail('A mass for each metre belongs to a link.');
    if (shape.kind === 'link') {
      if (shape.from === shape.to || !pointIds.has(shape.from) || !pointIds.has(shape.to)) fail('A link joins two different points of the layout.');
      if (shape.hollow && !(shape.hollow.wallMm <= shape.hollow.outerMm / 2)) fail('A tube wall is at most half its outside diameter.');
    } else if (!pointIds.has(shape.atId)) fail('An envelope stands on a point of the layout.');
  }
  for (const point of points) {
    if (point.joint && Math.abs(Math.hypot(...point.joint.axis) - 1) > 1e-6) fail('A joint axis is a unit vector.');
  }
  const wound = new Set<string>();
  for (const cable of cables) {
    if (cable.drive) {
      const joint = points.find(point => point.id === cable.drive!.pointId)?.joint;
      if (joint?.kind !== 'turns') fail('A cable is wound by a turning joint of the layout.');
      if (wound.has(cable.drive.pointId)) fail('A joint winds one cable.');
      wound.add(cable.drive.pointId);
      if (!(cable.drive.drumDiameterMm > 0 && cable.drive.drumDiameterMm <= 10000)) fail('A cable drum is from 0 to 10,000 mm across.');
    }
    if (cable.via.some((id, i) => !pointIds.has(id) || id === cable.via[i - 1])) fail('A cable runs between different points of the layout.');
    const fitted = (cable.fittings ?? []).map(fitting => fitting.pointId);
    if (new Set(fitted).size !== fitted.length || fitted.some(id => !cable.via.includes(id))) fail('A cable fitting is at one point the cable runs through.');
  }
}
function assembly(doc: AssemblyDocument): void {
  json(doc.metadata);
  measured(doc.measuredReference);
  measured(doc.otherReference);
  doc.managedDependencies?.forEach(validateManagedReference);
  const requirementIds = unique(doc.brief?.requirements ?? []);
  unique(doc.referenceLinks ?? []);
  const cited = new Set<string>();
  for (const link of doc.referenceLinks ?? []) {
    if (!requirementIds.has(link.requirementId)) fail('Reference link names a missing requirement.');
    const key = JSON.stringify([link.requirementId, link.reference.entryId]);
    if (cited.has(key)) fail('A requirement is linked to the same reference twice.');
    cited.add(key);
    if (link.state !== 'not-checked' && !link.reason.trim()) fail('A recorded compliance state needs a reason.');
  }
  const versions = new Set<string>(), definitions = new Map<string, string>();
  for (const p of doc.parts) {
    part(p);
    if (definitions.has(p.id) && definitions.get(p.id) !== p.definitionId) fail('A document identity cannot change its part definition identity.');
    definitions.set(p.id, p.definitionId);
    const key = JSON.stringify([p.id, p.versionId]);
    if (versions.has(key)) fail('Duplicate pinned part version.'); versions.add(key);
  }
  const instanceIds = unique(doc.instances), placed = new Map<string, PartDocument>();
  for (const i of doc.instances) {
    json(i.metadata);
    if (i.reference.managed) validateManagedReference(i.reference.managed);
    const resolved = resolvePart(doc, i.reference);
    if (!resolved.body) fail('Assembly instance references an empty part.');
    placed.set(i.id, resolved);
  }
  studies(doc.studies ?? [], new Set(placed.keys()), 'a component of this assembly');
  decisions(doc.decisions ?? []);
  unique(doc.assumptions ?? []);
  unique(doc.mates);
  for (const mate of doc.mates) {
    json(mate.metadata);
    if (mate.ends[0].instanceId === mate.ends[1].instanceId) fail('A mate joins two different instances.');
    for (const end of mate.ends) {
      const target = placed.get(end.instanceId);
      frameAxes(end.frame);
      if (!target) fail('Mate refers to a missing instance.');
      if (end.portId !== null && !target!.ports.some(port => port.id === end.portId)) fail('Mate refers to a missing port.');
    }
    for (const range of [mate.limits?.translationMm, mate.limits?.rotationRad]) {
      if (range && range[0] > range[1]) fail('Mate limits must be [minimum, maximum].');
    }
    if (mate.drive && mate.motion !== 'driven') fail('Only a driven mate carries a drive.');
    for (const range of [mate.drive?.translationMm, mate.drive?.rotationRad]) {
      if (range && range[0] > range[1]) fail('A drive range must be [minimum, maximum].');
    }
    if (mate.coupling && mate.kind !== 'slider') fail('Only a slider follows a pinion.');
    if (mate.coupling && mate.coupling.mateId === mate.id) fail('A mate cannot follow itself.');
  }
  for (const mate of doc.mates) {
    if (!mate.coupling) continue;
    const leader = doc.mates.find(item => item.id === mate.coupling!.mateId);
    if (!leader || leader.kind !== 'revolute') fail('A slider follows the turn of a revolute mate in this assembly.');
    if (leader!.coupling) fail('The mate a slider follows is not itself a follower.');
  }
  if (doc.graspPoint && !placed.has(doc.graspPoint.instanceId)) fail('The grasp point is on a component of this assembly.');
  if (doc.wristControl) {
    const { handSensorId, forearmSensorId, openAboveRad, closeBelowRad } = doc.wristControl;
    if (!placed.has(handSensorId) || !placed.has(forearmSensorId) || handSensorId === forearmSensorId) fail('A wrist control reads two different components of this assembly.');
    if (!(openAboveRad > closeBelowRad)) fail('The wrist angle that opens the hand is above the one that closes it.');
  }
  if (doc.person) {
    const { regions, arms, legs } = doc.person;
    if (regions.some((region, index) => index > 0 && BODY_REGIONS.indexOf(region) <= BODY_REGIONS.indexOf(regions[index - 1]))) fail('The regions of the body are each named once, from the head down.');
    if ((arms === null) !== !regions.some(region => ARM_REGIONS.includes(region))) fail('A design for a person has a side for the arms when any of its regions is an arm region, and only then.');
    if ((legs === null) !== !regions.some(region => LEG_REGIONS.includes(region))) fail('A design for a person has a side for the legs when any of its regions is a leg region, and only then.');
  }
  if (doc.liftLoadKg !== undefined && !(doc.liftLoadKg > 0 && doc.liftLoadKg <= 1000)) fail('The load in the hand is more than nothing and at most a tonne.');
  if (doc.layout) layout(doc.layout);
  wiring(doc, placed);
  unique(doc.nodes);
  const subassemblies = new Set<string>();
  for (const node of doc.nodes) {
    json(node.metadata);
    if (node.parentId !== null && !subassemblies.has(node.parentId)) fail('A system node sits under an earlier subassembly.');
    if ((node.part === null) !== (node.kind === 'subassembly')) fail('A part node refers to a part and a subassembly does not.');
    if (node.part) resolvePart(doc, node.part);
    else subassemblies.add(node.id);
  }
  proposals(doc.proposals);
  for (const change of doc.proposals.flatMap(item => item.changes)) {
    if (change.collection === 'parts' && change.after) part(change.after);
    if (change.collection === 'mates') change.after?.ends.forEach(end => frameAxes(end.frame));
  }
  unique(doc.relationships);
  for (const r of doc.relationships) {
    json(r.metadata);
    if (r.instanceIds.some(id => !instanceIds.has(id))) fail('Unsupported or dangling assembly relationship.');
  }
}
export function validateDocument(value: unknown): asserts value is CadDocument {
  const kind = object(value).kind;
  if (kind !== 'part' && kind !== 'assembly') fail('Unsupported document kind.');
  assertShape(kind === 'part' ? 'PartDocument' : 'AssemblyDocument', value);
  if (kind === 'part') part(value as PartDocument); else assembly(value as AssemblyDocument);
}
/** Read a current or earlier document file into a detached, validated current one. */
export function openDocument(value: unknown): DocumentFile {
  const input = object(value);
  if (input.format !== 'mechaflow-cad.document' || ![...EARLIER_VERSIONS, DOCUMENT_SCHEMA_VERSION].includes(input.schema_version as string)) {
    fail('Open a native version 1 or 2 .mfpart.json or .mfassembly.json document.');
  }
  // Validate everything before returning a detached candidate; caller installation remains atomic.
  json(input);
  const file = upgradeDocumentFile(input);
  validateDocument(file.document);
  assertShape('DocumentFile', file);
  return structuredClone(file) as unknown as DocumentFile;
}
export function saveDocument(document: CadDocument, original?: DocumentFile): DocumentFile {
  if (original && original.document.id !== document.id) fail('Cannot reuse another document envelope.');
  return openDocument({ ...(original ? structuredClone(original) : {}), format: 'mechaflow-cad.document', schema_version: DOCUMENT_SCHEMA_VERSION, document, metadata: original?.metadata ?? {}, extensions: original?.extensions ?? {} });
}
export function parseDocument(text: string): DocumentFile {
  if (new TextEncoder().encode(text).length > 10 * 1024 * 1024) fail('Native document exceeds 10 MB.');
  return openDocument(JSON.parse(text));
}
/** Edit a detached candidate and validate it before anyone can see it. */
export function editDocument<T extends CadDocument>(document: T, update: (draft: T) => void): T {
  const draft = structuredClone(document); update(draft); validateDocument(draft); return draft;
}
