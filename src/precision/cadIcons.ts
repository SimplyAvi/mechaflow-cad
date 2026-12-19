import { createLucideIcon } from 'lucide-react';

/* CAD actions Lucide has no icon for. They are drawn on its terms (a 24 px grid and
 * the same round 2 px stroke), so the two read as one set. */

export const ExtrudeIcon = createLucideIcon('cad-extrude', [
  ['path', { d: 'm3 17 9-4 9 4-9 4Z', key: 'profile' }],
  ['path', { d: 'M12 17V3', key: 'shaft' }],
  ['path', { d: 'm8 7 4-4 4 4', key: 'head' }],
]);

export const CutIcon = createLucideIcon('cad-cut', [
  ['path', { d: 'M3 11h4v4h10v-4h4v10H3Z', key: 'block' }],
  ['path', { d: 'M12 2v9', key: 'shaft' }],
  ['path', { d: 'm9 8 3 3 3-3', key: 'head' }],
]);

export const ChamferIcon = createLucideIcon('cad-chamfer', [
  ['path', { d: 'M5 3h8l8 8v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z', key: 'corner' }],
]);

export const ThreadIcon = createLucideIcon('cad-thread', [
  ['path', { d: 'M8 3v18', key: 'left' }],
  ['path', { d: 'M16 3v18', key: 'right' }],
  ['path', { d: 'm8 8 8-3', key: 'first' }],
  ['path', { d: 'm8 14 8-3', key: 'second' }],
  ['path', { d: 'm8 20 8-3', key: 'third' }],
]);

/* A ring seen from above, sitting between the two walls of its groove. */
export const SealGrooveIcon = createLucideIcon('cad-seal-groove', [
  ['circle', { cx: '12', cy: '12', r: '10', key: 'outer' }],
  ['circle', { cx: '12', cy: '12', r: '7', strokeWidth: '3', key: 'ring' }],
  ['circle', { cx: '12', cy: '12', r: '3', key: 'inner' }],
]);

export const DatumPlaneIcon = createLucideIcon('cad-datum-plane', [
  ['path', { d: 'M8 5h13l-5 14H3Z', key: 'plane' }],
]);

/* One solid original and the copies made of it. */
export const LinearPatternIcon = createLucideIcon('cad-linear-pattern', [
  ['rect', { x: '2', y: '9', width: '5', height: '6', rx: '1', fill: 'currentColor', key: 'original' }],
  ['rect', { x: '10', y: '9', width: '4', height: '6', rx: '1', key: 'first' }],
  ['rect', { x: '18', y: '9', width: '4', height: '6', rx: '1', key: 'second' }],
]);

export const CircularPatternIcon = createLucideIcon('cad-circular-pattern', [
  ['circle', { cx: '12', cy: '5', r: '3', fill: 'currentColor', key: 'original' }],
  ['circle', { cx: '19', cy: '12', r: '2.5', key: 'right' }],
  ['circle', { cx: '12', cy: '19', r: '2.5', key: 'bottom' }],
  ['circle', { cx: '5', cy: '12', r: '2.5', key: 'left' }],
]);

export const ArcIcon = createLucideIcon('cad-arc', [
  ['path', { d: 'M4 17a8 8 0 0 1 16 0', key: 'arc' }],
  ['circle', { cx: '4', cy: '18', r: '2', key: 'start' }],
  ['circle', { cx: '12', cy: '9', r: '2', key: 'through' }],
  ['circle', { cx: '20', cy: '18', r: '2', key: 'end' }],
]);

export const CloseProfileIcon = createLucideIcon('cad-close-profile', [
  ['path', { d: 'M5 17V4h14v13', key: 'run' }],
  ['path', { d: 'M10 19h.01M14 19h.01', key: 'closing' }],
  ['circle', { cx: '5', cy: '19', r: '2', key: 'start' }],
  ['circle', { cx: '19', cy: '19', r: '2', key: 'end' }],
]);

export const CoincidentIcon = createLucideIcon('cad-coincident', [
  ['path', { d: 'm3 21 6-6', key: 'left' }],
  ['path', { d: 'm21 21-6-6', key: 'right' }],
  ['path', { d: 'M12 3v6', key: 'top' }],
  ['circle', { cx: '12', cy: '12', r: '3', key: 'point' }],
]);

export const HorizontalIcon = createLucideIcon('cad-horizontal', [
  ['path', { d: 'M7 12h10', key: 'bar' }],
  ['circle', { cx: '5', cy: '12', r: '2', key: 'start' }],
  ['circle', { cx: '19', cy: '12', r: '2', key: 'end' }],
]);

export const VerticalIcon = createLucideIcon('cad-vertical', [
  ['path', { d: 'M12 7v10', key: 'bar' }],
  ['circle', { cx: '12', cy: '5', r: '2', key: 'start' }],
  ['circle', { cx: '12', cy: '19', r: '2', key: 'end' }],
]);

export const ParallelIcon = createLucideIcon('cad-parallel', [
  ['path', { d: 'm5 20 7-16', key: 'first' }],
  ['path', { d: 'm12 20 7-16', key: 'second' }],
]);

export const PerpendicularIcon = createLucideIcon('cad-perpendicular', [
  ['path', { d: 'M9 4v16', key: 'upright' }],
  ['path', { d: 'M3 20h18', key: 'base' }],
  ['path', { d: 'M9 14h6v6', key: 'mark' }],
]);

export const TangentIcon = createLucideIcon('cad-tangent', [
  ['path', { d: 'M3 6h18', key: 'line' }],
  ['circle', { cx: '12', cy: '14', r: '8', key: 'circle' }],
]);

/* A clevis pin, side on. */
export const PinIcon = createLucideIcon('cad-pin', [
  ['path', { d: 'M7 3h10v4H7Z', key: 'head' }],
  ['path', { d: 'M9 7v13l1 1h4l1-1V7', key: 'shank' }],
  ['path', { d: 'M9 17h6', key: 'split' }],
]);

/* A shaft end on, with its keyseat. */
export const KeywayIcon = createLucideIcon('cad-keyway', [
  ['path', { d: 'M9 4.5a8 8 0 1 0 6 0V9H9Z', key: 'shaft' }],
]);

/* A shaft side on, with the groove a ring sits in. */
export const RingGrooveIcon = createLucideIcon('cad-ring-groove', [
  ['path', { d: 'M3 8h10v3h3V8h5v8h-5v-3h-3v3H3Z', key: 'shaft' }],
]);

/* A ball bearing face on: its two rings and the balls between them. */
export const BearingSeatIcon = createLucideIcon('cad-bearing-seat', [
  ['circle', { cx: '12', cy: '12', r: '10', key: 'outer' }],
  ['circle', { cx: '12', cy: '12', r: '4', key: 'inner' }],
  ['circle', { cx: '12', cy: '5', r: '1', key: 'top' }],
  ['circle', { cx: '12', cy: '19', r: '1', key: 'bottom' }],
  ['circle', { cx: '5', cy: '12', r: '1', key: 'left' }],
  ['circle', { cx: '19', cy: '12', r: '1', key: 'right' }],
]);

/* A heat-set insert side on: a knurled sleeve. */
export const FittingIcon = createLucideIcon('cad-fitting', [
  ['path', { d: 'M6 4h12v16H6Z', key: 'sleeve' }],
  ['path', { d: 'M6 9l4-5M6 15l8-11M10 20l8-11M16 20l2-3', key: 'knurl' }],
]);

/* A shaft end turned down to go into a coupling. */
export const CouplingEndIcon = createLucideIcon('cad-coupling-end', [
  ['path', { d: 'M3 6h9v3h9v6h-9v3H3Z', key: 'shaft' }],
  ['path', { d: 'M16 5v2M19 5v2M16 17v2M19 17v2', key: 'hub' }],
]);

/* A shaft with its axis. */
export const ShaftIcon = createLucideIcon('cad-shaft', [
  ['path', { d: 'M5 8h14v8H5Z', key: 'shaft' }],
  ['path', { d: 'M2 12h4M10 12h4M18 12h4', key: 'axis' }],
]);

/* A socket head screw, side on. */
export const ScrewIcon = createLucideIcon('cad-screw', [
  ['path', { d: 'M6 3h12v6H6Z', key: 'head' }],
  ['path', { d: 'M9 9v11l3 1 3-1V9', key: 'shank' }],
  ['path', { d: 'm9 14 6-2', key: 'first' }],
  ['path', { d: 'm9 18 6-2', key: 'second' }],
]);

export const RevolveIcon = createLucideIcon('cad-revolve', [
  ['path', { d: 'M12 3v18', key: 'axis' }],
  ['path', { d: 'M12 5h5v6h-5', key: 'profile' }],
  ['path', { d: 'M4 15a8 3 0 0 0 16 0', key: 'sweep' }],
  ['path', { d: 'm17 13 3 2 1-3', key: 'head' }],
]);

/* Two profiles on spaced planes, and the blend between them. */
export const LoftIcon = createLucideIcon('cad-loft', [
  ['ellipse', { cx: '12', cy: '5', rx: '4', ry: '2', key: 'top' }],
  ['ellipse', { cx: '12', cy: '18', rx: '9', ry: '3', key: 'bottom' }],
  ['path', { d: 'M8 5c0 6-5 8-5 13', key: 'left' }],
  ['path', { d: 'M16 5c0 6 5 8 5 13', key: 'right' }],
]);

export const CenterlineIcon = createLucideIcon('cad-centerline', [
  ['path', { d: 'M3 21 9 15', key: 'long-start' }],
  ['path', { d: 'm11 13 2-2', key: 'short' }],
  ['path', { d: 'm15 9 6-6', key: 'long-end' }],
]);

/* A link of a layout: two joints and the bar between them. */
export const LayoutLinkIcon = createLucideIcon('cad-layout-link', [
  ['circle', { cx: '5', cy: '19', r: '3', key: 'from' }],
  ['circle', { cx: '19', cy: '5', r: '3', key: 'to' }],
  ['path', { d: 'm7.1 16.9 9.8-9.8', key: 'bar' }],
]);

/* A cable pulled over a pulley. */
export const TensionCableIcon = createLucideIcon('cad-tension-cable', [
  ['circle', { cx: '12', cy: '9', r: '5', key: 'pulley' }],
  ['path', { d: 'M7 9v12', key: 'left' }],
  ['path', { d: 'M17 9v12', key: 'right' }],
  ['path', { d: 'M12 9h.01', key: 'axle' }],
]);
