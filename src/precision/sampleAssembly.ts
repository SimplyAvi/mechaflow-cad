import { partFromPrimitive } from './documentAdapter';
import { newAssembly, referenceTo, type AssemblyDocument } from './documents';
import type { SolidPart, Vec3 } from './model';

/** Original procedural geometry for trying the workspace. Not a solved assembly. */
export function sampleAssembly(): SolidPart[] {
  const box = (id: string, name: string, size: Vec3, position: Vec3, color: string, separation: Vec3): SolidPart =>
    ({ id, name, feature: { kind: 'box', size }, position, rotation: [0, 0, 0], color, separation });
  const cylinder = (id: string, name: string, radius: number, length: number, position: Vec3, rotation: Vec3, color: string, separation: Vec3): SolidPart =>
    ({ id, name, feature: { kind: 'cylinder', radius, length }, position, rotation, color, separation });
  return [
    box('slide-base', 'Base plate', [164, 92, 10], [0, 0, 5], '#586574', [0, 0, 0]),
    box('support-left', 'Left rail support', [14, 78, 28], [-65, 0, 24], '#9ba8b5', [-26, 0, 12]),
    box('support-right', 'Right rail support', [14, 78, 28], [65, 0, 24], '#9ba8b5', [26, 0, 12]),
    cylinder('rail-front', 'Front guide rail', 5, 146, [0, -27, 27], [0, Math.PI / 2, 0], '#d1dae3', [0, -26, 24]),
    cylinder('rail-back', 'Rear guide rail', 5, 146, [0, 27, 27], [0, Math.PI / 2, 0], '#d1dae3', [0, 26, 24]),
    cylinder('drive-shaft', 'Drive shaft', 4, 156, [0, 0, 23], [0, Math.PI / 2, 0], '#ba9462', [34, 0, 30]),
    box('carriage', 'Sliding carriage', [52, 68, 16], [0, 0, 38], '#356caa', [0, 0, 60]),
    box('tool-plate', 'Tool mounting plate', [44, 52, 8], [0, 0, 50], '#acbac8', [0, 0, 90]),
    ...([-14, 14].flatMap((x, i) => [-18, 18].map((y, j) =>
      cylinder(`cap-${i}-${j}`, `Mounting cap ${i * 2 + j + 1}`, 3.5, 4, [x, y, 56], [0, 0, 0], '#455363', [0, 0, 110])))),
  ];
}

/** The sample as a real Assembly document: one pinned Part per solid, placed by instance. */
export function sampleAssemblyDocument(): AssemblyDocument {
  const assembly = newAssembly('Sample assembly');
  for (const solid of sampleAssembly()) {
    const part = partFromPrimitive(solid);
    assembly.parts.push(part);
    assembly.instances.push({ id: solid.id, name: solid.name, reference: referenceTo(part), positionMm: [...solid.position], rotationRad: [...solid.rotation], grounded: false, metadata: {} });
  }
  return assembly;
}
