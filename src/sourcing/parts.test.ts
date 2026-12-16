// What a design needs from outside, and the rules a quoting service is held to.
import { describe, expect, it, vi } from 'vitest';
import { insertItem } from '../library/part';
import { insertPart, newAssembly, newPart, type PartDocument } from '../precision/documents';
import { designNeeds, sourcingDocuments } from './parts';
import type { QuotePacket } from './packet';
import { askProvider, quoteProviders, readProviderQuote, type QuoteProvider } from './providers';

const block = (name: string): PartDocument => ({
  ...newPart(name),
  features: [{ id: 'f', kind: 'imported-primitive', name: 'Block', primitive: { kind: 'box', size: [10, 10, 10] }, metadata: {} }] as PartDocument['features'],
  body: { id: 'b', featureId: 'f', color: '#5b7c99' },
});

describe('what a design needs', () => {
  it('counts each custom part once, with how many are placed, and lists standard parts to buy', () => {
    const bracket = block('Bracket'), cover = block('Cover');
    let design = insertPart(insertPart(insertPart(newAssembly('Rig'), bracket), bracket), cover);
    design = insertItem(design, 'bearing-608zz', 2);
    const needs = designNeeds(design, [design]);
    expect(needs.custom.map(item => [item.part.name, item.placed])).toEqual([['Bracket', 2], ['Cover', 1]]);
    expect(needs.standard).toMatchObject([{ quantity: 2, kind: 'standard' }]);
    expect(needs.standard[0].price).not.toBeNull();
  });

  it('notes a newer saved revision than the one placed', () => {
    const bracket = block('Bracket');
    const design = insertPart(newAssembly('Rig'), bracket);
    expect(designNeeds(design, [design, { ...bracket, revision: bracket.revision + 2 }]).custom[0].newer).toBe(bracket.revision + 2);
  });

  it('asks about a part on its own, and not one with nothing to make', () => {
    expect(designNeeds(block('Bracket'), []).custom).toMatchObject([{ placed: 1 }]);
    expect(designNeeds(newPart('Sketch only'), [])).toMatchObject({ custom: [], notModeled: ['Sketch only'] });
  });

  it('offers designs before parts', () => {
    const bracket = block('Bracket'), design = newAssembly('Rig');
    expect(sourcingDocuments([bracket, design]).map(item => item.name)).toEqual(['Rig', 'Bracket']);
  });
});

describe('a quoting service', () => {
  const answer = { reference: 'Q-1', totalUsd: 42, leadTimeDays: 9, validUntil: '2027-01-15' };
  const packet = {} as QuotePacket;
  const provider = (reply: unknown): QuoteProvider => ({ id: 'synthetic', name: 'Synthetic quoting (test data)', sends: 'Nothing: it is a test.', requestQuote: vi.fn(async () => reply) });

  it('is not built in, and is sent nothing until it is turned on', async () => {
    expect(quoteProviders).toEqual([]);
    const service = provider(answer);
    await expect(askProvider(service, packet, new Set(), '2026-12-16')).rejects.toThrow(/not turned on/);
    expect(service.requestQuote).not.toHaveBeenCalled();
    await expect(askProvider(service, packet, new Set(['synthetic']), '2026-12-16')).resolves.toEqual({ ...answer, providerId: 'synthetic', receivedOn: '2026-12-16' });
  });

  it.each([
    ['no reference', { ...answer, reference: ' ' }, /reference/],
    ['no price', { ...answer, totalUsd: 0 }, /price/],
    ['a lead time that is not days', { ...answer, leadTimeDays: 'soon' }, /lead time/],
    ['a price that has expired', { ...answer, validUntil: '2026-12-01' }, /expired/],
    ['a field nobody asked for', { ...answer, html: '<b>' }, /does not know/],
  ])('is not believed with %s', (_, value, message) => {
    expect(() => readProviderQuote(value, 'synthetic', '2026-12-16')).toThrow(message);
  });
});
