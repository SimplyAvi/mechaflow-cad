import { describe, expect, it } from 'vitest';
import { mockBackendMetadata, mockProjectPanelData } from '../data/mockDesign';
import { mapBackendAnalysisJob, mapProjectPanelDataToReferenceDesign } from './backendMapper';

describe('mapProjectPanelDataToReferenceDesign', () => {
  it('filters analysis artifacts without ids before exposing frontend records', () => {
    const job = {
      id: 'job-1',
      job_type: 'mesh_generation',
      status: 'queued',
      target_id: 'part-1',
      project_id: 'project-1',
      adapter_name: 'mesh-worker',
      local_compute_preferred: true,
      input_summary: {},
      result_summary: {},
      artifacts: [
        { kind: 'mesh', title: 'Missing id', summary: 'Ignored' },
        { id: 'artifact-1', kind: 'mesh', title: 'Valid artifact', summary: 'Kept' },
      ],
    };

    const mapped = mapBackendAnalysisJob(job);

    expect(mapped.artifacts).toEqual([expect.objectContaining({ id: 'artifact-1', title: 'Valid artifact' })]);
    expect(mapped.expectedArtifact).toBe('mesh');
  });

  it('marks a heavy part as high stress risk', () => {
    const design = mapProjectPanelDataToReferenceDesign(mockProjectPanelData, mockBackendMetadata);

    expect(design.assembly.parts.find((part) => part.id === 'part-palm-plate')?.stressRisk).toBe('high');
  });

  it('maps visual authoring units, dimensions, and part metadata', () => {
    const panelData = structuredClone(mockProjectPanelData);
    panelData.project.units = 'in';
    panelData.project.metadata = { visual_authoring: { reach_mm: 711.2 } };
    panelData.task_requirements = panelData.project.active_task ? [panelData.project.active_task] : [];
    const part = panelData.project.assemblies[0]!.parts[0]!;
    part.dimensions.diameter_mm = 31.75;
    part.metadata.visual_authoring = {
      primitive: 'motor_block',
      position_mm: { x: 10, y: 20, z: 30 },
      rotation_deg: { x: 0, y: 0, z: 45 },
      joint_type: 'revolute',
      parent_part_id: 'part-shoulder-yoke',
      color: '#ff00ff',
      authored: true,
    };

    const design = mapProjectPanelDataToReferenceDesign(panelData, mockBackendMetadata);
    const mapped = design.assembly.parts[0];

    expect(design.units).toBe('in');
    expect(design.task.reachMeters).toBeCloseTo(0.7112);
    expect(mapped?.authoring.primitive).toBe('motor_block');
    expect(mapped?.authoring.dimensionsMm.diameterMm).toBe(31.75);
    expect(mapped?.authoring.positionMm).toEqual({ x: 10, y: 20, z: 30 });
    expect(mapped?.authoring.rotationDeg.z).toBe(45);
    expect(mapped?.authoring.parentPartId).toBe('part-shoulder-yoke');
    expect(mapped?.authoring.materialId).toBe(part.material_id);
    expect(mapped?.authoring.authored).toBe(true);
  });

  it('maps explicit service-loop and route review evidence without claiming exact validation', () => {
    const design = mapProjectPanelDataToReferenceDesign(mockProjectPanelData, mockBackendMetadata);

    expect(design.wiringRoutes.some((route) => route.serviceLoopMm !== null)).toBe(true);
    expect(design.wiringRoutes.find((route) => route.id === 'route-main-harness')?.reviewStatus).toBe('pass');
    expect(design.wiringRoutes.find((route) => route.id === 'route-wrist-tool')?.reviewStatus).toBe('review_required');
    expect(design.wiringRoutes.every((route) => route.evidence.length > 0)).toBe(true);
    expect(design.wiringReview?.summary).toMatch(/screening signals, not exact electrical or CAD validation/i);
  });

  it('requires complete route evidence when a backend review is absent', () => {
    const panelData = structuredClone(mockProjectPanelData);
    panelData.wiring_review = null;
    panelData.wiring_routes[0].service_loop_mm = null;

    const design = mapProjectPanelDataToReferenceDesign(panelData, mockBackendMetadata);

    expect(design.wiringRoutes[0]?.reviewStatus).toBe('review_required');
  });

  it('links electronics, wire segments, and harness BOM items into the frontend model', () => {
    const design = mapProjectPanelDataToReferenceDesign(mockProjectPanelData, mockBackendMetadata);

    expect(design.electronicsComponents.map((component) => component.id)).toContain('ec-controller-pcb');
    expect(design.wireSegments.map((segment) => segment.bomItemId)).toContain('bom-wire-main-arm-harness');
    expect(design.bom.find((item) => item.id === 'bom-wire-main-arm-harness')?.source).toBe('wire harness');
  });

  it('maps only explicit task, hierarchy, and analysis values', () => {
    const design = mapProjectPanelDataToReferenceDesign(mockProjectPanelData, mockBackendMetadata);
    const finger = design.assembly.parts.find((part) => part.id === 'part-finger-link');

    expect(design.task.cycleTimeSeconds).toBe(8);
    expect(design.task.reachMeters).toBe(0.65);
    expect(design.assembly.explodedProgress).toBe(100);
    expect(finger?.subassembly).toBe('Wrist gripper tool');
    expect(finger?.visual.explodeX).toBe(32);
    expect(finger?.visual.shape).toBe('tool');
    expect(finger?.designCriteria[0]?.sourceConfidence).toMatch(/Part metadata demo estimate/i);
    // Derived inputs are never reported as ready: only a study says what holds and loads a part.
    expect(finger?.analysisReadiness.state).toBe('review_required');
    expect(finger?.analysisReadiness.summary).toMatch(/no study binds loads and fixtures.*No FEA was run/i);
    expect(finger?.analysisReadiness.expected_result_artifacts.map((artifact) => artifact.kind))
      .toContain('mesh');
  });

  it('offers no analysis for a part bought off the shelf', () => {
    const panelData = structuredClone(mockProjectPanelData);
    const assembly = panelData.project.assemblies[0];
    assembly.parts[0].library_item = { library_id: 'mechaflow-standard', item_id: 'bearing-608zz', version: '1' };
    panelData.analysis_readiness_previews = [];

    const design = mapProjectPanelDataToReferenceDesign(panelData, mockBackendMetadata);
    const bought = design.assembly.parts.find((part) => part.id === assembly.parts[0].id)!;
    expect(bought.analysisReadiness).toMatchObject({ state: 'not_applicable', load_cases: [], solver_pipeline: [] });
    // The assembly is screened on the parts still to be made.
    expect(design.assembly.analysisReadiness.state).not.toBe('not_applicable');
    expect(design.assembly.analysisReadiness.load_cases[0].target_part_ids).not.toContain(assembly.parts[0].id);

    for (const part of assembly.parts) part.library_item = assembly.parts[0].library_item;
    expect(mapProjectPanelDataToReferenceDesign(panelData, mockBackendMetadata).assembly.analysisReadiness.state).toBe('not_applicable');
  });

  it('does not derive a physical payload rating from the task target', () => {
    const panelData = structuredClone(mockProjectPanelData);
    panelData.project.active_task!.target_value = 50;
    const designWithLowerTarget = mapProjectPanelDataToReferenceDesign(
      panelData,
      mockBackendMetadata,
      'http://api.test',
    );
    const lowerTargetRating = designWithLowerTarget.assembly.parts.find(
      (part) => part.id === 'part-finger-link',
    )?.rating;

    panelData.project.active_task!.target_value = 100;

    const designWithHigherTarget = mapProjectPanelDataToReferenceDesign(
      panelData,
      mockBackendMetadata,
      'http://api.test',
    );
    const higherTargetRating = designWithHigherTarget.assembly.parts.find(
      (part) => part.id === 'part-finger-link',
    )?.rating;

    expect(lowerTargetRating).toEqual(higherTargetRating);
    expect(higherTargetRating?.payloadLb).toBeNull();
    expect(higherTargetRating?.safetyFactor).toBeNull();
    expect(higherTargetRating?.status).toBe('watch');
    expect(higherTargetRating?.summary).toMatch(/no worker-supplied payload rating/i);
  });

  it('keeps unrated parts and material previews under review', () => {
    const design = mapProjectPanelDataToReferenceDesign(mockProjectPanelData, mockBackendMetadata, 'http://api.test');
    const finger = design.assembly.parts.find((part) => part.id === 'part-finger-link');
    const steelOption = design.materialOptions.find(
      (option) => option.id === 'part-finger-link-mat-low-carbon-steel-cnc_machining',
    );

    expect(finger?.rating.payloadLb).toBeNull();
    expect(finger?.rating.safetyFactor).toBeNull();
    expect(finger?.rating.status).toBe('watch');
    expect(steelOption?.payloadLb).toBeNull();
    expect(steelOption?.safetyFactor).toBeNull();
    expect(steelOption?.status).toBe('watch');
    expect(steelOption?.taskImpact).toMatch(/no worker-supplied payload rating.*review is required/i);
  });

  it('builds aggregate fallback readiness for assemblies', () => {
    const design = mapProjectPanelDataToReferenceDesign(mockProjectPanelData, mockBackendMetadata);
    const readiness = design.assembly.analysisReadiness;

    expect(readiness.target_id).toBe(design.assembly.id);
    expect(readiness.target_kind).toBe('assembly');
    expect(readiness.load_cases[0]?.target_part_ids).toEqual(design.assembly.parts.map((part) => part.id));
    expect(readiness.constraints[0]?.target_part_ids).toEqual(design.assembly.parts.map((part) => part.id));
    expect(readiness.recommended_job_request?.target_id).toBe(design.assembly.id);
    expect(readiness.state).toBe('blocked_missing_inputs');
    expect(readiness.material_properties).toBeNull();
    expect(readiness.criteria).toEqual(expect.arrayContaining([
      expect.stringMatching(/assembly load path/i),
    ]));
    expect(readiness.demo_estimates).toEqual([]);
  });

  it('keeps unrated material previews material-only', () => {
    const design = mapProjectPanelDataToReferenceDesign(
      structuredClone(mockProjectPanelData),
      mockBackendMetadata,
      'http://api.test',
    );
    const compositeOption = design.materialOptions.find(
      (option) => option.id === 'part-finger-link-mat-carbon-fiber-nylon-additive_fdm',
    );

    expect(compositeOption?.backendModification.payload.dimension_changes).toEqual({});
    expect(compositeOption?.payloadLb).toBeNull();
    expect(compositeOption?.weightDeltaLb).toBe(-0.13);
    expect(compositeOption?.leadTimeRangeDays).toEqual({ min: 1, max: 3 });
    expect(compositeOption?.taskImpact).toMatch(/no worker-supplied payload rating/i);
    expect(compositeOption?.backendModification.payload.description).toMatch(
      /material and process substitution preview/i,
    );
  });

  it('uses explicit BOM processes and preserves one-sided lead-time bounds', () => {
    const panelData = structuredClone(mockProjectPanelData);
    const finger = panelData.project.assemblies[0]!.parts.find((part) => part.id === 'part-finger-link')!;
    finger.manufacturing_options[0]!.process = 'off_the_shelf';
    panelData.bom_items = [{
      ...panelData.bom_items[0]!,
      part_id: finger.id,
      name: 'Finger replacement',
      supplier: null,
      supplier_part_number: null,
    }];
    const option = panelData.manufacturing_options[0]!.options[0]!;
    panelData.manufacturing_options[0]!.options = [
      { ...option, id: 'minimum-only', lead_time_days_min: 3, lead_time_days_max: null },
      { ...option, id: 'maximum-only', lead_time_days_min: null, lead_time_days_max: 3 },
    ];

    const design = mapProjectPanelDataToReferenceDesign(panelData, mockBackendMetadata, 'http://api.test');

    expect(design.bom[0]?.source).toBe('off the shelf');
    expect(design.manufacturingOptions.find((item) => item.id.endsWith('minimum-only'))?.leadTime)
      .toBe('From 3 days');
    expect(design.manufacturingOptions.find((item) => item.id.endsWith('maximum-only'))?.leadTime)
      .toBe('Up to 3 days');
  });

  it('falls back to an available manufacturing option when the preference is stale', () => {
    const panelData = structuredClone(mockProjectPanelData);
    const finger = panelData.project.assemblies[0]!.parts.find((part) => part.id === 'part-finger-link')!;
    finger.metadata.preferred_manufacturing_process = 'laser_cutting';

    const design = mapProjectPanelDataToReferenceDesign(panelData, mockBackendMetadata);
    const mappedFinger = design.assembly.parts.find((part) => part.id === finger.id);

    expect(mappedFinger?.manufacturingProcess).toBe('Cnc Machining');
    expect(mappedFinger?.costRangeUsd).toEqual({ min: 25, max: 80 });
  });

  it('keeps missing values and non-USD costs unknown', () => {
    const panelData = structuredClone(mockProjectPanelData);
    const finger = panelData.project.assemblies[0]!.parts.find((part) => part.id === 'part-finger-link')!;
    finger.mass_kg = null;
    finger.manufacturing_options[0]!.cost!.currency = 'credits';
    const aluminum = panelData.project.materials.find((material) => material.id === 'mat-aluminum-6061-t6')!;
    aluminum.cost!.currency = 'EUR';
    panelData.bom_items[0]!.price = {
      currency: 'EUR',
      min: 14,
      max: 20,
      confidence: 'estimated_from_heuristic',
    };
    panelData.manufacturing_options[0]!.options[0]!.cost!.currency = 'credits';

    const design = mapProjectPanelDataToReferenceDesign(panelData, mockBackendMetadata, 'http://api.test');

    const mappedFinger = design.assembly.parts.find((part) => part.id === finger.id);
    const steelOption = design.materialOptions.find(
      (option) => option.id === 'part-finger-link-mat-low-carbon-steel-cnc_machining',
    );
    expect(mappedFinger?.stressRisk).toBe('unknown');
    expect(mappedFinger?.costRangeUsd).toBeNull();
    expect(steelOption?.costRangeUsd).toBeNull();
    expect(design.bom[0]?.unitCostRangeUsd).toBeNull();
    expect(design.manufacturingOptions[0]?.costDisplay).toBe('Cost review required');
    expect(design.backend.source).toBe('backend-panel-data');
  });

  it('preserves explicit manufacturing and BOM cost ranges', () => {
    const panelData = structuredClone(mockProjectPanelData);
    panelData.manufacturing_options[0]!.options[0]!.cost = {
      currency: 'USD',
      min: 0.1,
      max: 0.2,
      confidence: 'estimated_from_heuristic',
    };
    panelData.bom_items[0]!.price = {
      currency: 'USD',
      min: 14,
      max: 20,
      confidence: 'estimated_from_heuristic',
    };

    const design = mapProjectPanelDataToReferenceDesign(panelData, mockBackendMetadata, 'http://api.test');
    const finger = design.assembly.parts.find((part) => part.id === 'part-finger-link');
    const compositeOption = design.materialOptions.find(
      (option) => option.id === 'part-finger-link-mat-carbon-fiber-nylon-additive_fdm',
    );

    expect(finger?.costRangeUsd).toEqual({ min: 25, max: 80 });
    expect(compositeOption?.costRangeUsd).toEqual({ min: 3, max: 12 });
    expect(design.bom[0]?.unitCostRangeUsd).toEqual({ min: 14, max: 20 });
    expect(design.manufacturingOptions[0]?.costDisplay).toBe('$0.10-$0.20');
  });

  it('maps every assembly, defaults to selectable parts, and keeps the full worker fallback', () => {
    const panelData = structuredClone(mockProjectPanelData);
    const populated = panelData.project.assemblies[0]!;
    const empty = {
      ...structuredClone(populated),
      id: 'assembly-empty',
      name: 'Empty assembly',
      parts: [],
      wiring_routes: [],
    };
    panelData.project.assemblies = [empty, populated];

    const design = mapProjectPanelDataToReferenceDesign(panelData);

    expect(design.assemblies.map((assembly) => assembly.id)).toEqual(['assembly-empty', populated.id]);
    expect(design.assembly.id).toBe(populated.id);
    expect(design.assembly.parts.length).toBeGreaterThan(0);
    expect(design.backend.integrationStubs).toContain('kicad-electronics-worker');
  });

});
