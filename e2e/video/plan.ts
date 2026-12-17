/* How many parts the arm's plan has. The walkthrough says it in more than one episode, so every place that does reads it
 * from here, and it comes from the arm template, the one source of the plan. No browser code, so tests can read it. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Node { key: string; name: string; children?: Node[]; use?: string; item?: string }

/** A part node of the plan: its name, the group it is in, and whether it is a standard part to buy (it names a kind of library item). */
export interface PlanPart { name: string; group: string; standard: boolean }

/** The part nodes of the industrial arm's plan, in the order the Plan tab lists them: the leaves of its template, which the weight counts as "planned parts". */
export const armPlanParts = (): PlanPart[] => {
  const data = JSON.parse(readFileSync(resolve(process.cwd(), 'data/system-templates.json'), 'utf8')) as {
    fragments: Record<string, Node[]>; templates: { id: string; nodes: Node[] }[];
  };
  // A node that says `use` stands for the nodes of a shared fragment.
  const leaves = (nodes: Node[], group: string): PlanPart[] => nodes.flatMap((node) => node.use ? leaves(data.fragments[node.use]!, group)
    : node.children?.length ? leaves(node.children, group) : [{ name: node.name, group, standard: node.item !== undefined }]);
  return data.templates.find((template) => template.id === 'arm-industrial')!.nodes.flatMap((group) => leaves(group.children ?? [group], group.name));
};

/** How many parts the arm's plan has. */
export const armPlanSize = (): number => armPlanParts().length;

/** How many of them are standard parts to buy and how many are made, as the Plan tab counts them. */
export const armPlanCounts = (): { standard: number; made: number } => {
  const standard = armPlanParts().filter((part) => part.standard).length;
  return { standard, made: armPlanSize() - standard };
};

const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** A count as the narration says it: "thirty two". */
export const spoken = (count: number): string => {
  if (count < 20) return ones[count]!;
  return [tens[Math.floor(count / 10)], count % 10 ? ones[count % 10] : ''].filter(Boolean).join(' ');
};
