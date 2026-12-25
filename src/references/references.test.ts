import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { memoryProject } from '../test/memoryDirectory';
import { sources } from '../library/catalog';
import { entryId, readEntry, seedEntries } from './entry';
import { parseImport } from './importer';
import { REFERENCE_INDEX, ReferenceLibrary, storedName } from './library';
import { linkReference, linksFor, recordCompliance, unlinkReference } from './links';
import { searchEntries } from './search';

const regulation = {
  kind: 'regulation', issuingBody: 'Example Agency', identifier: 'EX-100', edition: '2024',
  title: 'Exhaust limits for small engines', summary: 'Caps tailpipe output by engine class.',
  url: 'https://example.org/ex-100', tags: ['emissions', 'combustion-engine'],
};
const datasheet = { kind: 'datasheet', issuingBody: 'Example Motors', identifier: 'M-7', title: 'Gear motor M-7', summary: 'Torque and speed curves of a small gear motor.', tags: ['motor'] };

const design = (): AssemblyDocument => ({
  ...newAssembly('Arm'),
  brief: { statement: 'A robot arm', templateId: 'arm-industrial', requirements: [
    { id: 'payload', label: 'Payload', value: 5, unit: 'lb', provenance: 'user-stated' },
    { id: 'reach', label: 'Reach', value: 0.5, unit: 'm', provenance: 'defaulted' },
  ] },
});

describe('reference entries', () => {
  it('ships the four advisory rules as project rules, not standards', () => {
    const rules = seedEntries.filter(entry => entry.kind === 'advisory-rule');
    expect(rules.map(entry => entry.identifier)).toEqual([
      'advisory-safety-factor-prompt', 'advisory-printed-part-anisotropy', 'manufacturer-bend-radius-required', 'licensed-standards-not-redistributed',
    ]);
    expect(rules.every(entry => entry.url === null && entry.file === null)).toBe(true);
    expect(rules[2].tags).toContain('wire-harness');
    expect(rules[2].summary).toContain('Do not invent cable flex ratings');
  });

  it('ships every source of the standard-parts library as a linked datasheet', () => {
    const datasheets = seedEntries.filter(entry => entry.kind === 'datasheet');
    expect(datasheets.map(entry => entry.url)).toEqual(sources.map(source => source.url));
    expect(datasheets.every(entry => entry.retrievedOn && entry.tags.includes('standard parts library'))).toBe(true);
    expect(new Set(seedEntries.map(entry => entry.id)).size).toBe(seedEntries.length);
  });

  it('derives identity from kind, issuer, identifier and edition, ignoring case and spacing', () => {
    const entry = readEntry(regulation);
    expect(entry.id).toBe('regulation|example agency|ex-100|2024');
    expect(readEntry({ ...regulation, issuingBody: ' example   AGENCY ', title: 'Renamed' }).id).toBe(entry.id);
    expect(entryId({ ...entry, edition: '2025' })).not.toBe(entry.id);
  });

  it.each([
    ['an unknown kind', { kind: 'law' }, /kind must be one of/],
    ['a missing summary', { summary: '' }, /summary is missing/],
    ['copied clauses instead of a paraphrase', { summary: 'x'.repeat(1501) }, /longer than 1500/],
    ['a regulation with no official source', { url: null }, /url to the official source is required/],
    ['a script as the link', { url: 'javascript:alert(1)' }, /http or https/],
    ['an impossible date', { retrievedOn: '2026-02-30' }, /YYYY-MM-DD/],
  ])('refuses %s', (_, change, message) => {
    expect(() => readEntry({ ...regulation, ...change })).toThrow(message);
  });

  it('lets a datasheet stand without a link, for an attached copy', () => {
    expect(readEntry(datasheet)).toMatchObject({ url: null, edition: null, file: null });
  });
});

describe('importing', () => {
  it('reads CSV with quoted commas, line breaks, semicolon tags and spreadsheet headers', () => {
    const csv = '﻿Kind,Issuing body,Identifier,Edition,Title,Summary,Official link,Tags\r\n'
      + 'regulation,Example Agency,EX-100,2024,"Exhaust limits, small engines","Caps output.\nBy ""engine class"".",https://example.org/ex-100,emissions; Combustion\r\n'
      + ',,,,,,,\r\n'
      + 'library part,Example Motors,M-7,,Gear motor,Small gear motor.,,motor\r\n';
    expect(parseImport('refs.csv', csv)).toMatchObject([
      { title: 'Exhaust limits, small engines', summary: 'Caps output.\nBy "engine class".', tags: ['emissions', 'combustion'] },
      { kind: 'library-part', edition: null, url: null },
    ]);
  });

  it('reads a JSON list or a references object', () => {
    expect(parseImport('a.json', JSON.stringify([regulation, datasheet]))).toHaveLength(2);
    expect(parseImport('a.json', JSON.stringify({ references: [{ ...datasheet, issuing_body: datasheet.issuingBody, issuingBody: undefined }] }))[0].issuingBody).toBe('Example Motors');
  });

  it('imports nothing when any row is wrong, and names the rows', () => {
    const csv = 'kind,issuing_body,identifier,title,summary\ndatasheet,A,1,One,Fine.\ndatasheet,A,2,Two,\nnope,A,3,Three,Fine.\n';
    expect(() => parseImport('refs.csv', csv)).toThrow(/Nothing was imported.*Row 3: summary is missing.*Row 4: kind must be one of/);
  });

  it.each([
    ['an unknown column, such as the protected text', JSON.stringify([{ ...datasheet, full_text: 'clause 1' }]), /unknown field "full_text"/],
    ['a repeated identity', JSON.stringify([datasheet, datasheet]), /repeats M-7/],
    ['broken JSON', '[{', /not valid JSON/],
    ['an empty list', '[]', /no references/],
    ['an unclosed quote', 'kind,title\ndatasheet,"open', /never closed/],
  ])('refuses %s', (_, text, message) => {
    expect(() => parseImport('refs', text)).toThrow(message);
  });
});

describe('search', () => {
  const entries = [...seedEntries, readEntry(regulation), readEntry(datasheet)];
  const found = (query: string, kind?: 'datasheet') => searchEntries(entries, query, kind).map(entry => entry.identifier);

  it('matches every word across summaries and tags, by prefix', () => {
    // "engine" is also a prefix of Engineering ToolBox, whose table speaks of property class.
    expect(found('engine class')).toEqual(['EX-100', 'Metric nut proof loads']);
    // The shipped vehicle rules on exhaust pollutants are found too, the WLTP and OBD ones by their emissions tag.
    expect(found('emiss').sort()).toEqual([
      '13 CCR 1968.2', '40 CFR Part 600', '40 CFR Part 86', 'EX-100', 'Regulation (EU) 2017/1151', 'Regulation (EU) 2024/1257', 'UN GTR No. 15',
    ]);
    // US rules write telltale and UN and ISO ones tell-tale; either spelling finds all four.
    for (const spelling of ['telltale', 'tell-tale']) {
      expect(found(spelling).sort()).toEqual(['49 CFR 571.101', 'ISO 2575', 'UN Regulation No. 121', 'UN Regulation No. 13-H']);
    }
    expect(found('bend radius')).toEqual(['manufacturer-bend-radius-required']);
    expect(found('wire-harness')).toEqual(['manufacturer-bend-radius-required']);
    expect(found('engine helicopter')).toEqual([]);
  });

  it('ranks a tag match above a passing mention and filters by kind', () => {
    expect(found('motor example')[0]).toBe('M-7');
    expect(found('', 'datasheet')).toHaveLength(sources.length + 1);
    expect(found('')).toHaveLength(entries.length);
  });
});

describe('linking and compliance state', () => {
  const rule = seedEntries[0];

  it('links a requirement, unchecked, keeping the citation in the document', () => {
    const linked = linkReference(design(), 'payload', rule);
    const [link] = linksFor(linked, 'payload');
    expect(link).toMatchObject({ requirementId: 'payload', state: 'not-checked', reason: '', reference: { entryId: rule.id, identifier: rule.identifier, url: null } });
    expect(linksFor(linked, 'reach')).toEqual([]);
    expect(openDocument(JSON.parse(JSON.stringify(saveDocument(linked)))).document).toEqual(linked);
  });

  it('refuses a second link to the same reference and a missing requirement', () => {
    const linked = linkReference(design(), 'payload', rule);
    expect(() => linkReference(linked, 'payload', rule)).toThrow('twice');
    expect(() => linkReference(design(), 'speed', rule)).toThrow('missing requirement');
    expect(linkReference(linked, 'reach', rule).referenceLinks).toHaveLength(2);
  });

  it.each(['meets', 'does-not-meet', 'not-applicable'] as const)('records "%s" only with a reason', state => {
    const linked = linkReference(design(), 'payload', rule), id = linked.referenceLinks![0].id;
    expect(() => recordCompliance(linked, id, state, '   ')).toThrow('Say why');
    expect(recordCompliance(linked, id, state, ' Checked by hand. ').referenceLinks![0]).toMatchObject({ state, reason: 'Checked by hand.' });
  });

  it('can return to not checked, and unlinking the last leaves no list behind', () => {
    const linked = linkReference(design(), 'payload', rule), id = linked.referenceLinks![0].id;
    const reset = recordCompliance(recordCompliance(linked, id, 'meets', 'Yes.'), id, 'not-checked', '');
    expect(reset.referenceLinks![0]).toMatchObject({ state: 'not-checked', reason: '' });
    expect(unlinkReference(reset, id)).not.toHaveProperty('referenceLinks');
    expect(linked.referenceLinks![0].state).toBe('not-checked');
  });
});

describe('the local index', () => {
  beforeEach(() => vi.unstubAllGlobals());
  const pdf = new TextEncoder().encode('%PDF licensed copy');

  it('adds, updates in place keeping the file, and survives a reopen', async () => {
    const { directory, files } = memoryProject();
    const library = new ReferenceLibrary(directory);
    expect(await library.list()).toEqual([]);
    expect(await library.import([readEntry(datasheet)])).toMatchObject({ added: 1, updated: 0 });
    await library.attach(readEntry(datasheet).id, 'M-7 (licensed).pdf', pdf);
    expect(await library.import([readEntry({ ...datasheet, title: 'Revised' }), readEntry(regulation)])).toMatchObject({ added: 1, updated: 1 });

    const [motor] = await new ReferenceLibrary(directory).list();
    expect(motor).toMatchObject({ title: 'Revised', file: { name: 'M-7 (licensed).pdf', storedName: 'M-7 -licensed-.pdf', size: pdf.length } });
    expect([...await library.readFile(motor.file!)]).toEqual([...pdf]);
    // The copy is stored beside the index, never inside it.
    expect(new TextDecoder().decode(files.get(REFERENCE_INDEX))).not.toContain('licensed copy');
    expect([...files.keys()]).toContain(`references/files/${motor.file!.sha256}/${motor.file!.storedName}`);

    expect((await library.remove(motor.id)).map(entry => entry.identifier)).toEqual(['EX-100']);
  });

  it('refuses a changed attachment, a replaced built-in rule and a damaged index', async () => {
    const { directory, files } = memoryProject();
    const library = new ReferenceLibrary(directory);
    await library.import([readEntry(datasheet)]);
    const [entry] = await library.attach(readEntry(datasheet).id, 'a.pdf', pdf);
    files.set(`references/files/${entry.file!.sha256}/a.pdf`, new TextEncoder().encode('other'));
    await expect(library.readFile(entry.file!)).rejects.toThrow('changed since');

    await expect(library.import([seedEntries[0]])).rejects.toThrow('built-in reference');

    const damaged = new TextEncoder().encode('{"references":');
    files.set(REFERENCE_INDEX, damaged);
    await expect(library.import([readEntry(regulation)])).rejects.toThrow();
    expect(files.get(REFERENCE_INDEX)).toEqual(damaged);
  });

  it.each([['Été résumé.pdf', 'Ete resume.pdf'], ['../../etc/passwd', 'etc-passwd'], ['con.pdf', 'file-con.pdf'], ['.hidden', 'hidden'], ['???', 'file']])('stores %s under a safe name', (name, safe) => {
    expect(storedName(name)).toBe(safe);
  });
});
