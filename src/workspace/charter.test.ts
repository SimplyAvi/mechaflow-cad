import { describe, expect, it } from 'vitest';
import { buildBrief, kindFor, scopedReading } from '../intent/brief';
import { memoryProject } from '../test/memoryDirectory';
import { encode, PROJECT_MANIFEST } from '../precision/projectDirectory';
import {
  acceptAllSuggestions, acceptSuggestion, editSuggestion, intentDefaults, newCharter, pendingSuggestions, purposeProblem, readCharter,
  rejectSuggestion, reopenSuggestion, requiredSafetyFactorOf, revisePurpose, suggestCharter, suggestionTitle, withRequiredSafetyFactor, type Charter,
} from './charter';
import { Workspace } from './workspace';

const titles = (purpose: string) => suggestCharter(purpose).map(suggestionTitle);
const idOf = (charter: Charter, title: string) => charter.suggestions.find(item => suggestionTitle(item) === title)!.id;
const statusOf = (charter: Charter, title: string) => charter.suggestions.find(item => suggestionTitle(item) === title)?.status;
const arm = 'An industrial pick-and-place arm for a classroom in Europe, 3D printed, 2 kg payload, under $200';

describe('a project purpose', () => {
  it.each([
    'A pick-and-place arm for a classroom.',
    'Robot hand',
    'A 2.5 kg payload arm, e.g. for Small parts',
    'A gripper with a 4 in. Stroke',
    '教室用の機械手',
  ])('accepts %s', purpose => expect(purposeProblem(purpose)).toBeNull());

  it.each([
    ['   ', /Say in one sentence/],
    ['arm', /Say a little more/],
    ['12 34', /Say a little more/],
    ['An arm for a classroom. It must be cheap.', /one sentence/],
    ['Is it an arm? Yes it is', /one sentence/],
    [`An arm ${'x'.repeat(300)}`, /300 characters/],
  ])('refuses %j', (purpose, problem) => expect(purposeProblem(purpose)).toMatch(problem));
});

describe('suggestions read from a purpose', () => {
  it('reads the template, requirements, process, region and standards, all pending', () => {
    expect(titles(arm)).toEqual([
      'Design template: Industrial pick-and-place',
      'Payload: 2 kg',
      'Budget: 200 USD',
      'Process: FDM 3D printing',
      'Region: European Union',
      'Standard: ISO 12100:2010',
      'Standard: ISO 10218-1:2025',
      'Standard: ISO 10218-2:2025',
      'Regulation: Regulation (EU) 2023/1230',
      'Advisory rule: Warn when FDM printed parts carry structural load',
      'Advisory rule: Prompt for an explicit safety factor target',
    ]);
    expect(suggestCharter(arm).every(item => item.status === 'pending')).toBe(true);
  });

  it('offers each kind when the sentence does not say which', () => {
    expect(titles('An arm for my desk').slice(0, 2)).toEqual(['Design template: Industrial pick-and-place', 'Design template: Human or prosthetic arm']);
  });

  it('suggests nothing it was not told', () => {
    expect(titles('A garden shed for us to sit in')).toEqual([]);
    // "us" is a word, a resin printer is not this printing process, and "not" rules it out.
    expect(titles('A toy we build ourselves, not CNC, resin 3D printed')).toEqual([]);
  });

  it('reads currencies and thousands', () => {
    expect(titles('A rig with a £1,500 budget')).toContain('Budget: 1500 GBP');
    expect(titles('A rig for 2k dollars')).toContain('Budget: 2000 USD');
  });
});

describe('deciding on suggestions', () => {
  it('makes only accepted ones part of the project', () => {
    let charter = newCharter(arm, 'typed');
    expect(intentDefaults(charter)).toEqual({ domainId: null, kindId: null, fields: {}, extras: [] });
    charter = acceptSuggestion(charter, idOf(charter, 'Design template: Industrial pick-and-place'));
    charter = acceptSuggestion(charter, idOf(charter, 'Payload: 2 kg'));
    charter = rejectSuggestion(charter, idOf(charter, 'Budget: 200 USD'));
    expect(intentDefaults(charter)).toEqual({
      domainId: 'arm', kindId: 'industrial', fields: { payload: { value: 2, unit: 'kg', provenance: 'user-stated' } }, extras: [],
    });
    charter = reopenSuggestion(charter, idOf(charter, 'Payload: 2 kg'));
    expect(intentDefaults(charter).fields).toEqual({});
  });

  it('accepts everything that leaves no choice to make', () => {
    const charter = acceptAllSuggestions(newCharter('An arm, 3 kg payload', 'typed'));
    expect(pendingSuggestions(charter).map(suggestionTitle))
      .toEqual(['Design template: Industrial pick-and-place', 'Design template: Human or prosthetic arm']);
    expect(statusOf(charter, 'Payload: 3 kg')).toBe('accepted');
  });

  it('keeps one template, replacing the other when accepted', () => {
    let charter = newCharter('An arm for my desk', 'typed');
    charter = acceptSuggestion(charter, idOf(charter, 'Design template: Industrial pick-and-place'));
    charter = acceptSuggestion(charter, idOf(charter, 'Design template: Human or prosthetic arm'));
    expect(statusOf(charter, 'Design template: Industrial pick-and-place')).toBe('rejected');
    expect(intentDefaults(charter).kindId).toBe('human');
  });

  it('takes an edited value as the user’s own and refuses a bad one', () => {
    let charter = newCharter(arm, 'typed');
    const id = idOf(charter, 'Payload: 2 kg');
    expect(() => editSuggestion(charter, id, '-1')).toThrow('Payload needs a number above zero.');
    charter = editSuggestion(charter, id, '5', 'lb');
    expect(statusOf(charter, 'Payload: 5 lb')).toBe('pending');
    expect(() => editSuggestion(charter, idOf(charter, 'Region: European Union'), 'mars')).toThrow('not one of the choices');
  });

  it('keeps decisions when the sentence changes, and proposes a changed value', () => {
    let charter = newCharter('An industrial arm with a 2 kg payload, 3D printed', 'typed');
    charter = acceptSuggestion(charter, idOf(charter, 'Payload: 2 kg'));
    charter = rejectSuggestion(charter, idOf(charter, 'Process: FDM 3D printing'));
    expect(revisePurpose(charter, `  ${charter.purpose} `, 'voice')).toBe(charter);

    const revised = revisePurpose(charter, 'An industrial arm with a 3 kg payload, 3D printed', 'voice');
    expect(revised.source).toBe('voice');
    expect(statusOf(revised, 'Payload: 2 kg')).toBe('accepted');
    expect(statusOf(revised, 'Payload: 3 kg')).toBe('pending');
    expect(statusOf(revised, 'Process: FDM 3D printing')).toBe('rejected');
    const taken = acceptSuggestion(revised, idOf(revised, 'Payload: 3 kg'));
    expect(intentDefaults(taken).fields.payload?.value).toBe(3);
    expect(statusOf(taken, 'Payload: 2 kg')).toBe('rejected');
  });
});

describe('a design in a chartered project', () => {
  let charter = newCharter('An industrial pick-and-place arm, 4 kg payload, under $300, CNC machined', 'typed');
  charter = acceptAllSuggestions(charter);
  const defaults = intentDefaults(charter);

  it('takes the accepted values where the sentence is silent', () => {
    expect(kindFor('An arm', 'arm', defaults)).toBe('industrial');
    expect(scopedReading('An arm, 1 kg payload', 'arm', 'industrial', defaults).values.payload?.value).toBe(1);
    const brief = buildBrief({
      statement: 'An arm', domain: { id: 'arm', chosen: false }, kind: { id: 'industrial', chosen: false },
      entries: { payload: { text: '4', unit: 'kg' } },
    }, defaults);
    expect(brief.requirements).toContainEqual({ id: 'payload', label: 'Payload', value: 4, unit: 'kg', provenance: 'user-stated' });
    expect(brief.requirements).toContainEqual({ id: 'budget', label: 'Budget', value: 300, unit: 'USD', provenance: 'user-stated' });
    expect(brief.requirements).toContainEqual({ id: 'process-cnc-milling', label: 'Process', value: 'CNC milling', unit: null, provenance: 'user-stated' });
  });

  it('does not put an arm’s payload on a hand', () => {
    expect(scopedReading('A robot hand', 'hand', 'robot', defaults).values.payload).toBeUndefined();
  });
});

describe('the safety factor a project asks for', () => {
  it('is 2 until the project says otherwise, and the default is not stored', () => {
    const charter = newCharter(arm, 'typed');
    expect(requiredSafetyFactorOf(charter)).toBe(2);
    expect(requiredSafetyFactorOf(null)).toBe(2);
    const stricter = withRequiredSafetyFactor(charter, 3.5);
    expect(requiredSafetyFactorOf(stricter)).toBe(3.5);
    expect(stricter.requiredSafetyFactor).toBe(3.5);
    expect('requiredSafetyFactor' in withRequiredSafetyFactor(stricter, 2)).toBe(false);
  });

  it('stays through a change of purpose, and is refused outside 1 to 100', () => {
    const stricter = withRequiredSafetyFactor(newCharter(arm, 'typed'), 4);
    expect(revisePurpose(stricter, 'A robot hand for a lab, 3D printed', 'typed').requiredSafetyFactor).toBe(4);
    for (const value of [0.5, 0, -2, 101, NaN, Infinity]) expect(() => withRequiredSafetyFactor(stricter, value)).toThrow('from 1 to 100');
    expect(readCharter(JSON.parse(JSON.stringify(stricter)))).toEqual(stricter);
    for (const value of ['3', 0, 500, null]) expect(() => readCharter({ ...stricter, requiredSafetyFactor: value })).toThrow('cannot read');
  });

  it('is kept in the project manifest with the charter, and read back', async () => {
    const memory = memoryProject();
    const workspace = await Workspace.open(memory.workspace);
    const { id } = await workspace.create('Arm', { charter: withRequiredSafetyFactor(newCharter(arm, 'typed'), 3) });
    expect(requiredSafetyFactorOf(await workspace.charter(id))).toBe(3);
    await workspace.updateCharter(id, charter => withRequiredSafetyFactor(charter!, 1.5));
    expect(requiredSafetyFactorOf(await workspace.charter(id))).toBe(1.5);
  });
});

describe('the stored charter', () => {
  const text = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;

  it('lives in the project manifest beside whatever else is there', async () => {
    const memory = memoryProject();
    const workspace = await Workspace.open(memory.workspace);
    const { id, folder } = await workspace.create('Arm', { charter: newCharter(arm, 'voice') });
    expect(await workspace.charter(id)).toMatchObject({ version: 1, purpose: arm, source: 'voice' });

    const path = `${folder}/${PROJECT_MANIFEST}`;
    memory.files.set(path, encode({ ...text(memory.files.get(path)!), extra: 'kept' }));
    await workspace.updateCharter(id, current => acceptAllSuggestions(current!));
    expect(text(memory.files.get(path)!)).toMatchObject({ extra: 'kept', id, name: 'Arm', schema_version: '1.0' });
    expect(pendingSuggestions(await workspace.charter(id))).toEqual([]);
    await workspace.updateCharter(id, () => null);
    expect(text(memory.files.get(path)!)).not.toHaveProperty('charter');
  });

  it('is absent from a project made before charters, which still opens', async () => {
    const memory = memoryProject();
    memory.files.set(PROJECT_MANIFEST, encode({ format: 'mechaflow-cad.managed-project', schema_version: '1.0', id: 'old-1', name: 'Old', assets: [] }));
    const workspace = await Workspace.open(memory.workspace);
    expect(workspace.state.activeProjectId).toBe('old-1');
    expect(await workspace.charter('old-1')).toBeNull();
  });

  it('is never written over when it cannot be read', async () => {
    const memory = memoryProject();
    const workspace = await Workspace.open(memory.workspace);
    const { id, folder } = await workspace.create('Arm');
    const path = `${folder}/${PROJECT_MANIFEST}`;
    memory.files.set(path, encode({ ...text(memory.files.get(path)!), charter: { version: 9 } }));
    const before = memory.files.get(path);
    await expect(workspace.updateCharter(id, () => newCharter(arm, 'typed'))).rejects.toThrow('cannot read');
    expect(memory.files.get(path)).toBe(before);
    expect(() => readCharter({ version: 1, purpose: 'x y', source: 'typed', suggestions: [{ field: 'nope' }] })).toThrow();
  });
});
