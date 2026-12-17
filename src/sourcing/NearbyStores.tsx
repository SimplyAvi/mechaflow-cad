/* Find nearby stores: an optional online lookup of hardware, home-improvement, trade,
 * electronics and electrical stores around the user, from OpenStreetMap. It is off until the user turns it on. Before and
 * after, the panel says exactly what is sent and to whom, shows the rounded location and the
 * requests as they will be made, and puts what comes back in the shop directory, marked as
 * from OpenStreetMap, dated and unverified. The exact location never leaves this computer. */

import { useEffect, useId, useRef, useState } from 'react';
import { ChoiceSwitch } from '../shops/ChoiceSwitch';
import { foldFound, nearest, shopFromStore, unverified } from '../shops/lookupShops';
import { MAX_RECENT_LOOKUPS, coarseAreas, readServiceUrl, type CoarseArea, type NearbyLookup } from '../shops/schema';
import { listOf, storeTypeNames, storeTypes } from '../shops/storeTypes';
import type { Shops } from '../shops/useShops';
import { useUnits } from '../units/UnitsContext';
import { OSM_ATTRIBUTION, OSM_COPYRIGHT_URL, OSM_POLICY_URL, OSM_SERVICE_URL, HALF_BOX_DEG, coarsePoint, osmStoreProvider, pointText } from './osmStores';
import { askStoreProvider, type StoreLookupProvider } from './providers';

const DAY_MS = 24 * 60 * 60 * 1000;
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`;

const off: NearbyLookup = { enabled: false, area: 'about-10-km', serviceUrl: null, recent: [] };

export interface NearbyStoresProps {
  shops: Shops;
  today: string;
  /** The provider to ask for a given server. Tests give one with the network stubbed. */
  makeProvider?: (serviceUrl: string | null) => StoreLookupProvider;
  now?: () => Date;
}

export function NearbyStores({ shops, today, makeProvider = serviceUrl => osmStoreProvider({ serviceUrl }), now = () => new Date() }: NearbyStoresProps) {
  const id = useId();
  const units = useUnits();
  const lookup = shops.lookup ?? off;
  const provider = makeProvider(lookup.serviceUrl);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [address, setAddress] = useState(lookup.serviceUrl ?? '');
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const host = (() => { try { return new URL(lookup.serviceUrl ?? OSM_SERVICE_URL).host; } catch { return ''; } })();
  const ready = shops.status === 'ready';
  const around = shops.location ? coarsePoint(shops.location, lookup.area) : null;
  const requests = around ? provider.describe({ around, types: storeTypes }) : [];
  const waiting = unverified(shops.shops);

  const choose = async (change: Partial<NearbyLookup>) => {
    setProblem('');
    try {
      await shops.change(directory => ({ ...directory, lookup: { ...(directory.lookup ?? off), ...change } }));
    } catch (cause) {
      setProblem(message(cause));
    }
  };

  const useAddress = async () => {
    try {
      const serviceUrl = readServiceUrl(address);
      await choose({ serviceUrl });
      setAddress(serviceUrl ?? '');
      setStatus(serviceUrl ? `Searches now go to ${new URL(serviceUrl).host}.` : 'Searches go to the public OpenStreetMap server again.');
    } catch (cause) {
      setProblem(message(cause));
    }
  };

  const find = async () => {
    setProblem('');
    setStatus('');
    if (!shops.location || !around) { setProblem('Set your location first. It is rounded before anything is sent.'); return; }
    const cell = pointText(around, lookup.area);
    const asked = lookup.recent.find(item => item.cell === cell && item.area === lookup.area && now().getTime() - Date.parse(item.at) < DAY_MS);
    if (asked) {
      setStatus(`You already searched this area on ${new Date(asked.at).toLocaleString()}, and its ${count(asked.found, 'store')} ${asked.found === 1 ? 'is' : 'are'} in your directory. The service asks apps not to repeat a search, so it can be asked again tomorrow.`);
      return;
    }
    const control = new AbortController();
    running.current = control;
    setBusy(true);
    setStatus(`Asking ${host}… this takes a few seconds.`);
    try {
      const { stores, problems } = await askStoreProvider(provider, { around, types: storeTypes }, new Set(lookup.enabled ? [provider.id] : []), today, control.signal);
      const found = nearest(stores, shops.location).map(shopFromStore);
      let result = { added: 0, refreshed: 0, kept: 0, skipped: 0 };
      // Remember the area only when every search was answered, so a failed one can be tried again.
      const record = !problems.length;
      await shops.change(directory => {
        const folded = foldFound(directory.shops, found);
        result = folded;
        const previous = directory.lookup ?? off;
        const recent = record ? [{ cell, area: lookup.area, at: now().toISOString(), found: found.length }, ...previous.recent].slice(0, MAX_RECENT_LOOKUPS) : previous.recent;
        return { ...directory, shops: folded.shops, lookup: { ...previous, recent } };
      });
      const done = [result.added && `added ${count(result.added, 'store')}`, result.refreshed && `refreshed ${result.refreshed}`, result.kept && `left ${result.kept} you changed or confirmed as they were`].filter(Boolean).join(', ');
      if (found.length) {
        setStatus(`${done ? done.replace(/^./, letter => letter.toUpperCase()) : 'Found nothing new'}. ${result.skipped ? `${count(result.skipped, 'more store')} did not fit in your directory. ` : ''}They are marked unverified: call to confirm they exist, their hours and what they stock.`);
      } else if (problems.length < storeTypes.length) {
        setStatus(`OpenStreetMap lists no store of these kinds in this area: ${listOf(storeTypes.map(type => storeTypeNames[type].many))}. That does not mean there is none.`);
      }
      if (problems.length) setProblem(problems.map(item => `${storeTypeNames[item.type].many}: ${item.reason}`).join(' '));
    } catch (cause) {
      if (control.signal.aborted) setStatus('Stopped. Nothing was added.');
      else setProblem(`No store was added. ${message(cause)}`);
    } finally {
      running.current = null;
      setBusy(false);
    }
  };

  const clear = async () => {
    try {
      const gone = new Set(waiting.map(shop => shop.id));
      await shops.change(directory => ({ ...directory, shops: directory.shops.filter(shop => !gone.has(shop.id)) }));
      setConfirming(false);
      setStatus(`Removed ${count(gone.size, 'unverified store')}. Stores you changed or confirmed stay.`);
    } catch (cause) {
      setProblem(message(cause));
    }
  };

  const publicServer = lookup.serviceUrl === null;
  const km = (value: number) => units.distance(value);
  const tall = Math.round(HALF_BOX_DEG * 2 * 111);

  return <section aria-labelledby={`${id}-title`} className="nearby">
    <h3 id={`${id}-title`}>Find nearby stores online</h3>
    <p className="sourcing-quiet">
      {lookup.enabled ? 'On. Nothing is asked until you press the button below.' : 'Off. Nothing is sent: MechaFlow looks only at the shops you keep. Turn it on to look for hardware, electronics and electrical stores near you.'}
    </p>
    <label className="nearby-switch">
      <input type="checkbox" role="switch" name="nearby-lookup" checked={lookup.enabled} disabled={!ready} onChange={event => void choose({ enabled: event.target.checked })} />
      Allow looking up stores online
    </label>

    <div className="nearby-sends" role="group" aria-label="What is sent"><dl>
      <div><dt>Sent to</dt><dd>{host}{publicServer ? ', run by the OpenStreetMap Foundation, which keeps its own record of requests.' : ', a server you chose.'}</dd></div>
      <div><dt>What is sent</dt><dd>
        A search area about {km(tall)} across, centred on your location rounded as chosen below, and the kinds of store asked for: {listOf(storeTypes.map(type => storeTypeNames[type].many))},
        {' '}as {storeTypes.length} searches one second apart. Like any web request it also carries your IP address and the address of this page.
      </dd></div>
      <div><dt>Not sent</dt><dd>Your exact location, your designs and parts, your shops, your name or any account.</dd></div>
    </dl></div>

    <ChoiceSwitch label="Round my location to" value={lookup.area} onChange={(area: CoarseArea) => void choose({ area })}
      options={(Object.keys(coarseAreas) as CoarseArea[]).map(area => ({ value: area, label: `About ${km(area === 'about-10-km' ? 10 : 1)}` }))} />
    <p className="sourcing-quiet">
      {around ? `Your location is sent as ${pointText(around, lookup.area)}, not as ${shops.location!.latitudeDeg}, ${shops.location!.longitudeDeg}. A coarser point hides more of where you are and finds stores a little less near you.`
        : 'Set your location above to see what would be sent. It stays on this computer and is in no export.'}
    </p>
    {requests.length > 0 && <details className="nearby-requests">
      <summary>The requests, exactly</summary>
      <pre aria-label="The requests that would be made">{requests.join('\n')}</pre>
      <p className="sourcing-quiet">In the desktop app each request also names the app, MechaFlow-CAD, so the service can tell who is asking, as its policy requires. In a browser the service sees the address of this page instead.</p>
    </details>}

    <div className="nearby-actions">
      <button type="button" className="primary" disabled={!lookup.enabled || !shops.location || busy || !ready} onClick={() => void find()}>
        {busy ? 'Finding stores…' : 'Find nearby stores'}
      </button>
      {busy && <button type="button" onClick={() => running.current?.abort()}>Stop</button>}
      {waiting.length > 0 && !confirming && <button type="button" onClick={() => setConfirming(true)}>Remove {count(waiting.length, 'unverified store')}…</button>}
      {confirming && <>
        <button type="button" onClick={() => void clear()}>Remove {count(waiting.length, 'unverified store')}</button>
        <button type="button" autoFocus onClick={() => setConfirming(false)}>Keep them</button>
      </>}
    </div>
    {!lookup.enabled && <p className="sourcing-quiet">Turn the switch on to use this.</p>}
    {lookup.enabled && !shops.location && <p className="sourcing-quiet">Set your location first.</p>}
    <p className="sourcing-status" role="status">{status}</p>
    {problem && <p className="sourcing-problem" role="alert">{problem}</p>}

    <details className="nearby-advanced">
      <summary>Advanced: use a different server</summary>
      <div className="nearby-address">
        <label>Search server address
          <input name="nearby-server" value={address} placeholder="https://nominatim.openstreetmap.org" spellCheck={false} autoComplete="off" onChange={event => setAddress(event.target.value)} />
        </label>
        <button type="button" disabled={address.trim() === (lookup.serviceUrl ?? '')} onClick={() => void useAddress()}>{address.trim() ? 'Use this server' : 'Use the public server'}</button>
      </div>
      <p className="sourcing-quiet">Any server that answers like Nominatim, for example your own. The public one asks apps to be able to switch away on request, and this is how.</p>
    </details>

    <p className="sourcing-quiet nearby-licence">
      Store data {OSM_ATTRIBUTION.split(', available')[0]} (<a href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">licence<span className="sr-only">, opens in a new tab</span></a>),
      searched under the server’s <a href={OSM_POLICY_URL} target="_blank" rel="noreferrer">usage policy<span className="sr-only">, opens in a new tab</span></a>.
      It lists where stores are, not what they stock or charge, and it is often missing a phone number or hours.
    </p>
  </section>;
}
