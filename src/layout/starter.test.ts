// The starter layout: a machine already drawn, put where it is pointed and then the user's to change.
import { describe, expect, it } from 'vitest';
import { starterBrief } from '../intent/brief';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { saveDocument } from '../precision/documentFile';
import { parseSystemTemplates, systemTemplates } from '../precision/systemTemplates';
import data from '../../data/system-templates.json';
import { proposeSystemTree } from '../precision/systemTree';
import { addPoint, removePoint, removeStandIn, undrawnGroups } from './edit';
import { isBox, isLink, layoutOf, linkLengthMm } from './geometry';
import { jointLoads } from './loads';
import { sharedView } from '../library/view';
import { addStarter, freeSpot, starterFrame, starterLayouts } from './starter';

const arm = 'arm-industrial';
const loadsOf = (assembly: AssemblyDocument) => jointLoads(assembly, { needs: new Map(), rebuilt: () => null, library: sharedView, safetyFactor: 1 });
const names = (items: { name: string }[]) => items.map(item => item.name);
const withBrief = (reach?: [number, string]): AssemblyDocument => {
  const brief = starterBrief('arm', 'industrial');
  return { ...newAssembly('Arm'), brief: { ...brief, requirements: brief.requirements.flatMap(item => item.id !== 'reach' ? [item] : reach ? [{ ...item, value: reach[0], unit: reach[1] }] : []) } };
};
/** A link of the drawing by name. */
const link = (assembly: AssemblyDocument, name: string) => {
  const layout = layoutOf(assembly), item = layout.standIns.find(entry => entry.name === name)!;
  if (!isLink(item)) throw Error(`${name} is not a link`);
  return linkLengthMm(layout, item);
};

describe('the industrial arm starter', () => {
  it('draws the arm with a joint at each turn and no motor chosen', () => {
    const made = addStarter(newAssembly('Arm'), arm);
    const layout = layoutOf(made.assembly);
    expect(names(layout.points)).toEqual(['Waist', 'Shoulder', 'Elbow', 'Wrist', 'Tool', 'Bay']);
    expect(names(layout.standIns)).toEqual(['Base', 'Shoulder', 'Elbow', 'Wrist', 'Gripper', 'Electrical']);
    expect(layout.points.filter(point => point.joint).map(point => point.name)).toEqual(['Waist', 'Shoulder', 'Elbow', 'Wrist']);
    expect(made.assembly.instances).toHaveLength(0);
    expect(made.pointIds).toHaveLength(6);
    expect(loadsOf(made.assembly).map(load => load.motor)).toEqual([null, null, null, null]);
    expect(() => saveDocument(made.assembly)).not.toThrow();
  });

  it('lands where it is pointed and scales to the reach the design states', () => {
    const made = addStarter(withBrief([0.4, 'm']), arm, [100, 0, 0]);
    const layout = layoutOf(made.assembly);
    expect(layout.points[0]!.atMm).toEqual([100, 0, 0]);
    expect(link(made.assembly, 'Shoulder')).toBe(180);
    expect(starterFrame(withBrief([0.4, 'm']), arm, [100, 0, 0])!.heightMm).toBeLessThan(starterFrame(newAssembly('Arm'), arm)!.heightMm);
  });

  it.each([0.4, 0.5, 2])('keeps the electronics bay on the floor and clear of the base at a reach of %s m', reach => {
    const layout = layoutOf(addStarter(withBrief([reach, 'm']), arm).assembly);
    const bay = layout.standIns.find(item => item.name === 'Electrical')!, base = layout.standIns.find(item => item.name === 'Base')!;
    if (!isBox(bay) || !isLink(base)) throw Error('The bay is an envelope and the base a link');
    const { atMm } = layout.points.find(point => point.name === 'Bay')!;
    expect(atMm[2] - bay.shape.sizeMm[2] / 2).toBe(0);
    expect(atMm[0] + bay.shape.sizeMm[0] / 2).toBeLessThan(-base.shape.widthMm / 2);
  });

  it('stands for the groups of a plan that has them, under their names', () => {
    const planned = proposeSystemTree(withBrief([800, 'mm']));
    const made = addStarter(planned, arm);
    const layout = layoutOf(made.assembly);
    expect(names(layout.standIns)).toEqual(['Base', 'Shoulder', 'Elbow', 'Wrist', 'Gripper', 'Electrical']);
    expect(layout.standIns.every(item => item.nodeId)).toBe(true);
    // Drawn a second time, it stands beside the first and takes new names rather than the same groups.
    const second = addStarter(made.assembly, arm, freeSpot(made.assembly, starterLayouts[0]!));
    const both = layoutOf(second.assembly);
    expect(new Set(names(both.points)).size).toBe(12);
    expect(both.standIns.slice(6).every(item => !item.nodeId)).toBe(true);
    expect(Math.min(...both.points.slice(6).map(point => point.atMm[0]))).toBeGreaterThan(Math.max(...both.points.slice(0, 6).map(point => point.atMm[0])));
  });

  it('is changed like any drawing: a joint taken out, another added, nothing held back', () => {
    const made = addStarter(withBrief([800, 'mm']), arm);
    const wrist = layoutOf(made.assembly).points.find(point => point.name === 'Wrist')!;
    const without = removePoint(made.assembly, wrist.id);
    expect(names(layoutOf(without).points)).not.toContain('Wrist');
    const gripper = layoutOf(without).standIns.find(item => item.name === 'Gripper')!;
    const bare = removeStandIn(without, gripper.id);
    const extra = addPoint(bare, [500, 0, 600], { joint: { kind: 'turns', axis: [0, 1, 0] } });
    expect(loadsOf(extra.assembly)).toHaveLength(4);
    expect(undrawnGroups(extra.assembly)).toEqual([]);
    expect(() => saveDocument(extra.assembly)).not.toThrow();
  });

  it('refuses a template that draws a point or a group it does not have', () => {
    const broken = (change: (starter: { links: { from: string; group: string }[] }) => void) => {
      const copy = structuredClone(data) as unknown as { templates: { starter?: { links: { from: string; group: string }[] } }[] };
      change(copy.templates[0]!.starter!);
      return () => parseSystemTemplates(copy);
    };
    expect(broken(starter => { starter.links[0]!.from = 'nowhere'; })).toThrow('unknown point nowhere');
    expect(broken(starter => { starter.links[0]!.group = 'tail'; })).toThrow('unknown group tail');
    expect(systemTemplates.templates.filter(template => template.starter).map(template => template.id)).toEqual([arm]);
  });
});
