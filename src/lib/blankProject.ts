/* A cockpit project with no parts, seeded with a design brief. It borrows the seed
 * material and wiring-rule libraries and nothing else from the demo. */
import { isolateOfflineDesign } from '../data/readyExamples';
import { mockBackendMetadata, mockReferenceDesign } from '../data/mockDesign';
import { designName, findRequirement, payloadLb, provenanceLabels, reachMeters, requirementText } from '../intent/brief';
import type { DesignBrief } from '../precision/documents';
import type { AuthoringUnit, BackendProject, BackendTaskRequirement, ReferenceDesign } from '../types';
import { mapProjectPanelDataToReferenceDesign } from './backendMapper';
import { panelDataFromProject } from './visualAuthoring';

const taskFromBrief = (brief: DesignBrief): BackendTaskRequirement => {
  const payload = payloadLb(brief);
  return {
    id: 'task-design-brief',
    kind: payload == null ? 'custom' : 'lift_payload',
    description: brief.statement,
    target_value: payload,
    unit: payload == null ? null : 'lb',
    safety_factor_min: null,
    validation_method: 'review',
    assumptions: brief.requirements
      .filter(requirement => requirement.provenance === 'defaulted')
      .map(requirement => `${requirement.label} ${requirementText(requirement)}: ${provenanceLabels.defaulted.toLowerCase()}, not stated.`),
  };
};

export const blankProjectFromBrief = (brief: DesignBrief): BackendProject => {
  const name = designName(brief);
  const said = findRequirement(brief, 'reach')?.unit;
  const units: AuthoringUnit = said === 'cm' || said === 'm' || said === 'in' ? said : 'mm';
  const reach = reachMeters(brief);
  const seed = mockReferenceDesign.backendProject;
  return {
    id: `design-${crypto.randomUUID()}`,
    name,
    description: brief.statement,
    reference_design_id: null,
    active_task: taskFromBrief(brief),
    units,
    metadata: {
      design_brief: structuredClone(brief),
      visual_authoring: { units, ...(reach == null ? {} : { reach_mm: reach * 1000 }) },
    },
    assemblies: [{
      id: 'asm-design',
      name,
      root_node_id: 'node-asm-design',
      nodes: [{
        id: 'node-asm-design',
        name: 'Assembly root',
        assembly_id: 'asm-design',
        part_ids: [],
        child_assembly_ids: [],
        exploded_transform: { translation_mm: { x: 0, y: 0, z: 0 }, rotation_deg: { x: 0, y: 0, z: 0 } },
      }],
      parts: [],
      wiring_routes: [],
      assembly_structure_confidence: 'estimated_from_heuristic',
    }],
    materials: structuredClone(seed.materials),
    electronics_components: [],
    wire_segments: [],
    wiring_rules: structuredClone(seed.wiring_rules),
    modifications: [],
    analysis_jobs: [],
    reports: [],
  };
};

export const blankDesignFromBrief = (brief: DesignBrief): ReferenceDesign => {
  const project = blankProjectFromBrief(brief);
  const mapped = mapProjectPanelDataToReferenceDesign(panelDataFromProject(project), mockBackendMetadata);
  return isolateOfflineDesign({
    ...mapped,
    sourceUrl: null,
    license: 'Your design',
    formats: [],
    backend: {
      ...mapped.backend,
      source: 'bundled-mock',
      endpoint: 'a blank design saved in this browser',
      advisoryNotice: 'A blank design with the requirements you recorded. Values marked assumed were not stated by you.',
    },
  }, project.id);
};
