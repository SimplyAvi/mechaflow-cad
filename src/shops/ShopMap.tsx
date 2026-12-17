/* The shops around the user, drawn from the coordinates in the directory: distance from the
 * centre, direction as on a compass with north up. It is a diagram, not a street map. No map
 * data, tile or script is loaded, so it works with no network and sends nothing anywhere. */

import { useId } from 'react';
import { useUnits } from '../units/UnitsContext';
import { compassPoint, layoutMap, placePins, ringsFor } from './mapLayout';
import { sellsOverCounter, shopKindNames, type Coordinates, type Shop } from './schema';
import './shopParts.css';

const SIZE = 400, CENTRE = SIZE / 2, RADIUS = 168;

export function ShopMap({ origin, shops, selectedId, onSelect }: {
  /** Where the user is. Null shows nothing but how to set it. */
  origin: Coordinates | null;
  shops: readonly Shop[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const units = useUnits();
  const id = useId();
  const { pins, noPlace } = layoutMap(origin, shops);
  const farthest = pins.reduce((most, pin) => Math.max(most, pin.km), 0);
  const rings = origin && pins.length ? ringsFor(farthest, units.system) : [];
  const outer = rings.at(-1)?.km ?? 1;
  const badges = placePins(pins, RADIUS / outer);
  const summary = `Map of ${pins.length} ${pins.length === 1 ? 'shop' : 'shops'} by distance and direction from you, north up. The list beside it gives each one.`;

  return <figure className="shop-map" aria-labelledby={`${id}-title`}>
    <figcaption id={`${id}-title`}>
      <strong>Shops by distance and direction</strong>
      <span>The triangle is you, north is up, and rings are straight-line distance. Drawn from the places in your shop directory: no map data is loaded and nothing is sent.</span>
    </figcaption>
    <div className="shop-map-body">
      {origin && pins.length > 0 ? <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={summary}>
        <rect className="shop-map-sheet" width={SIZE} height={SIZE} rx="8" />
        {rings.map(ring => {
          const radius = ring.km / outer * RADIUS;
          return <g key={ring.km}>
            <circle className="shop-map-ring" cx={CENTRE} cy={CENTRE} r={radius} />
            <text className="shop-map-scale" x={CENTRE + radius * Math.SQRT1_2 + 3} y={CENTRE + radius * Math.SQRT1_2 + 11}>{ring.label}</text>
          </g>;
        })}
        <line className="shop-map-axis" x1={CENTRE} y1={CENTRE - RADIUS - 8} x2={CENTRE} y2={CENTRE + RADIUS + 8} />
        <line className="shop-map-axis" x1={CENTRE - RADIUS - 8} y1={CENTRE} x2={CENTRE + RADIUS + 8} y2={CENTRE} />
        <text className="shop-map-north" x={CENTRE} y="14" textAnchor="middle">N</text>
        {badges.map(({ pin, x: east, y: north, atX, atY }, index) => {
          const x = CENTRE + east, y = CENTRE - north, selected = pin.shop.id === selectedId, hardware = sellsOverCounter(pin.shop.kind);
          const away = Math.hypot(east - atX, north - atY) > 3;
          return <g key={pin.shop.id} className={`shop-map-pin${selected ? ' is-selected' : ''}`} aria-hidden="true" onClick={() => onSelect(pin.shop.id)}>
            {away && <><line className="shop-map-leader" x1={CENTRE + atX} y1={CENTRE - atY} x2={x} y2={y} /><circle className="shop-map-spot" cx={CENTRE + atX} cy={CENTRE - atY} r="2.5" /></>}
            {selected && <circle className="shop-map-halo" cx={x} cy={y} r="16" />}
            {hardware ? <rect x={x - 10} y={y - 10} width="20" height="20" rx="3" /> : <circle cx={x} cy={y} r="11" />}
            <text x={x} y={y + 4} textAnchor="middle">{index + 1}</text>
          </g>;
        })}
        <g className="shop-map-you" aria-hidden="true">
          <path d={`M ${CENTRE} ${CENTRE - 9} L ${CENTRE + 8} ${CENTRE + 7} L ${CENTRE - 8} ${CENTRE + 7} Z`} />
        </g>
      </svg> : <p className="shop-map-empty">{!origin
        ? 'Set your location to see shops by distance and direction.'
        : 'No shop has a place listed yet, so there is nothing to draw.'}</p>}

      <div className="shop-map-key">
        {pins.length > 0 && <ol aria-label="Shops on the map">
          {pins.map((pin, index) => <li key={pin.shop.id}>
            <button type="button" aria-pressed={pin.shop.id === selectedId} onClick={() => onSelect(pin.shop.id)}>
              <span className={`shop-map-number${sellsOverCounter(pin.shop.kind) ? ' is-square' : ''}`} aria-hidden="true">{index + 1}</span>
              <span className="shop-map-key-name">{pin.shop.name}</span>
              <span className="shop-map-key-meta">{units.distance(pin.km)} {compassPoint(pin.bearingDeg)} · {shopKindNames[pin.shop.kind]}</span>
            </button>
          </li>)}
        </ol>}
        {noPlace.length > 0 && <div className="shop-map-apart">
          <h4>Not on the map: no place listed</h4>
          <ul>{noPlace.map(shop => <li key={shop.id}>{shop.name}</li>)}</ul>
        </div>}
      </div>
    </div>
  </figure>;
}
