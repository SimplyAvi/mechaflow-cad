/* Where to buy the standard parts of a design: the kinds of store that may sell each kind of
 * part, and the nearest of the user's own stores of those kinds. It never says a store has a
 * part or what it costs. The optional online lookup that fills the list sits below it. */

import { useId } from 'react';
import { ShopContact } from '../shops/ShopContact';
import { SourceNote } from '../shops/SourceNote';
import { storeTypeNames, listOf } from '../shops/storeTypes';
import type { Shops } from '../shops/useShops';
import { useUnits } from '../units/UnitsContext';
import { NearbyStores, type NearbyStoresProps } from './NearbyStores';
import type { DesignNeeds } from './parts';
import { buyGroups, storesFor } from './soldAt';

const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`;

export function WhereToBuy({ needs, shops, today, lookup }: { needs: DesignNeeds; shops: Shops; today: string; lookup?: Pick<NearbyStoresProps, 'makeProvider' | 'now'> }) {
  const id = useId();
  const units = useUnits();
  const groups = buyGroups(needs.standard, needs.harness);
  return <section aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>Where to buy</h3>
    {!groups.length ? <p className="sourcing-empty">This design places no standard part or wire to buy.</p> : <>
      <p className="sourcing-quiet">
        The kinds of store that may sell each part, and the nearest ones you have listed. Nothing here says a store has a part in stock or what it costs: call to confirm.
      </p>
      {groups.map(group => {
        const options = storesFor(group, shops.shops, shops.location);
        const types = listOf(group.types.map(type => storeTypeNames[type].many));
        return <article key={group.category} className="buy-group" aria-label={`Where to buy ${group.label.toLowerCase()}`}>
          <h4>{group.label} <span>{group.pieces === null ? `${units.text('length', group.lengthMm ?? 0)} cut length` : count(group.pieces, 'piece')}</span></h4>
          <p>May be sold at {types}. {group.note}{group.category === 'wire' && needs.unroutedRuns > 0 && ` Wire for ${count(needs.unroutedRuns, 'run')} with no route yet is not counted.`}</p>
          {(group.category === 'wire' || group.category === 'connector') && <ul className="buy-lines" aria-label={`${group.label} to buy`}>
            {needs.harness.filter(line => line.item === (group.category === 'wire' ? 'Wire' : 'Connector')).map(line =>
              <li key={line.description}>{line.description}: {line.unit === 'mm' ? units.text('length', line.quantity) : count(line.quantity, 'piece')}</li>)}
          </ul>}
          {shops.status === 'loading' ? <p className="sourcing-quiet" role="status">Reading your shops…</p>
            : options.length ? <ol className="buy-stores" aria-label={`Nearest stores for ${group.label.toLowerCase()}`}>
              {options.map(({ shop, type, km, mentions }) => <li key={shop.id}>
                <div className="sourcing-shop-head">
                  <strong>{shop.name}</strong>
                  <span className="sourcing-badge is-kind">{storeTypeNames[type].one}</span>
                  <span className="sourcing-facts">{km === null ? (shops.location ? 'distance unknown' : 'no location set') : units.distance(km)}{shop.place && ` · ${shop.place}`}</span>
                </div>
                <ShopContact shop={shop} />
                <p className="sourcing-quiet">Call to confirm it has what you need.{mentions && ' Your note on this store lists it among what it supplies.'}</p>
                <SourceNote shop={shop} />
              </li>)}
            </ol>
            : <p className="sourcing-quiet">None of your listed stores is one of these kinds yet. Add one in the shop directory{shops.lookup?.enabled ? ', or use Find nearby stores below' : ', or turn on Find nearby stores below'}.</p>}
        </article>;
      })}
    </>}
    <NearbyStores shops={shops} today={today} {...lookup} />
  </section>;
}
