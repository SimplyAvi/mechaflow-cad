/* The process label: what each code encodes, that it reads back, and that the code tables
 * cover everything a part can record. */
import { describe, expect, it } from 'vitest';
import data from '../../data/fabrication.seed.json';
import schema from '../../schema/document.schema.json';
import materials from '../../schema/materials.json';
import { editDocument } from '../precision/documentFile';
import { newPart, type PartDocument, type StepAspect } from '../precision/documents';
import { moldRules, processIds } from '../precision/processRules';
import {
  decodeLabel, encodeLabel, fabricationLabel, labelValues, segmentKeys, stepAspects, stepChoices, termOf, UNDECIDED, type LabelValues,
} from './label';

const part = (change: (draft: PartDocument) => void): PartDocument => editDocument(newPart('Bracket'), change);
const aluminum = { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' };

const schemaNames: Record<StepAspect, keyof typeof schema.$defs> = {
  'heat-treatment': 'HeatTreatmentStep', finish: 'FinishStep', marking: 'MarkingStep',
};

describe('label codes', () => {
  it('name every process, material, feedstock and step a part can record', () => {
    expect(Object.keys(data.processes).sort()).toEqual([...processIds, 'pcb'].sort());
    expect(Object.keys(data.materials).sort()).toEqual(materials.map(item => item.materialId).sort());
    const feedstocks = (['sand-casting', 'injection-molding'] as const).flatMap(process => moldRules(process).feedstocks.map(item => item.id));
    expect(Object.keys(data.feedstocks).sort()).toEqual(feedstocks.sort());
    for (const aspect of stepAspects) {
      const allowed = (schema.$defs[schemaNames[aspect]] as { properties: { choice: { enum: string[] } } }).properties.choice.enum;
      expect(Object.keys(stepChoices(aspect))).toEqual(allowed);
    }
  });

  it('can be told apart and never contain the separator or stand for “undecided”', () => {
    const tables = [data.processes, data.materials, data.feedstocks].map(table => Object.values(table).map(item => typeof item === 'string' ? item : item.code));
    const materialCodes = [...tables[1]!, ...tables[2]!];
    for (const codes of [tables[0]!, materialCodes, ...stepAspects.map(aspect => Object.values(stepChoices(aspect)).map(item => item.code))]) {
      expect(new Set(codes).size).toBe(codes.length);
      for (const code of codes) {
        expect(code).toMatch(/^[A-Z0-9]+$/);
        expect(code).not.toBe(UNDECIDED);
      }
    }
  });

  it('encode and decode every value of every segment', () => {
    const ids: Record<(typeof segmentKeys)[number], string[]> = {
      process: Object.keys(data.processes), material: [...Object.keys(data.materials), ...Object.keys(data.feedstocks)],
      'heat-treatment': Object.keys(stepChoices('heat-treatment')), finish: Object.keys(stepChoices('finish')), marking: Object.keys(stepChoices('marking')),
    };
    for (const key of segmentKeys) {
      for (const id of ids[key]) {
        const segment = decodeLabel(encodeLabel({ [key]: id } as LabelValues)).find(item => item.key === key)!;
        expect(segment.id).toBe(id);
        expect(segment.name).toBe(termOf(key, id)!.name);
      }
    }
  });

  it('reads a typed label whatever its case, and says which part of a wrong one is wrong', () => {
    expect(decodeLabel(' cnc-al6061-qt-an2-lm ').map(item => item.id)).toEqual(['cnc-milling', 'mat-aluminum-6061-t6', 'quench-temper', 'anodize-2', 'laser']);
    expect(decodeLabel('X-X-X-X-X').every(item => item.id === null && item.name === 'Not decided')).toBe(true);
    expect(() => decodeLabel('CNC-AL6061')).toThrow('5 codes');
    expect(() => decodeLabel('CNC-AL6061-0-GOLD-LM')).toThrow('“GOLD” is not a finish code.');
  });
});

describe('a part’s label', () => {
  it('has only what has been decided', () => {
    expect(fabricationLabel(newPart('Blank'))).toEqual({ code: 'X-X-X-X-X', complete: false });
    expect(fabricationLabel(part(draft => { draft.material = aluminum; })).code).toBe('X-AL6061-X-X-X');
    const made = part(draft => {
      draft.material = aluminum;
      draft.manufacturing = { process: 'cnc-milling', buildDirection: [0, 0, 1] };
      draft.fabrication = [{ id: 'marking', choice: 'laser' }, { id: 'heat-treatment', choice: 'none' }, { id: 'finish', choice: 'anodize-2' }];
    });
    expect(fabricationLabel(made)).toEqual({ code: 'CNC-AL6061-0-AN2-LM', complete: true });
  });

  it('names a mold’s feedstock as its material', () => {
    const cast = part(draft => {
      draft.material = aluminum;
      draft.manufacturing = { process: 'sand-casting', buildDirection: [0, 0, 1], feedstock: 'gray-iron' };
    });
    expect(fabricationLabel(cast).code).toBe('CAST-GIRON-X-X-X');
  });

  it('knows a circuit board by its material', () => {
    const board = part(draft => { draft.material = { materialId: 'mat-fr4-generic', name: 'Generic FR-4 PCB substrate' }; });
    expect(fabricationLabel(board).code).toBe('PCB-FR4-X-X-X');
  });

  it('leaves a material the catalog does not know undecided', () => {
    const odd = part(draft => { draft.material = { materialId: 'mat-unobtainium', name: 'Unobtainium' }; });
    expect(labelValues(odd)).toEqual({});
  });
});
