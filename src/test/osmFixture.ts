/* A made-up store as a lookup would record it, for tests. No such business exists. */
import { readShop } from '../shops/schema';

export const OSM_PIN = readShop({
  id: 'osm-node-42', name: 'Example Hardware (made up)', kind: 'hardware', place: '12 Sample Street, Exampleton',
  location: { latitudeDeg: 40.0162, longitudeDeg: -105.2617 }, phone: '+1 555-0142', asOf: '2026-12-17', provenance: 'imported',
  source: { service: 'openstreetmap', reference: 'node/42', tag: 'shop=hardware', fetchedOn: '2026-12-17', confirmedOn: null },
  notes: 'Opening hours, as OpenStreetMap had them on 2026-12-17: Mo-Sa 08:00-19:00. They may be out of date.',
});
