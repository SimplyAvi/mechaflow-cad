import { describe, expect, it } from 'vitest';
import { mockReferenceDesign } from '../data/mockDesign';
import type { AnalysisReadinessPreview, BackendProject } from '../types';
import {
  buildLocalProjectFile,
  connectPartToParent,
  createAssemblyWithBase,
  createPrimitivePart,
  createWireRoute,
  deleteVisualPart,
  remapDesignFromProject,
  updatePartGeometry,
  updateProjectUnits,
} from './visualAuthoring';

describe('visual authoring project helpers', () => {
  it('exports seeded and edited canvas metadata into portable project files', () => {
    const unitProject = updateProjectUnits(mockReferenceDesign.backendProject, 'in');
    const labeledProject = updatePartGeometry(unitProject, 'part-palm-plate', { label: 'Bench-mounted base proxy' });
    const design = remapDesignFromProject(mockReferenceDesign, labeledProject);

    const projectFile = buildLocalProjectFile(design);
    const firstPart = projectFile.project.assemblies[0]!.parts[0]!;
    const visual = firstPart.metadata.visual_authoring as Record<string, unknown>;

    expect(projectFile.project.units).toBe('in');
    expect(firstPart.name).toBe('Bench-mounted base proxy');
    expect(projectFile.project.metadata?.visual_authoring).toEqual(expect.objectContaining({ units: 'in' }));
    expect(visual).toEqual(expect.objectContaining({
      primitive: 'base_plate',
      joint_type: 'unassigned',
    }));
    expect(visual.position_mm).toEqual(expect.objectContaining({ x: expect.any(Number), y: expect.any(Number), z: expect.any(Number) }));
    expect(firstPart.dimensions.length_mm).toBe(design.assemblies[0]!.parts[0]!.authoring.dimensionsMm.lengthMm);
  });

  it('exports readiness previews only while they cover every assembly and part', () => {
    const targets = mockReferenceDesign.backendProject.assemblies.flatMap((assembly) => [
      { id: assembly.id, kind: 'assembly', name: assembly.name },
      ...assembly.parts.map((part) => ({ id: part.id, kind: 'part', name: part.name })),
    ]);
    const previews = targets.map((target) => (
      { target_id: target.id, target_kind: target.kind, target_name: target.name } as AnalysisReadinessPreview
    ));
    const exportedPreviews = (project: BackendProject) => buildLocalProjectFile({
      ...remapDesignFromProject(mockReferenceDesign, project),
      analysisReadinessPreviews: previews,
    }).analysis_readiness_previews;

    expect(exportedPreviews(mockReferenceDesign.backendProject)).toEqual(previews);
    expect(exportedPreviews(createAssemblyWithBase(mockReferenceDesign.backendProject).project)).toEqual([]);
    expect(exportedPreviews(updatePartGeometry(mockReferenceDesign.backendProject, 'part-palm-plate', { label: 'Renamed plate' }))).toEqual([]);
  });

  it('creates motor primitives and persisted visual wire routes', () => {
    const assemblyId = mockReferenceDesign.assembly.id;
    const created = createPrimitivePart(mockReferenceDesign.backendProject, assemblyId, 'motor_block', 'part-palm-plate');
    const routed = createWireRoute(created.project, assemblyId, created.partId, 'part-palm-plate');
    const design = remapDesignFromProject(mockReferenceDesign, routed.project);

    expect(created.partId).toMatch(/^part-motor-block/);
    expect(routed.routeId).toMatch(/^route-/);
    expect(design.assembly.parts.find((part) => part.id === created.partId)?.authoring.primitive).toBe('motor_block');
    expect(design.wiringRoutes.find((route) => route.id === routed.routeId)?.connectedParts)
      .toEqual(expect.arrayContaining([created.partId, 'part-palm-plate']));
    expect(routed.project.wire_segments.some((segment) => segment.from_endpoint?.part_id === created.partId || segment.to_endpoint?.part_id === created.partId)).toBe(true);
  });

  it('rejects parent links that would create an assembly cycle', () => {
    const createdAssembly = createAssemblyWithBase(mockReferenceDesign.backendProject);
    const child = createPrimitivePart(createdAssembly.project, createdAssembly.assemblyId, 'beam', createdAssembly.partId);
    const linkedChild = connectPartToParent(child.project, child.partId, createdAssembly.partId, 'fixed');

    const rejected = connectPartToParent(linkedChild, createdAssembly.partId, child.partId, 'revolute');
    const base = rejected.assemblies.find((assembly) => assembly.id === createdAssembly.assemblyId)?.parts
      .find((part) => part.id === createdAssembly.partId);
    const visual = base?.metadata.visual_authoring as Record<string, unknown>;

    expect(visual.parent_part_id).toBeNull();
  });

  it('clears child parent metadata when an authored parent is deleted', () => {
    const createdAssembly = createAssemblyWithBase(mockReferenceDesign.backendProject);
    const child = createPrimitivePart(createdAssembly.project, createdAssembly.assemblyId, 'beam', createdAssembly.partId);
    const grandchild = createPrimitivePart(child.project, createdAssembly.assemblyId, 'motor_block', child.partId);
    const linkedChild = connectPartToParent(grandchild.project, child.partId, createdAssembly.partId, 'fixed');
    const linkedGrandchild = connectPartToParent(linkedChild, grandchild.partId, child.partId, 'revolute');

    const deleted = deleteVisualPart(linkedGrandchild, createdAssembly.assemblyId, child.partId);
    const remaining = deleted.project.assemblies.find((assembly) => assembly.id === createdAssembly.assemblyId)?.parts
      .find((part) => part.id === grandchild.partId);
    const visual = remaining?.metadata.visual_authoring as Record<string, unknown>;

    expect(deleted.deleted).toBe(true);
    expect(visual.parent_part_id).toBeNull();
    expect(visual.joint_type).toBe('unassigned');
    expect(visual.assigned_to_part_id).toBeNull();
  });

  it('rejects parent links and wire routes across assemblies', () => {
    const first = createAssemblyWithBase(mockReferenceDesign.backendProject);
    const second = createAssemblyWithBase(first.project);
    const rejectedParent = connectPartToParent(second.project, first.partId, second.partId, 'fixed');
    const rejectedRoute = createWireRoute(second.project, first.assemblyId, first.partId, second.partId);

    const firstPart = rejectedParent.assemblies.find((assembly) => assembly.id === first.assemblyId)?.parts
      .find((part) => part.id === first.partId);
    const visual = firstPart?.metadata.visual_authoring as Record<string, unknown>;
    const firstAssembly = rejectedRoute.project.assemblies.find((assembly) => assembly.id === first.assemblyId);

    expect(visual.parent_part_id).toBeNull();
    expect(rejectedRoute.routeId).toBe('');
    expect(firstAssembly?.wiring_routes).toHaveLength(0);
  });

  it('requires an existing target assembly and same-assembly parent when creating parts', () => {
    const first = createAssemblyWithBase(mockReferenceDesign.backendProject);
    const second = createAssemblyWithBase(first.project);

    const crossAssembly = createPrimitivePart(second.project, second.assemblyId, 'beam', first.partId);
    const invalidAssembly = createPrimitivePart(second.project, 'missing-assembly', 'beam', null);

    expect(crossAssembly.partId).toBe('');
    expect(invalidAssembly.partId).toBe('');
    expect(invalidAssembly.project.assemblies).toHaveLength(second.project.assemblies.length);
  });

  it('preserves valid dimensions when geometry updates are nonpositive or nonfinite', () => {
    const partId = mockReferenceDesign.assembly.parts[0]!.id;
    const original = mockReferenceDesign.backendProject.assemblies[0]!.parts[0]!.dimensions;
    const updated = updatePartGeometry(mockReferenceDesign.backendProject, partId, {
      dimensions: {
        lengthMm: 0,
        widthMm: -1,
        heightMm: Number.NaN,
        diameterMm: Number.POSITIVE_INFINITY,
        thicknessMm: Number.NEGATIVE_INFINITY,
      },
    });
    const part = updated.assemblies[0]!.parts.find((candidate) => candidate.id === partId)!;

    expect(part.dimensions).toEqual(original);
  });
});
