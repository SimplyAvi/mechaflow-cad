/* Where a record that a lookup found came from, said wherever the record is shown: the
 * service, the day it was fetched, a link to the entry, and that nobody has checked it. */

import { OSM_COPYRIGHT_URL } from '../sourcing/osmStores';
import type { Shop } from './schema';
import { storeTypeNames, storeTypeOf } from './storeTypes';
import './shopParts.css';

/** Null for a shop the user typed or brought in themselves. */
export function SourceNote({ shop }: { shop: Pick<Shop, 'name' | 'kind' | 'source'> }) {
  const { source } = shop;
  if (!source) return null;
  const type = storeTypeOf(shop);
  return <p className="shop-source">
    <span className={`shop-source-badge${source.confirmedOn ? ' is-confirmed' : ''}`}>{source.confirmedOn ? `Confirmed by you ${source.confirmedOn}` : 'Unverified'}</span>
    {' '}
    {type && `${storeTypeNames[type].one}. `}
    From <a href={`https://www.openstreetmap.org/${source.reference}`} target="_blank" rel="noreferrer">OpenStreetMap<span className="sr-only">, entry for {shop.name}, opens in a new tab</span></a>,
    fetched {source.fetchedOn}. {source.confirmedOn ? '' : 'Call to confirm it exists, its hours and what it stocks. '}
    <span className="shop-source-licence">Data © <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">OpenStreetMap contributors<span className="sr-only">, licence, opens in a new tab</span></a>, ODbL.</span>
  </p>;
}
