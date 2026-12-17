/* Where checks register. Anything that can say whether the design works adds a provider
 * here once, and its entries appear in the Checks panel, the ribbon count, the tree marks and
 * the report with no other change. The checks built so far are in `providers.ts`; fit and
 * interference, screw-and-hole match, motor torque and bolt joints plug in the same way. */

import type { CheckProvider } from './types';

const providers: CheckProvider[] = [];

/** Add a provider, or replace the one with the same id. */
export function registerChecks(provider: CheckProvider): void {
  const at = providers.findIndex(item => item.id === provider.id);
  if (at >= 0) providers[at] = provider;
  else providers.push(provider);
}

export const registeredChecks = (): readonly CheckProvider[] => providers;
