/* How many parts the arm's plan has. The walkthrough says it in more than one episode, so every place that does reads it
 * from here, and it comes from the arm template, the one source of the plan. No browser code, so tests can read it. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Node { key: string; children?: Node[]; use?: string }

/** The part nodes of the industrial arm's plan: the leaves of its template, which the weight counts as "planned parts". */
export const armPlanSize = (): number => {
  const data = JSON.parse(readFileSync(resolve(process.cwd(), 'data/system-templates.json'), 'utf8')) as {
    fragments: Record<string, Node[]>; templates: { id: string; nodes: Node[] }[];
  };
  // A node that says `use` stands for the nodes of a shared fragment.
  const leaves = (nodes: Node[]): number => nodes.reduce((total, node) =>
    total + (node.use ? leaves(data.fragments[node.use]!) : node.children?.length ? leaves(node.children) : 1), 0);
  return leaves(data.templates.find((template) => template.id === 'arm-industrial')!.nodes);
};

const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** A count as the narration says it: "thirty two". */
export const spoken = (count: number): string => {
  if (count < 20) return ones[count]!;
  return [tens[Math.floor(count / 10)], count % 10 ? ones[count % 10] : ''].filter(Boolean).join(' ');
};
