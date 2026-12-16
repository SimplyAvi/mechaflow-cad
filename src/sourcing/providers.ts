/* Where a quoting service would plug in. None is connected: sourcing works entirely from
 * the user's own figures, and nothing here makes a network request. An adapter is optional,
 * off until the user turns it on, and only its own checked answer is ever called a quote.
 * See docs/sourcing.md. */

import { calendarDate, object } from '../shops/schema';
import type { QuotePacket } from './packet';

export interface QuoteProvider {
  id: string;
  name: string;
  /** What leaves this computer and where it goes, for the user to read before turning it on. */
  sends: string;
  /** Ask for a quote. The answer is untrusted and is checked before it is shown. */
  requestQuote(packet: QuotePacket, signal?: AbortSignal): Promise<unknown>;
}

export interface ProviderQuote {
  providerId: string;
  /** The provider's own number for the quote. */
  reference: string;
  totalUsd: number;
  leadTimeDays: number | null;
  validUntil: string;
  receivedOn: string;
}

/** The adapters built into this version. */
export const quoteProviders: readonly QuoteProvider[] = [];

export function readProviderQuote(value: unknown, providerId: string, today: string): ProviderQuote {
  const quote = object(value, 'A provider’s quote', ['reference', 'totalUsd', 'leadTimeDays', 'validUntil']);
  const { reference, totalUsd, leadTimeDays } = quote;
  if (typeof reference !== 'string' || !reference.trim() || reference.length > 200) throw Error('The quote has no reference number.');
  if (typeof totalUsd !== 'number' || !Number.isFinite(totalUsd) || totalUsd <= 0) throw Error('The quote has no price.');
  if (leadTimeDays !== null && (typeof leadTimeDays !== 'number' || !Number.isFinite(leadTimeDays) || leadTimeDays < 0)) throw Error('The quote’s lead time is not a number of days.');
  const validUntil = calendarDate(quote.validUntil, 'Quote valid until');
  if (validUntil < today) throw Error(`The quote expired after ${validUntil}.`);
  return { providerId, reference: reference.trim(), totalUsd, leadTimeDays, validUntil, receivedOn: today };
}

/** Send a packet to a provider the user has turned on, and check what comes back. */
export async function askProvider(provider: QuoteProvider, packet: QuotePacket, enabled: ReadonlySet<string>, today: string, signal?: AbortSignal): Promise<ProviderQuote> {
  if (!enabled.has(provider.id)) throw Error(`${provider.name} is not turned on, so nothing was sent.`);
  return readProviderQuote(await provider.requestQuote(packet, signal), provider.id, today);
}
