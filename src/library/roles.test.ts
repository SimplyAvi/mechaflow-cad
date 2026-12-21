// Role keys (F6): the library gives its ratings and pins stable machine keys, and every check reads a part by them. One rule table, one rail
// walk. This runs every rule against every shipped part, so a data refresh that drops or renames a key fails here and not silently in a check.
import { describe, expect, it } from 'vitest';
import data from '../../data/standard-parts.seed.json';
import { editDocument } from '../precision/documentFile';
import { systemTemplates } from '../precision/systemTemplates';
import { newAssembly, resolvePart, type AssemblyDocument } from '../precision/documents';
import versions from '../../data/standard-parts.versions.json';
import { power as powerCheck } from '../checks/power';
import type { CheckInput, CheckProvider } from '../checks/types';
import { wiringCoverage } from '../checks/wiringCoverage';
import { chosen, node, placedArm, tree } from '../test/armFixtures';
import { METRIC } from '../units/units';
import { planArmWiring, wireTheArm } from './armWiring';
import { choosePart } from './breakdown';
import { isElectronics, isServo, itemById, items, type LibraryItem } from './catalog';
import { judgeDriver } from './driverCheck';
import { insertItem } from './part';
import { REQUIRED, VOLTAGE_RULES, judgePinRules, rulesFor } from './pinRules';
import { contentHash, partFromRecord, standardRecord, type StandardRecord } from './records';
import { COIL_ROLES, GROUND_ROLES, RAIL_PASSES, RAIL_SOURCES, electricalPorts, hasRoleKeys, pinRolesOf, pinsWithRole, ratingWithRole } from './roles';
import { judgeStop, stopText } from './stopCheck';
import { itemFor, libraryView, sharedView, type LibraryView } from './view';

const parts = items.filter(item => item.category === 'motor' || isElectronics(item.category));
const portsOf = (item: LibraryItem) => partFromRecord(standardRecord(item.itemId)!).ports;
const rolesOf = (item: LibraryItem): string[] => portsOf(item).flatMap(port => Object.values(pinRolesOf(port)));
const named = (item: LibraryItem) => `${item.itemId}@${item.version}`;

describe('every rule against every shipped part', () => {
  it('has a kind for each motor, and at least one rule for each motor and electronics part', () => {
    for (const item of parts) {
      if (item.category === 'motor') expect(item.kind, named(item)).toBeDefined();
      const { voltage, required } = rulesFor(item);
      expect(voltage.length + required.length, `${named(item)} has no rule`).toBeGreaterThan(0);
    }
  });

  it.each(VOLTAGE_RULES.map(rule => [rule.what, rule] as const))('voltage rule "%s": a pin it is asked of has the rating role, as a range where it reads a range', (_, rule) => {
    let asked = 0;
    for (const item of parts.filter(rule.applies)) {
      const pins = portsOf(item).flatMap(port => port.pins.filter(pin => rule.pinRoles.includes(pinRolesOf(port)[pin] ?? '')));
      const rating = ratingWithRole(item, rule.ratingRole);
      if (pins.length) {
        asked += 1;
        expect(rating, `${named(item)} has ${rule.what} pins but no ${rule.ratingRole} rating`).toBeDefined();
        expect(rating!.quantity, named(item)).toBe('voltageV');
        if (rule.reading === 'range') expect(rating!.min, `${named(item)} ${rule.ratingRole} has no low end`).toBeDefined();
      } else {
        // A rating nothing is asked of would be data no rule reads.
        expect(rating, `${named(item)} has a ${rule.ratingRole} rating and no ${rule.what} pin`).toBeUndefined();
      }
    }
    expect(asked, `no shipped part has a ${rule.what} pin`).toBeGreaterThan(0);
  });

  it('required pins: every role a part needs is a pin it has', () => {
    for (const item of parts) {
      const roles = rolesOf(item);
      for (const rule of REQUIRED.filter(entry => entry.applies(item))) {
        for (const role of rule.roles) expect(roles, `${named(item)} lacks a ${role} pin`).toContain(role);
        for (const one of rule.oneOf ?? []) expect(roles.some(role => one.roles.includes(role)), `${named(item)} lacks ${one.label}`).toBe(true);
        if (rule.each?.includes('motor-supply')) for (const role of ['motor-supply', ...COIL_ROLES]) expect(roles, `${named(item)} lacks a ${role} pin`).toContain(role);
      }
    }
  });

  it('every pin role is a plain key, and a pin has one role', () => {
    for (const item of parts) for (const connector of item.connectors ?? []) {
      for (const [pin, role] of Object.entries(connector.pinRoles ?? {})) {
        expect(connector.pins, `${named(item)} ${connector.id}`).toContain(pin);
        expect(role).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
      }
    }
    for (const item of parts) for (const rating of item.ratings) if (rating.role !== undefined) expect(rating.role).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
  });

  it('the rail table: every part of a category it names has the pins it names, and a supply, converter or controller gives an output voltage', () => {
    for (const [category, role] of Object.entries(RAIL_SOURCES)) {
      const of = parts.filter(item => item.category === category);
      expect(of.length, category).toBeGreaterThan(0);
      for (const item of of) {
        expect(rolesOf(item), `${named(item)} lacks the ${role} pin that makes its rail`).toContain(role);
        expect(ratingWithRole(item, 'output-voltage'), `${named(item)} gives no output voltage`).toBeDefined();
      }
    }
    for (const [category, passes] of Object.entries(RAIL_PASSES)) {
      for (const item of parts.filter(entry => entry.category === category)) for (const pass of passes!) {
        expect(rolesOf(item), `${named(item)} lacks ${pass.from}`).toContain(pass.from);
        expect(rolesOf(item), `${named(item)} lacks ${pass.to}`).toContain(pass.to);
      }
    }
    expect(GROUND_ROLES.length).toBeGreaterThan(0);
  });

  it('the driver ratings and the relay coil current the checks read are there', () => {
    for (const item of parts.filter(entry => entry.category === 'driver')) {
      for (const role of ['current-bare', 'current-cooled', 'motor-supply-range']) expect(ratingWithRole(item, role), `${named(item)} ${role}`).toBeDefined();
    }
    for (const item of parts.filter(entry => entry.category === 'relay')) expect(ratingWithRole(item, 'coil-current'), named(item)).toBeDefined();
    expect(ratingWithRole(itemById('motor-nema17-17hs19-2004s1')!, 'winding-voltage')?.limit).toBe(3.2);
  });

  it('every library part has a unique role among its ratings', () => {
    for (const item of parts) {
      const roles = item.ratings.flatMap(rating => rating.role ? [rating.role] : []);
      expect(new Set(roles).size, named(item)).toBe(roles.length);
    }
  });
});

describe('the arm template wiring map, against every part that can fill it', () => {
  const template = systemTemplates.templates.find(entry => entry.id === 'arm-industrial')!;
  const kinds = data.templateItems as Record<string, string[]>;
  const nodeAt = (path: string) => path.split('/').reduce<{ item: string | null; children: typeof template.nodes } | undefined>(
    (at, key) => (at ? at.children : template.nodes).find(node => node.key === key) as typeof at, undefined);

  it('names plan nodes that are in the template', () => {
    for (const keys of Object.values(template.wiring!.parts)) for (const key of keys) expect(nodeAt(key), key).toBeDefined();
  });

  it('wires every shipped part of a kind the arm takes, with nothing missing', () => {
    let tried = 0;
    for (const [role, keys] of Object.entries(template.wiring!.parts)) {
      // A motion sensor fills no plan node: wrist.test.ts wires it.
      if (!keys.length) continue;
      const node = nodeAt(keys[0]!);
      const kind = node?.item;
      if (!kind || !kinds[kind]) continue;
      // The joint motor kind also lists parts that are not steppers: the plan waits for those, so only the ones a stepper driver can run.
      const candidates = kinds[kind]!.filter(id => kind !== 'joint-motor' || itemById(id)?.kind === 'stepper');
      for (const itemId of candidates) {
        let arm = placedArm();
        const nodeName = arm.nodes.find(entry => entry.origin?.nodeKey === keys[0])!;
        arm = choosePart(arm, nodeName.id, itemId);
        const plan = planArmWiring(arm, sharedView);
        // The DRV8825 has no logic supply pin (its board has a regulator), and the plan wires the one that has.
        const missing = plan.wires.filter(wire => wire.key !== 'logic-supply').flatMap(wire => wire.missing.map(text => `${wire.key}: ${text}`));
        expect(missing, `${role} as ${itemId}`).toEqual([]);
        tried += 1;
      }
    }
    expect(tried).toBeGreaterThan(10);
  });
});

/** The library as a data refresh might leave it: every rating label reworded and the ratings in another order. */
const rewordedView = () => libraryView({ pins: parts.map(item => {
  const record = structuredClone(standardRecord(item.itemId)!);
  record.item.ratings = record.item.ratings.map((rating, at) => ({ ...rating, label: `Reworded figure ${at}` })).reverse();
  return record;
}) });
/** The assembly with the maker's notes on every pin removed. */
const withoutNotes = (assembly: AssemblyDocument): AssemblyDocument => editDocument(assembly, draft => {
  for (const part of draft.parts) for (const port of part.ports) delete port.metadata.pinNotes;
});

describe('a data refresh that rewords labels and notes changes no check', () => {
  const arm = wireTheArm(placedArm());
  const stripped = withoutNotes(arm);
  const reworded = rewordedView();

  it('the pin rules read the same rails and ratings', () => {
    const before = judgePinRules(arm, sharedView, METRIC)!;
    const after = judgePinRules(stripped, reworded, METRIC)!;
    expect(after.state).toBe(before.state);
    expect(after.findings.map(({ kind, state, instanceIds }) => ({ kind, state, instanceIds }))).toEqual(before.findings.map(({ kind, state, instanceIds }) => ({ kind, state, instanceIds })));
    expect(after.figures.map(({ name, takes, limit, share }) => ({ name, takes, limit, share }))).toEqual(before.figures.map(({ name, takes, limit, share }) => ({ name, takes, limit, share })));
    expect(after.voltagePins).toBe(before.voltagePins);
    expect(before.voltagePins).toBeGreaterThan(5);
  });

  it('the driver check finds the same motors, supply and current', () => {
    for (const instance of arm.instances.filter(entry => itemFor(resolvePart(arm, entry.reference), sharedView)?.category === 'driver')) {
      const before = judgeDriver(arm, instance, { library: sharedView, units: METRIC })!;
      const after = judgeDriver(stripped, instance, { library: reworded, units: METRIC })!;
      expect([after.state, after.motors.length, after.sources.length]).toEqual([before.state, before.motors.length, before.sources.length]);
      expect(after.figures?.rows.map(figure => [figure.takes, figure.limit])).toEqual(before.figures?.rows.map(figure => [figure.takes, figure.limit]));
      expect(before.motors.length).toBeGreaterThan(0);
    }
  });

  it('the stop check finds the same stop', () => {
    const before = judgeStop(arm, sharedView)!, after = judgeStop(stripped, reworded)!;
    expect([after.state, after.stops, after.entries.length]).toEqual([before.state, before.stops, before.entries.length]);
    expect(before.state).toBe('pass');
  });

  it('the arm plan wires the same pins', () => {
    const before = planArmWiring(placedArm(), sharedView), after = planArmWiring(withoutNotes(placedArm()), reworded);
    expect(after.wires.map(wire => [wire.key, wire.names])).toEqual(before.wires.map(wire => [wire.key, wire.names]));
    expect(after.unused.map(entry => entry.name)).toEqual(before.unused.map(entry => entry.name));
  });

  it('an AC rating listed ahead of the DC one no longer decides a rail\u2019s voltage', () => {
    const record = structuredClone(standardRecord('supply-meanwell-lrs-150-24')!);
    record.item.ratings = [...record.item.ratings.filter(rating => rating.label.startsWith('AC input')), ...record.item.ratings.filter(rating => !rating.label.startsWith('AC input'))];
    const judged = judgePinRules(arm, libraryView({ pins: [record] }), METRIC)!;
    expect(judged.state).toBe(judgePinRules(arm, sharedView, METRIC)!.state);
    expect(judged.figures.map(figure => figure.takes)).toEqual(judgePinRules(arm, sharedView, METRIC)!.figures.map(figure => figure.takes));
  });
});

/** The version of a part shipped just before the role keys: the same part, without them or a motor's kind. */
const earlier = (itemId: string): StandardRecord => {
  const record = structuredClone(standardRecord(itemId)!);
  record.version = record.item.version = String(Number(record.version) - 1);
  delete record.item.kind;
  record.item.ratings = record.item.ratings.map(({ role: _role, ...rating }) => rating);
  if (record.item.connectors) record.item.connectors = record.item.connectors.map(({ pinRoles: _roles, ...connector }) => connector);
  return record;
};
const armItems = [...new Set(Object.values(chosen))];
/** The film's arm, every part of it pinned at the version shipped before the role keys. */
const earlierArm = (): AssemblyDocument => {
  let assembly = tree();
  for (const [name, itemId] of Object.entries(chosen)) assembly = choosePart(assembly, node(assembly, name).id, itemId, partFromRecord(earlier(itemId)));
  return assembly;
};
const run = (provider: CheckProvider, document: AssemblyDocument, library: LibraryView) => provider.run({ document, library, units: METRIC } as unknown as CheckInput);
const states = (entries: { title: string; state: string }[]) => entries.map(({ title, state }) => [title.replace(/@\d+/, ''), state]);

describe('a design pinned to the versions from before the role keys', () => {
  const view = libraryView({ pins: armItems.map(itemId => earlier(itemId)) });
  const before = wireTheArm(placedArm());
  const after = wireTheArm(earlierArm(), view);

  it('is the same parts as were shipped then', async () => {
    const published = versions as Record<string, string>;
    // Motion sensors joined the library after the role keys, so there is no earlier version of one.
    // Nor of the joint modules (actuators), which joined with them.
    for (const { itemId } of parts.filter(item => item.category !== 'sensor' && item.kind !== 'actuator')) {
      const record = earlier(itemId);
      expect(await contentHash(record), named(record.item)).toBe(published[`${itemId}@${record.version}`]);
    }
  });

  it('is wired by Wire the arm as the current versions are', () => {
    expect(planArmWiring(after, view).wires.map(wire => [wire.key, wire.names, wire.missing])).toEqual(planArmWiring(before, sharedView).wires.map(wire => [wire.key, wire.names, wire.missing]));
    expect(states(run(wiringCoverage, after, view))).toEqual([['Pins that matter are wired or left alone on purpose', 'pass']]);
  });

  it('keeps every electrical check, with the same verdicts', () => {
    expect(judgePinRules(after, view, METRIC)!.state).toBe(judgePinRules(before, sharedView, METRIC)!.state);
    expect(judgePinRules(after, view, METRIC)!.figures.map(figure => figure.takes)).toEqual(judgePinRules(before, sharedView, METRIC)!.figures.map(figure => figure.takes));
    expect(judgeStop(after, view)!.state).toBe('pass');
    for (const instance of after.instances.filter(entry => itemFor(resolvePart(after, entry.reference), view)?.category === 'driver')) {
      const current = before.instances.find(entry => entry.name === instance.name)!;
      expect(judgeDriver(after, instance, { library: view, units: METRIC })!.state).toBe(judgeDriver(before, current, { library: sharedView, units: METRIC })!.state);
    }
    const power = states(run(powerCheck, before, sharedView));
    expect(power.map(([title]) => title)).toEqual(['Power supply: 24 V power budget', 'Servo converter: 6 V power budget', 'Motor rail fuse: fuse against the wire it protects']);
    expect(states(run(powerCheck, after, view))).toEqual(power);
  });

  it('reads every motor by its kind, though those versions did not record it', () => {
    // The joint modules joined after the role keys, so no earlier version of one exists.
    for (const motor of items.filter(item => item.category === 'motor' && item.kind !== 'actuator')) {
      const old = earlier(motor.itemId);
      const assembly = insertItem(newAssembly('Old motor'), motor.itemId, 1, partFromRecord(old));
      const judged = judgePinRules(assembly, libraryView({ pins: [old] }), METRIC);
      expect(judged?.findings.map(finding => finding.kind), named(motor)).toEqual(['unwired']);
    }
  });
});

describe('a part whose pins have no role, even from the library\u2019s current entry', () => {
  const retired = earlier('driver-pololu-a4988');
  retired.itemId = retired.item.itemId = 'driver-retired';
  const view = libraryView({ pins: [...armItems.map(itemId => standardRecord(itemId)!), retired] });
  const arm = wireTheArm(placedArm());
  const yaw = node(arm, 'Yaw motor driver').id;
  const assembly = choosePart(arm, yaw, 'driver-retired', partFromRecord(retired));
  const driver = assembly.instances.find(instance => instance.name === 'Yaw motor driver')!;
  const said = /Yaw motor driver is version \d+ of .*, and the library does not say what its pins are for/;

  it('leaves every check that reads pins by role Not checked, naming it', () => {
    expect(hasRoleKeys(electricalPorts(assembly, driver))).toBe(false);
    const pins = judgePinRules(assembly, view, METRIC)!;
    expect(pins.state).toBe('not-checked');
    expect(pins.findings.map(finding => finding.text).join('\n')).toMatch(said);
    for (const judged of [judgeDriver(assembly, driver, { library: view, units: METRIC })!, judgeStop(assembly, view)!, ...run(powerCheck, assembly, view), ...run(wiringCoverage, assembly, view)]) {
      expect(judged.state).toBe('not-checked');
      expect(judged.why).toMatch(said);
    }
  });

  it('is not said to be missing pins it has', () => {
    const missing = planArmWiring(assembly, view).wires.flatMap(wire => wire.missing);
    expect(missing.some(text => /Yaw motor driver has no/.test(text))).toBe(false);
    expect(missing.some(text => said.test(text))).toBe(true);
  });
});

describe('the relay coil must reach the supply\u2019s return (N22)', () => {
  const cutReturn = (assembly: AssemblyDocument): AssemblyDocument => {
    const relay = assembly.instances.find(instance => /power relay/i.test(instance.name))!;
    const [coilReturn] = pinsWithRole(assembly, relay, 'coil-b');
    return editDocument(assembly, draft => {
      for (const net of draft.nets) net.pins = net.pins.filter(pin => !(pin.instanceId === coilReturn!.instanceId && pin.pin === coilReturn!.pin));
      draft.nets = draft.nets.filter(net => net.pins.length > 1);
    });
  };

  it('counts the stop of the wired arm, whose coil returns to -V', () => {
    expect(judgeStop(wireTheArm(placedArm()), sharedView)!.state).toBe('pass');
  });

  it('does not count a stop in series with a coil that can never pull in, and says why', () => {
    const judged = judgeStop(cutReturn(wireTheArm(placedArm())), sharedView)!;
    expect(judged.state).toBe('fail');
    expect(judged.why).toMatch(/Motor power relay is fed through a stop, but its coil has no wire back to the power supply\u2019s return \(-V\), so it can never pull in and is not counted/);
    expect(judged.working!.steps.join('\n')).toMatch(/can never pull in/);
    expect(judged.fix).toMatch(/other end wired back to the supply\u2019s -V/);
  });

  it('counts a coil returned through another ground pin of the controller and drivers, which are one point on each board', () => {
    const wired = wireTheArm(placedArm());
    const relay = wired.instances.find(instance => /power relay/i.test(instance.name))!;
    const [coilReturn] = pinsWithRole(wired, relay, 'coil-b');
    const moved = editDocument(wired, draft => {
      const power = draft.nets.find(net => net.metadata.arm === 'ground')!, logic = draft.nets.find(net => net.metadata.arm === 'logic-ground')!;
      power.pins = power.pins.filter(pin => !(pin.instanceId === coilReturn!.instanceId && pin.pin === coilReturn!.pin));
      logic.pins.push(coilReturn!);
    });
    expect(moved.nets.find(net => net.metadata.arm === 'logic-ground')!.pins.some(pin => pin.instanceId === relay.id)).toBe(true);
    const judged = judgeStop(moved, sharedView)!;
    expect(judged.state).toBe('pass');
    expect(stopText(judged)).not.toMatch(/can never pull in/);
  });

  it('keeps isServo to the kind the library records', () => {
    expect(items.filter(isServo).map(item => item.itemId).sort()).toEqual(['servo-mg996r', 'servo-sg5010', 'servo-sg92r']);
  });
});
