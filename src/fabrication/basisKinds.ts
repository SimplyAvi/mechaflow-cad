import type { DecisionBasis } from '../precision/documents';

export const basisKinds: Record<DecisionBasis['kind'], string> = {
  'process-rule': 'Process rule', 'material-data': 'Material data', standard: 'Standard', published: 'Published',
  'rule-of-thumb': 'Rule of thumb', 'your-choice': 'Your choice',
};
