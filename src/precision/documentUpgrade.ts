/* Reader for earlier document versions. Mirrors `upgrade_document` in the backend; both
 * are held to the same fixtures. Changes are deterministic, so a part and the copy
 * pinned inside an assembly stay identical after upgrading. */
import { DOCUMENT_SCHEMA_VERSION } from './documents';

/** Oldest first: an upgrade step applies to every version before the one that made it unnecessary. */
export const EARLIER_VERSIONS = ['1.0', '2.0', '2.1', '2.2', '2.4', '2.5', '2.6', '2.7', '2.8', '2.9', '2.10', '2.11', '2.12', '2.13', '2.14', '2.15', '2.16', '2.17', '2.18', '2.19', '2.20', '2.21', '2.22', '2.23', '2.24', '2.25', '2.26', '2.27', '2.28', '2.29', '2.30', '2.31', '2.32', '2.33', '2.34', '2.35', '2.36', '2.37', '2.38', '2.39', '2.40', '2.41', '2.42', '2.43', '2.44', '2.45', '2.46', '2.47', '2.48', '2.49', '2.50', '2.51', '2.52', '2.53', '2.54'];

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const fill = (value: unknown, defaults: () => Json): unknown => isRecord(value) ? { ...defaults(), ...value } : value;
const each = (value: unknown, change: (item: unknown) => unknown): unknown => Array.isArray(value) ? value.map(change) : value;

/** Before 2.1 a constraint only noted a shared endpoint; the shared identity already says so. */
const isNote = (item: unknown): boolean => isRecord(item) && item.kind === 'coincident' && 'pointId' in item;

function feature(value: unknown): unknown {
  if (!isRecord(value) || value.kind !== 'sketch' || !Array.isArray(value.constraints)) return value;
  return { ...value, constraints: value.constraints.filter(item => !isNote(item)) };
}

function part(value: unknown, version: unknown): unknown {
  const defaults = () => ({ proposals: [], ...(version === '1.0' ? { ports: [], material: null, source: { kind: 'custom' } } : {}) });
  const filled = fill(value, defaults);
  // Since 2.1 constraints are real; only earlier versions carry the old notes.
  const notes = version === '1.0' || version === '2.0';
  return notes && isRecord(filled) && Array.isArray(filled.features) ? { ...filled, features: filled.features.map(feature) } : filled;
}

/** Mate ends before 2.8 have no connector frame. */
const mate = (value: unknown): unknown => isRecord(value)
  ? { ...value, ends: each(value.ends, end => fill(end, () => ({ frame: null }))) }
  : value;
const mateChange = (value: unknown): unknown => isRecord(value) && value.collection === 'mates'
  ? { ...value, before: mate(value.before), after: mate(value.after) }
  : value;
const proposal = (value: unknown): unknown => isRecord(value) ? { ...value, changes: each(value.changes, mateChange) } : value;

/** What versions before 2.4 lack. */
function beforeProposals(value: Json, version: unknown): unknown {
  if (value.kind === 'part') return part(value, version);
  if (value.kind !== 'assembly') return value;
  const parts = each(value.parts, item => part(item, version));
  return version !== '1.0' ? { proposals: [], ...value, parts }
    : { mates: [], proposals: [], ...value, parts, instances: each(value.instances, instance => fill(instance, () => ({ grounded: false }))) };
}

/** Whether a version predates the one that added something. */
const VERSIONS = [...EARLIER_VERSIONS, DOCUMENT_SCHEMA_VERSION];
const before = (version: unknown, added: string): boolean => VERSIONS.indexOf(version as string) < VERSIONS.indexOf(added);

/** Before 2.26 Wire the arm found parts by these plan node keys, whatever template had made the node. Each such node now carries the
 * role itself. A record of how files were read then: it does not follow later templates. */
const ROLE_AT_NODE: Record<string, string> = {
  'electrical/controller': 'controller', 'electrical/yaw-driver': 'yaw-driver', 'electrical/elbow-driver': 'elbow-driver', 'electrical/power': 'supply',
  'electrical/converter': 'converter', 'electrical/fuse': 'fuse', 'electrical/stop': 'stop', 'electrical/relay': 'relay',
  'electrical/yaw-end-stop': 'yaw-end-stop', 'electrical/elbow-end-stop': 'elbow-end-stop', 'base/yaw-motor': 'yaw-motor', 'shoulder/motor': 'yaw-motor',
  'elbow/motor': 'elbow-motor', 'gripper/drive/actuator': 'servo',
};
function tagged(node: unknown): unknown {
  if (!isRecord(node) || !isRecord(node.origin)) return node;
  const role = ROLE_AT_NODE[node.origin.nodeKey as string];
  return role && node.wiringRole === undefined ? { ...node, wiringRole: role } : node;
}
/** The applied nodes and the proposed ones are compared with each other, so both gain the tag. */
function tagNodes(value: Json): Json {
  const change = (item: unknown): unknown => isRecord(item) && item.collection === 'nodes' ? { ...item, before: tagged(item.before), after: tagged(item.after) } : item;
  return { ...value, nodes: each(value.nodes, tagged), proposals: each(value.proposals, item => isRecord(item) ? { ...item, changes: each(item.changes, change) } : item) };
}

const ARM_REGIONS = ['shoulder', 'upper-arm', 'elbow', 'forearm', 'wrist', 'hand'], LEG_REGIONS = ['hip', 'thigh', 'knee', 'lower-leg', 'foot'];
/** Before 2.55 a person had one side for every region there are two of; it becomes the side of the arms and of the legs, each only where the design has such a region. */
function person(value: unknown): unknown {
  if (!isRecord(value) || !('side' in value)) return value;
  const { side, regions, ...rest } = value, picked = Array.isArray(regions) ? regions : [];
  return { regions, arms: picked.some(id => ARM_REGIONS.includes(id as string)) ? side : null, legs: picked.some(id => LEG_REGIONS.includes(id as string)) ? side : null, ...rest };
}

function document(value: unknown, version: unknown): unknown {
  if (!isRecord(value)) return value;
  // Since 2.4 nothing has been added but optional fields, feature kinds and new assembly records.
  const filled = before(version, '2.4') ? beforeProposals(value, version) : value;
  if (!isRecord(filled) || filled.kind !== 'assembly') return filled;
  // The system tree arrived in 2.7, wiring in 2.12. A proposed mate is compared with the applied one, so both gain the same field.
  const assembly: Json = { ...(before(version, '2.7') ? { nodes: [] } : {}), nets: [], routes: [], ...filled,
    mates: before(version, '2.8') ? each(filled.mates, mate) : filled.mates,
    proposals: before(version, '2.8') ? each(filled.proposals, proposal) : filled.proposals };
  const tagged = before(version, '2.26') ? tagNodes(assembly) : assembly;
  return before(version, '2.55') && 'person' in tagged ? { ...tagged, person: person(tagged.person) } : tagged;
}

/** Faces had no defined names before 2.6, and extrusion caps were written as `start-cap`
 * and `end-cap`. The geometry kernel calls them `start` and `end`. */
function capNames(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(capNames);
  if (!isRecord(value)) return value;
  if (typeof value.featureId === 'string' && (value.face === 'start-cap' || value.face === 'end-cap')) return { ...value, face: value.face.slice(0, -'-cap'.length) };
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'metadata' || key === 'extensions' ? item : capNames(item)]));
}

/** Bring a saved file to the current version. Anything else is returned unchanged. */
export function upgradeDocumentFile(file: Json): Json {
  if (!EARLIER_VERSIONS.includes(file.schema_version as string)) return file;
  const content = document(file.document, file.schema_version);
  // The kernel's face names arrived in 2.6. 2.3 was never released.
  return { ...file, schema_version: DOCUMENT_SCHEMA_VERSION, document: before(file.schema_version, '2.6') ? capNames(content) : content };
}
