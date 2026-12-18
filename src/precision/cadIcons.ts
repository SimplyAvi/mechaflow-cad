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

export const RevolveIcon = createLucideIcon('cad-revolve', [
  ['path', { d: 'M12 3v18', key: 'axis' }],
  ['path', { d: 'M12 5h5v6h-5', key: 'profile' }],
  ['path', { d: 'M4 15a8 3 0 0 0 16 0', key: 'sweep' }],
  ['path', { d: 'm17 13 3 2 1-3', key: 'head' }],
]);

export const CenterlineIcon = createLucideIcon('cad-centerline', [
  ['path', { d: 'M3 21 9 15', key: 'long-start' }],
  ['path', { d: 'm11 13 2-2', key: 'short' }],
  ['path', { d: 'm15 9 6-6', key: 'long-end' }],
]);
