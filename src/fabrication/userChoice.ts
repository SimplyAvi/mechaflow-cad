/* The process a part has because the user said so before any analysis: they will 3D print
 * everything, or this part. Only that is read here. Nothing else sets a process by itself.
 * See docs/fabrication.md. */

import { editDocument } from '../precision/documentFile';
import { isStandardPart, type CadDocument, type PartDocument, type PrintProcess } from '../precision/documents';
import { printProcesses, printsWith, setProcess } from '../precision/printing';
import type { Charter } from '../workspace/charter';

export interface PrintingSaid {
  process: PrintProcess;
  /** Every part, or those named by one of these words. */
  scope: 'all' | string[];
  /** The words that say it. */
  quote: string;
}

const MENTION = /\b(?:(?:3[- ]?d|fdm|fff|resin|sla|msla|sls)[- ]?print(?:ed|ing)?|3[- ]?d[- ]?print)\b/i;
const EVERYTHING = /\b(everything|every (?:part|piece)|all of (?:it|them)|(?:all|fully|entirely|completely|wholly) (?:3[- ]?d|fdm|resin)|all (?:the |its |of the )?(?:parts|pieces)|print(?:ing)? (?:it|them|them all|it all)\b)/i;
/** Words for the whole thing, which a part's name never is. */
const WHOLE = new Set(['it', 'this', 'that', 'they', 'thing', 'design', 'robot', 'arm', 'hand', 'machine', 'device', 'project', 'vehicle', 'car', 'one', 'everything', 'part', 'piece']);
const STOP = /\b(for|on|in|at|to|with|and|that|which|so|by|using|from|of|under|is|are|will)\b.*$/i;

const singular = (word: string) => word.toLowerCase().replace(/(?<=[^s])s$/, '');
/** The head noun of each thing in a phrase such as "gripper fingers and covers". */
const heads = (phrase: string): string[] => {
  const words = phrase.replace(STOP, '').match(/[a-z]+/gi) ?? [];
  const head = words.at(-1);
  return head ? [singular(head)] : [];
};

function readClause(clause: string, first: boolean): PrintingSaid['scope'] | null {
  const mention = MENTION.exec(clause);
  if (!mention) return null;
  const before = clause.slice(0, mention.index), after = clause.slice(mention.index + mention[0].length).trim();
  if (/\b(no|not|without|never)\b[^,.;]{0,12}$/i.test(before)) return null;
  if (EVERYTHING.test(clause)) return 'all';
  const named = (phrase: string): PrintingSaid['scope'] | null => {
    const found = heads(phrase);
    if (!found.length) return null;
    return found.some(word => WHOLE.has(word)) ? 'all' : found;
  };
  // “with 3D printed fingers”
  if (/\b(with|and|plus|featuring|has|having)\s+(?:(?:a|an|the|its|some|custom|\d+|two|three|four)\s+){0,2}$/i.test(before)) return named(after);
  // “the fingers are 3D printed”, “with the gripper 3D printed”
  const subject = /\b(?:with (?:the |its )?|the |its )([a-z][a-z -]*?)\s+(?:(?:is|are|will be|being|to be)\s+)?$/i.exec(before);
  if (subject && /ed$/i.test(mention[0])) return named(subject[1]!);
  // “I will 3D print the base plate”
  const object = /^(?:the|a|an|its|my)\s+(.+)$/i.exec(after);
  if (object) return named(object[1]!);
  // “3D printed”, “3D printed for one wearer”
  if (/ed$/i.test(mention[0]) && (!after || /^(for|on|in|at|to|so|by|using|from)\b/i.test(after))) return 'all';
  // “A 3D printed robot arm”
  if (first && /^\s*(?:(?:a|an|my|our)\s+)?$/i.test(before) && /ed$/i.test(mention[0])) return 'all';
  // “I will 3D print it at home” is above; “to be made by 3D printing” is this.
  if (/\b(by|with|using|via|through)\s+$/i.test(before) && !after) return 'all';
  return null;
}

/** What a sentence says about 3D printing the thing or parts of it. Null where it says
 * nothing clear, such as a frame for a 3D printer. */
export function printingSaid(sentence: string): PrintingSaid | null {
  const clauses = sentence.split(/[,;:()]|\s[\u2014\u2013-]\s|\.\s/).map(item => item.trim()).filter(Boolean);
  let named: string[] = [], quote = '';
  const process: PrintProcess = /\b(resin|sla|msla)\b/i.test(sentence) ? 'sla' : /\b(sls|powder[- ]bed)\b/i.test(sentence) ? 'sls' : 'fdm';
  for (const [index, clause] of clauses.entries()) {
    const scope = readClause(clause, index === 0);
    const said = clause.replace(/[.!?]+$/, '');
    if (scope === 'all') return { process, scope, quote: said };
    if (scope) { named = [...named, ...scope]; quote ||= said; }
  }
  return named.length ? { process, scope: named, quote } : null;
}

export interface ChosenProcess {
  process: PrintProcess;
  /** Where the choice came from, as shown to the user. */
  from: string;
}

const charterPrinting = (charter: Charter) => charter.suggestions.find(item => item.id === 'process:fdm-3d-printing');
/** Rejected, or changed to another process. */
const turnedDown = (suggestion: Charter['suggestions'][number]) => suggestion.status === 'rejected' || suggestion.value !== 'fdm-3d-printing';

const covers = (said: PrintingSaid, part: PartDocument): boolean =>
  said.scope === 'all' || (part.name.match(/[a-z]+/gi) ?? []).some(word => said.scope.includes(singular(word)));

/** A print process that takes the part's material. The stated one comes first. */
function printingFor(part: PartDocument, stated: PrintProcess): PrintProcess | null {
  const material = part.material?.materialId;
  if (!material || printsWith(material, stated)) return stated;
  return (Object.keys(printProcesses) as PrintProcess[]).find(id => printsWith(material, id)) ?? null;
}

/** The purpose's own words on printing, unless the user has since turned down or changed the
 * process the charter read from them. */
export function statedInPurpose(charter: Charter): PrintingSaid | null {
  const suggestion = charterPrinting(charter);
  return suggestion && turnedDown(suggestion) ? null : printingSaid(charter.purpose);
}

/** What the user has said about how this part is made, if anything. */
export function chosenFor(part: PartDocument, charter: Charter | null | undefined, documents: CadDocument[]): ChosenProcess | null {
  if (isStandardPart(part) || part.source.kind !== 'custom') return null;
  const found = (stated: PrintProcess, from: string): ChosenProcess | null => {
    const process = printingFor(part, stated);
    return process && { process, from };
  };
  if (charter?.printEverything) return found('fdm', 'your project setting “3D print every part”');

  const suggestion = charter && charterPrinting(charter);
  // The user has said otherwise.
  if (suggestion && turnedDown(suggestion)) return null;
  const purpose = charter && printingSaid(charter.purpose);
  if (purpose && covers(purpose, part)) return found(purpose.process, `the project purpose: “${purpose.quote}”`);
  if (!purpose && suggestion?.status === 'accepted') return found('fdm', 'the process accepted in the project charter');

  const statement = documents.flatMap(design => design.kind === 'assembly' && design.brief
    && design.nodes.some(node => node.part?.documentId === part.id) ? [design.brief.statement] : [])[0];
  const said = statement === undefined ? null : printingSaid(statement);
  return said && covers(said, part) ? found(said.process, `what you said you are building: “${said.quote}”`) : null;
}

/** The record on a part of where its process came from, or that the user cleared it. */
export interface ProcessChoice { process: PrintProcess | null; from: string }

export const processChoiceOf = (part: PartDocument): ProcessChoice | undefined => part.metadata.processChoice as ProcessChoice | undefined;

/** Whether the user's choice is still to be put on the part. Once it has been, or once the
 * user has set the part back to undecided, it is not put there again. */
export const takesChoice = (part: PartDocument): boolean => !part.manufacturing && !processChoiceOf(part);

export const withChoice = (part: PartDocument, chosen: ChosenProcess): PartDocument =>
  editDocument(setProcess(part, chosen.process), draft => { draft.metadata.processChoice = { process: chosen.process, from: chosen.from }; });

/** The part's process set by hand, which replaces anything recorded about where it came from. */
export const chooseProcess = (part: PartDocument, process: Parameters<typeof setProcess>[1]): PartDocument =>
  editDocument(setProcess(part, process), draft => {
    if (process) delete draft.metadata.processChoice;
    else draft.metadata.processChoice = { process: null, from: 'you' };
  });
