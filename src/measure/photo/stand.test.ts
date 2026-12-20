// @vitest-environment node
/* The photo stand saved in data/examples (docs/photo-stand.md), judged by the app's own checks:
 * it opens, the phone's holder seats in all three docks with nothing in the way, the camera ends up
 * where the photo measuring wants it, and every printed part passes the print rules. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { OcctKernel } from 'occt-wasm';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluateAssembly } from '../../kernel/assembly';
import { evaluatePart } from '../../kernel/evaluate';
import { kernelPart } from '../../kernel/types';
import { billOfMaterials } from '../../library/bom';
import { printFile } from '../../print/printFile';
import { readBundle, type Bundle } from '../../library/bundle';
import { findingsFor, solidToCheck } from '../../precision/findings';
import { fitComponents, fitResult } from '../../precision/fit';
import { resolvePart, type AssemblyDocument, type AssemblyInstance } from '../../precision/documents';
import type { Rebuilt } from '../../precision/partSolid';
import { SIDE_ASKED } from './viewpoint';

/** The sheet lies on a 5 mm board, which the assembly stands on the table. */
const SHEET_Z = 5;
/** The middle of an arm resting on the sheet: halfway along the sheet and about halfway up the arm. */
const ARM_MIDDLE = new Vector3(130, 0, SHEET_Z + 25);
const LENS_MM = 270;
/** Two in each dock and each of the six gussets. */
const FRAME_SCREWS = 18;
/** Where each dock puts the holder, as a turn about the arm and a place for the holder's origin. */
const DOCKS = {
  top: { turn: 0, at: [-72, 0, 296.8] },
  right: { turn: -60, at: [-72, 229.5, 162.5] },
  left: { turn: 60, at: [-72, -229.5, 162.5] },
} as const;
type Dock = keyof typeof DOCKS;
const RIDES_ON_HOLDER = /^(Phone holder|Ball plunger|Phone jaw|Your phone|Jaw )/;

let kernel: OcctKernel;
let bundle: Bundle;
let stand: AssemblyDocument;
beforeAll(async () => {
  kernel = await OcctKernel.init();
  bundle = await readBundle(readFileSync(resolve('data/examples/arm-photo-stand.mfbundle.json')));
  stand = bundle.documents.find(file => file.document.kind === 'assembly')!.document as AssemblyDocument;
});

/** As the app does: only parts modeled here are rebuilt; a bought part keeps its own envelope. */
const rebuilt: Rebuilt = part => {
  if (part.source.kind === 'library') return null;
  const { solid, failure } = evaluatePart(kernel, kernelPart(part));
  return { solid: solid!, revision: part.versionId, failure };
};
const dockPose = (dock: Dock) => new Matrix4().makeRotationX(DOCKS[dock].turn * Math.PI / 180).setPosition(...DOCKS[dock].at as [number, number, number]);
const poseOf = ({ positionMm, rotationRad }: AssemblyInstance) =>
  new Matrix4().makeRotationFromEuler(new Euler(...rotationRad)).setPosition(...positionMm);

/** The stand with the holder, and all that rides on it, moved from the top dock into another, then
 * nudged in the holder's own directions: along the arm, then away from the groove's floor. */
function withHolderIn(dock: Dock, nudge: [number, number, number] = [0, 0, 0]): AssemblyDocument {
  const move = dockPose(dock).multiply(new Matrix4().makeTranslation(...nudge)).multiply(dockPose('top').invert());
  const next = structuredClone(stand);
  for (const instance of next.instances.filter(item => RIDES_ON_HOLDER.test(item.name))) {
    const position = new Vector3(), turn = new Quaternion();
    move.clone().multiply(poseOf(instance)).decompose(position, turn, new Vector3());
    const angles = new Euler().setFromQuaternion(turn);
    instance.positionMm = position.toArray();
    instance.rotationRad = [angles.x, angles.y, angles.z];
  }
  return next;
}
const check = (assembly: AssemblyDocument) => fitResult(assembly, evaluateAssembly(kernel, fitComponents(assembly), { overlaps: true }), rebuilt);
const name = (assembly: AssemblyDocument, id: string) => assembly.instances.find(item => item.id === id)!.name;
const clashes = (assembly: AssemblyDocument) => check(assembly).findings.map(finding => JSON.stringify(finding, (key, value) =>
  key === 'positions' || key === 'indices' ? undefined : typeof value === 'string' && assembly.instances.some(item => item.id === value) ? name(assembly, value) : value));

describe('the arm photo stand', () => {
  it('starts where the top dock is', () => {
    const holder = stand.instances.find(item => item.name === 'Phone holder')!;
    expect(holder.positionMm).toEqual([...DOCKS.top.at]);
  });

  it.each(Object.keys(DOCKS) as Dock[])('seats the holder in the %s dock with nothing in its way', dock => {
    expect(clashes(withHolderIn(dock))).toEqual([]);
  });

  it.each(Object.keys(DOCKS) as Dock[])('stops the holder at the end of the %s groove and keeps it in the dovetail', dock => {
    expect(clashes(withHolderIn(dock, [-2, 0, 0])).join()).toContain('dock');
    expect(clashes(withHolderIn(dock, [0, 0, -1])).join()).toContain('dock');
  });

  it.each(['top', 'right', 'left'] as const)(`puts a mid-sized phone's camera ${LENS_MM} mm from the arm in the %s dock`, dock => {
    // A 150 mm phone against the end stop, its camera 17 mm from the far end, on the tray's face.
    const lens = new Vector3(64 + 150 - 17, 0, 5).applyMatrix4(dockPose(dock));
    const ray = lens.clone().sub(ARM_MIDDLE);
    expect(Math.abs(ray.x)).toBeLessThan(10);
    expect(Math.abs(Math.hypot(ray.y, ray.z) - LENS_MM)).toBeLessThan(3);
    const up = Math.atan2(ray.z, Math.abs(ray.y)) * 180 / Math.PI;
    expect(up).toBeCloseTo(dock === 'top' ? 90 : SIDE_ASKED, 0);
  });

  // Frame screws and their T-nuts are bought for the slots but not modeled, so nothing else looks at where they go.
  it('puts every frame screw hole against an extrusion, on the middle of its slot', () => {
    const bars = stand.instances.flatMap(instance => {
      const part = resolvePart(stand, instance.reference);
      if (part.source.kind !== 'library' || !part.source.itemId.startsWith('extrusion-2020-')) return [];
      const pose = poseOf(instance);
      return [{ from: new Vector3().applyMatrix4(pose), along: new Vector3(0, 0, 1).transformDirection(pose), length: Number(part.source.itemId.split('-').at(-1)) }];
    });
    const holes = stand.instances.filter(instance => /gusset|dock/i.test(instance.name)).flatMap(instance => {
      const pose = poseOf(instance);
      const found = new Map<string, boolean>();
      for (const { cylinder } of evaluatePart(kernel, kernelPart(resolvePart(stand, instance.reference))).solid!.faces) {
        if (!cylinder || Math.abs(cylinder.radiusMm - 2.25) > 0.01) continue;
        const axis = new Vector3(...cylinder.direction).transformDirection(pose);
        const ends = [cylinder.fromMm, cylinder.toMm].map(mm => new Vector3(...cylinder.direction).multiplyScalar(mm).add(new Vector3(...cylinder.point)).applyMatrix4(pose));
        const seated = bars.some(bar => Math.abs(axis.dot(bar.along)) < 1e-6 && ends.some(end => {
          const offset = end.clone().sub(bar.from), at = offset.dot(bar.along);
          offset.addScaledVector(bar.along, -at);
          // 10 mm from the bar's middle, straight along the screw: on its face, with the screw aimed at the slot.
          return at > 0 && at < bar.length && Math.abs(offset.length() - 10) < 0.01 && Math.abs(Math.abs(offset.dot(axis)) - 10) < 0.01;
        }));
        found.set(ends[0].toArray().map(Math.round).join(), seated);
      }
      return [...found].map(([at, seated]) => `${instance.name} at ${at}${seated ? '' : ' misses the slot'}`);
    });
    expect(holes.filter(hole => hole.endsWith('misses the slot'))).toEqual([]);
    expect(holes).toHaveLength(FRAME_SCREWS);
  });

  it('passes the print rules with every printed part', () => {
    const printed = stand.parts.filter(part => part.manufacturing);
    expect(printed.map(part => part.name).sort()).toEqual(['Arm cheek', 'Corner gusset', 'Phone holder', 'Phone jaw', 'Side dock, left', 'Side dock, right', 'Top dock']);
    const warnings = printed.flatMap(part => {
      const solid = solidToCheck(part, rebuilt);
      if (!('mesh' in solid)) return [`${part.name} has no solid to check`];
      return findingsFor(part, solid).filter(finding => finding.state === 'warning').map(finding => `${part.name}: ${finding.title}: ${finding.detail}`);
    });
    expect(warnings).toEqual([]);
  });

  it('lists three lengths of extrusion, one plunger, and how many of each part to print', () => {
    const lines = billOfMaterials(stand).lines;
    const extrusion = lines.filter(line => line.category === 'extrusion');
    expect(extrusion.map(line => [line.designation.split(', ')[1], line.quantity]).sort()).toEqual([['270 mm', 2], ['300 mm', 2], ['610 mm', 1]]);
    // Each pair of cut pieces comes from one bought length, so the shares add up to three lengths at $7.50.
    expect(extrusion.reduce((sum, line) => sum + line.totalUsd!, 0)).toBeCloseTo(22.5, 6);
    expect(lines.find(line => line.category === 'plunger')!.quantity).toBe(1);
    const made = lines.filter(line => line.made?.process).map(line => [line.name, line.quantity]);
    expect(Object.fromEntries(made)).toEqual({ 'Arm cheek': 4, 'Corner gusset': 6, 'Phone holder': 1, 'Phone jaw': 1, 'Side dock, left': 1, 'Side dock, right': 1, 'Top dock': 1 });
  });

  it('keeps a watertight print file of every printed part, named with how many to print', () => {
    for (const part of stand.parts.filter(item => item.manufacturing)) {
      const count = stand.instances.filter(instance => resolvePart(stand, instance.reference).id === part.id).length;
      const file = readFileSync(resolve(`docs/samples/photo-stand/${part.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-print-${count}.stl`));
      const solid = evaluatePart(kernel, kernelPart(part)).solid!;
      const made = printFile(part, { mesh: solid, exactVolumeMm3: solid.volumeMm3, tolerance: null });
      expect([part.name, made.check.watertight, made.check.manifold]).toEqual([part.name, true, true]);
      // Binary STL: an 80 byte header, a count, then 50 bytes a triangle with its corners after the normal.
      let volume = 0;
      for (let at = 84; at < file.length; at += 50) {
        const [a, b, c] = [12, 24, 36].map(corner => new Vector3(...[0, 4, 8].map(axis => file.readFloatLE(at + corner + axis)) as [number, number, number]));
        volume += a.dot(b.cross(c)) / 6;
      }
      expect(Math.abs(volume / solid.volumeMm3 - 1), part.name).toBeLessThan(0.005);
    }
  });
});
