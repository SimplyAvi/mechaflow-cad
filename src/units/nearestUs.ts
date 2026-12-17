/* The standard parts stay metric (ISO). Beside each metric thread, a US customary project is
 * shown the nearest inch-series size, as a pointer for someone who thinks in inches; it is not
 * a substitute, and an inch-series library is not part of this. See docs/units.md. */

interface UsSize { name: string; diameterIn: number }

// Unified National Coarse sizes, with their major diameter in inches.
const COARSE: readonly UsSize[] = [
  { name: '#2-56', diameterIn: 0.086 }, { name: '#3-48', diameterIn: 0.099 }, { name: '#4-40', diameterIn: 0.112 },
  { name: '#5-40', diameterIn: 0.125 }, { name: '#6-32', diameterIn: 0.138 }, { name: '#8-32', diameterIn: 0.164 },
  { name: '#10-24', diameterIn: 0.19 }, { name: '#12-24', diameterIn: 0.216 }, { name: '1/4-20', diameterIn: 0.25 },
  { name: '5/16-18', diameterIn: 0.3125 }, { name: '3/8-16', diameterIn: 0.375 }, { name: '7/16-14', diameterIn: 0.4375 },
  { name: '1/2-13', diameterIn: 0.5 },
];

/** The nearest US customary thread to an ISO metric one such as "M5", by major diameter, or null. */
export function nearestUsThread(thread: string | undefined): { name: string; diameterIn: number } | null {
  const diameterMm = /^M(\d+(?:\.\d+)?)$/.exec(thread ?? '') ? Number(thread!.slice(1)) : null;
  if (diameterMm === null) return null;
  const inches = diameterMm / 25.4;
  return COARSE.reduce((best, size) => Math.abs(size.diameterIn - inches) < Math.abs(best.diameterIn - inches) ? size : best);
}
