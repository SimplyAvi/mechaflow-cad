// Names MechaFlow CAD to the one service the optional store lookup asks, as that service's
// usage policy requires. A page cannot set its own User-Agent (the browser drops it), so the
// desktop shell sets it on that request alone. Nothing else the window requests is touched,
// and nothing is added to the request: no cookie, no account, no location beyond what the
// page put in the search itself.
const USER_AGENT = 'MechaFlow-CAD (+https://github.com/SimplyAvi/mechaflow-cad)';

/** True for the store lookup's search: an https `…/search` whose query is one shop tag in brackets, as `src/sourcing/osmStores.ts` makes it. */
const isStoreSearch = (url) => {
  try {
    const address = new URL(url);
    return address.protocol === 'https:' && address.pathname.endsWith('/search') && /^\[shop=[a-z_]+\]$/.test(address.searchParams.get('q') ?? '');
  } catch {
    return false;
  }
};

/** Put the app's name on those requests, for a session. `matches` is only for tests. */
const identifyStoreSearches = (session, matches = isStoreSearch) => {
  session.webRequest.onBeforeSendHeaders({ urls: ['https://*/*search*'] }, (details, callback) => {
    callback({ requestHeaders: matches(details.url) ? { ...details.requestHeaders, 'User-Agent': USER_AGENT } : details.requestHeaders });
  });
};

module.exports = { USER_AGENT, isStoreSearch, identifyStoreSearches };
