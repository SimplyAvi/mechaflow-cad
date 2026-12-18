// Role keys (F6): the library gives its ratings and pins stable machine keys, and every check reads a part by them. One rule table, one rail
// walk. This runs every rule against every shipped part, so a data refresh that drops or renames a key fails here and not silently in a check.
import { describe, expect, it } from 'vitest';
import data from '../../data/standard-parts.seed.json';
import { editDocument } from '../precision/documentFile';
import { systemTemplates } from '../precision/systemTemplates';
import { newAssembly, resolvePart, type AssemblyDocument } from '../precision/documents';
import { placedArm } from '../test/armFixtures';
import { METRIC } from '../units/units';
import { planArmWiring, wireTheArm } from './armWiring';
import { choosePart } from './breakdown';
import { isElectronics, isServo, itemById, items, type LibraryItem } from './catalog';
import { judgeDriver } from './driverCheck';
import { insertItem } from './part';
import { REQUIRED, VOLTAGE_RULES, judgePinRules, rulesFor } from './pinRules';
import { partFromRecord, standardRecord } from './records';
import { COIL_ROLES, GROUND_ROLES, RAIL_PASSES, RAIL_SOURCES, hasRoleKeys, pinRolesOf, pinsWithRole, ratingWithRole } from './roles';
import { judgeStop } from './stopCheck';
import { itemFor, libraryView, sharedView } from './view';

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

describe('a part from before the role keys', () => {
  it('is Not checked by the pin rules, saying so, and is never a quiet Pass', () => {
    const current = standardRecord('driver-pololu-a4988')!;
    const old = structuredClone(current);
    old.version = '1';
    old.item.version = '1';
    old.item.ratings = old.item.ratings.map(({ role: _role, ...rating }) => rating);
    old.item.connectors = old.item.connectors!.map(({ pinRoles: _roles, ...connector }) => connector);
    const part = partFromRecord(old);
    expect(hasRoleKeys(part.ports)).toBe(false);
    const assembly = insertItem(newAssembly('Old driver'), 'driver-pololu-a4988', 1, part);
    const judged = judgePinRules(assembly, libraryView({ pins: [old] }), METRIC)!;
    expect(judged.state).toBe('not-checked');
    expect(judged.findings.map(finding => finding.text).join('\n')).toMatch(/version 1 of .* from before the library gave its pins role keys/);
    expect(judged.findings.every(finding => finding.state === 'not-checked')).toBe(true);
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

  it('keeps isServo to the kind the library records', () => {
    expect(items.filter(isServo).map(item => item.itemId).sort()).toEqual(['servo-mg996r', 'servo-sg5010', 'servo-sg92r']);
  });
});
