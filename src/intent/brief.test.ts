import { describe, expect, it } from 'vitest';
import { newAssembly } from '../precision/documents';
import { saveDocument } from '../precision/documentFile';
import { briefFrom, buildBrief, designName, payloadLb, reachMeters, readStatement, withStated, type Answers } from './brief';

const answers = (statement: string, over: Partial<Answers> = {}): Answers => {
  const reading = readStatement(statement);
  return {
    statement,
    domain: { id: reading.domainId, chosen: false },
    kind: { id: reading.kindId, chosen: false },
    entries: Object.fromEntries(Object.entries(reading.values).map(([field, read]) => [field, { text: String(read.value), unit: read.unit }])),
    ...over,
  };
};

describe('classifying what the user is building', () => {
  it.each([
    ['Industrial pick and place robot arm, 5 lb payload, 0.5 m reach', 'arm', 'industrial'],
    ['A prosthetic arm for a child', 'arm', 'human'],
    ['A robot arm', 'arm', null],
    ['A SCARA for a factory', 'arm', 'industrial'],
    ['A human hand with a palm, an index finger and a thumb', 'hand', 'anatomical'],
    ['A three finger gripper', 'hand', 'robot'],
    ['A hand', 'hand', null],
    ['A humanoid arm with a hand', 'arm', 'human'],
    ['A car that reaches 120 km/h', 'vehicle', null],
    ['An electric car', 'vehicle', 'electric'],
    ['A petrol hatchback', 'vehicle', 'combustion'],
    ['A robot arm that welds car bodies', 'arm', null],
    ['A boat that reaches 30 km/h', null, null],
    ['A hand-built chair', null, null],
    ['A table made by hand', null, null],
  ])('reads "%s"', (statement, domainId, kindId) => {
    expect(readStatement(statement)).toMatchObject({ domainId, kindId });
  });

  it('asks rather than guesses when the words point at two kinds', () => {
    expect(readStatement('A prosthetic robot hand').kindId).toBeNull();
  });

  it('keeps the numbers in the units the user said', () => {
    expect(readStatement('arm that lifts 12 kg with 400 mm reach and a 5 s cycle').values).toEqual({
      payload: { value: 12, unit: 'kg', provenance: 'user-stated' },
      reach: { value: 400, unit: 'mm', provenance: 'user-stated' },
      'cycle-time': { value: 5, unit: 's', provenance: 'user-stated' },
    });
  });

  it.each([
    ['A hand with 4 fingers', 4, 'user-stated'],
    ['A three-jaw gripper', 3, 'user-stated'],
    ['A hand with four fingers and a thumb', 5, 'inferred'],
    ['A hand with an index finger and a thumb', 2, 'inferred'],
    ['A hand with index, middle and ring fingers', 3, 'inferred'],
  ])('counts the fingers in "%s"', (statement, value, provenance) => {
    expect(readStatement(statement).values.digits).toMatchObject({ value, provenance });
  });
});

describe('requirement provenance', () => {
  it('marks stated, inferred and assumed values apart', () => {
    const brief = buildBrief(answers('Industrial pick and place robot arm, 5 lb payload, 0.5 m reach'));
    expect(brief.templateId).toBe('arm-industrial');
    expect(brief.requirements.map(({ id, value, unit, provenance }) => [id, value, unit, provenance])).toEqual([
      ['design-type', 'Robot arm', null, 'inferred'],
      ['kind', 'Industrial pick-and-place', null, 'inferred'],
      ['payload', 5, 'lb', 'user-stated'],
      ['reach', 0.5, 'm', 'user-stated'],
      ['cycle-time', 5, 's', 'defaulted'],
    ]);
    expect(designName(brief)).toBe('Pick-and-place arm');
  });

  it('records an answered question and a typed or changed number as the user’s', () => {
    const brief = buildBrief(answers('A robot arm, 5 lb payload', {
      kind: { id: 'human', chosen: true },
      entries: { payload: { text: '7', unit: 'lb' }, reach: { text: '700', unit: 'mm' } },
    }));
    expect(brief.requirements.filter(item => item.id !== 'design-type').map(item => [item.id, item.value, item.provenance])).toEqual([
      ['kind', 'Human or prosthetic arm', 'user-stated'],
      ['payload', 7, 'user-stated'],
      ['reach', 700, 'user-stated'],
    ]);
  });

  it('records only what was said when no template applies', () => {
    const brief = buildBrief(answers('A camera slider with 800 mm travel'));
    expect(brief).toMatchObject({ templateId: null, requirements: [{ id: 'reach', value: 800, unit: 'mm', provenance: 'user-stated' }] });
    expect(designName(brief)).toBe('New design');
  });

  it('refuses a number that is not one', () => {
    expect(() => buildBrief(answers('A robot arm', { kind: { id: 'human', chosen: true }, entries: { payload: { text: 'lots', unit: 'kg' } } })))
      .toThrow('Payload needs a number above zero.');
    expect(() => buildBrief(answers('A hand', { kind: { id: 'robot', chosen: true }, entries: { digits: { text: '2.5', unit: null } } })))
      .toThrow('whole number');
  });

  it('converts to the units analysis uses, and takes later edits as stated', () => {
    const brief = buildBrief(answers('A human arm, 2 kg payload, 500 mm reach'));
    expect(payloadLb(brief)).toBe(4.409);
    expect(reachMeters(brief)).toBe(0.5);
    const edited = withStated(brief, 'reach', 0.9, 'm');
    expect(reachMeters(edited)).toBe(0.9);
    expect(edited.requirements.find(item => item.id === 'reach')?.provenance).toBe('user-stated');
  });

  it('is accepted by the document schema and survives untyped storage', () => {
    const brief = buildBrief(answers('A human hand'));
    const file = saveDocument({ ...newAssembly('Anatomical hand'), brief });
    expect(file.document).toMatchObject({ brief });
    expect(briefFrom(JSON.parse(JSON.stringify(brief)))).toEqual(brief);
    expect(briefFrom({ statement: 'x', requirements: [{ id: 'a' }] })).toBeUndefined();
    expect(briefFrom(undefined)).toBeUndefined();
  });
});
