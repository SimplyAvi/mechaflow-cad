/* A first word on how to make a part of the system tree that has not been modeled. Only
 * its name is known, so this is a starting point for the kind of part, never for the part.
 * What it rests on is in data/fabrication.seed.json, under `byName`. */

import data from '../../data/fabrication.seed.json';
import type { DecisionBasis } from '../precision/documents';

export interface NodeAdvice { title: string; because: string; basis: DecisionBasis[] }

const sources = data.sources as Record<string, { title: string; url: string | null }>;

/** Null where the name says nothing about how the part is used. */
export function nodeAdvice(name: string): NodeAdvice | null {
  const rule = data.byName.find(item => new RegExp(`\\b(${item.match})\\b`, 'i').test(name));
  if (!rule) return null;
  const source = rule.source === null ? null : sources[rule.source];
  return {
    title: rule.title, because: rule.because,
    basis: [
      source ? { kind: 'published', text: rule.says, source: { title: source.title, url: source.url! } } : { kind: 'rule-of-thumb', text: rule.says, source: null },
      { kind: 'rule-of-thumb', text: `Which way “${name}” goes is read from its name alone. Nothing about it has been analyzed.`, source: null },
    ],
  };
}
