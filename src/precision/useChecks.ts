import { useEffect, useState } from 'react';
import { onPrinter, partSize, type PartSize } from '../print/printerFit';
import type { MachineProfile, PartDocument } from './documents';
import { findingsFor, solidToCheck, type CheckedSolid, type Finding } from './findings';
import type { Rebuilt } from './partSolid';

export type PartCheck =
  | { state: 'building' }
  | { state: 'problem'; problem: string }
  | {
    state: 'checked'; solid: CheckedSolid; findings: Finding[];
    /** The part as checked: a print with no printer chosen carries the one picked from the user's own. */
    part: PartDocument;
    /** For a print: the printer it is checked against and how it sits on each of the user's. */
    size: PartSize | null;
  };

const NONE: readonly MachineProfile[] = [];

// The mesh checks cast thousands of rays, so a part is checked again only when what they read changes.
const results = new Map<string, PartCheck>();
const KEPT = 100;

const keyOf = (part: PartDocument, rebuilt: Rebuilt, printers: string): string =>
  JSON.stringify([part.id, part.features, part.manufacturing, part.material?.materialId, rebuilt(part)?.revision ?? null, printers]);

function check(part: PartDocument, rebuilt: Rebuilt, printers: readonly MachineProfile[]): PartCheck {
  try {
    const solid = solidToCheck(part, rebuilt);
    if ('building' in solid) return { state: 'building' };
    if ('problem' in solid) return { state: 'problem', problem: solid.problem };
    const size = partSize(part, solid.mesh, printers), checked = onPrinter(part, size);
    return { state: 'checked', solid, findings: findingsFor(checked, solid), part: checked, size };
  } catch (cause) {
    return { state: 'problem', problem: cause instanceof Error ? cause.message : String(cause) };
  }
}

/** The process rules of each part, worked out one part at a time after the screen has
 * been drawn. Keyed by part version. */
export function useChecks(parts: PartDocument[], rebuilt: Rebuilt, printers: readonly MachineProfile[] = NONE): Map<string, PartCheck> {
  const owned = JSON.stringify(printers);
  const keys = parts.map(part => keyOf(part, rebuilt, owned));
  const [, setDone] = useState(0);
  useEffect(() => {
    const next = keys.findIndex(key => !results.has(key));
    if (next < 0) return;
    const timer = setTimeout(() => {
      results.set(keys[next], check(parts[next], rebuilt, printers));
      // Forget the oldest result that nothing on screen is showing.
      const stale = results.size > KEPT && [...results.keys()].find(key => !keys.includes(key));
      if (stale) results.delete(stale);
      setDone(count => count + 1);
    }, 0);
    return () => clearTimeout(timer);
  });
  return new Map(parts.map((part, index) => {
    const result = results.get(keys[index]) ?? { state: 'building' as const };
    // A kept result may be from an earlier version that differs only in what no check reads.
    return [part.versionId, result.state === 'checked' ? { ...result, part: onPrinter(part, result.size) } : result];
  }));
}

export const warningCount = (checks: Map<string, PartCheck>): number =>
  [...checks.values()].reduce((count, item) => count + (item.state === 'checked' ? item.findings.filter(finding => finding.state === 'warning').length : 0), 0);
