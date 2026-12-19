import { useMemo, useState } from 'react';
import type { SketchFeature } from './documents';
import { ghostPlacements, suggestDefinition, type MeasureFrom } from './fullyDefine';
import type { SketchSolver } from './sketchSolver';

/* Fully define, while it is open: what it suggests for the sketch as it stands, what is
 * being left free and which suggestion is pointed at. It changes nothing by itself. */

interface Asked { open: boolean; from: MeasureFrom; skipped: string[]; active: string | null; editing: string | null; found: { key: string; times: number } | null }
const closed: Asked = { open: false, from: 'edges', skipped: [], active: null, editing: null, found: null };

export function useFullyDefine(solver: SketchSolver | null, sketch: SketchFeature | undefined) {
  const [asked, setAsked] = useState<Asked>(closed);
  const change = (next: Partial<Asked>) => setAsked(current => ({ ...current, ...next }));
  const { open, from } = asked;
  const found = useMemo(() => {
    if (!open || !solver || !sketch) return { suggestions: [], at: new Map<string, [number, number]>() };
    const analysis = solver.analyze(sketch);
    // What contradicts is settled first: nothing more is offered for it.
    const suggestions = analysis.state === 'over' ? [] : suggestDefinition(solver, analysis.sketch, from);
    return { suggestions, at: ghostPlacements(analysis.sketch, suggestions) };
  }, [open, from, solver, sketch]);
  const skipped = useMemo(() => new Set(asked.skipped), [asked.skipped]);

  return {
    ...found,
    open, from, skipped,
    active: asked.active,
    /** The suggestion whose value is being typed. */
    editing: asked.editing,
    /** The row last asked for from the drawing. */
    found: asked.found,
    show: () => change({ open: true, active: null, editing: null, found: null }),
    close: () => setAsked(current => current.open ? { ...current, open: false, active: null, editing: null, found: null } : current),
    /** For another sketch, which starts with nothing left out. */
    reset: () => setAsked(current => ({ ...closed, from: current.from })),
    measureFrom: (next: MeasureFrom) => change({ from: next }),
    skip: (key: string, on: boolean) => setAsked(current => ({ ...current, skipped: on ? [...current.skipped, key] : current.skipped.filter(item => item !== key) })),
    point: (active: string | null) => setAsked(current => current.active === active ? current : { ...current, active }),
    typing: (editing: string | null) => change({ editing }),
    find: (key: string) => setAsked(current => ({ ...current, active: key, found: { key, times: (current.found?.times ?? 0) + 1 } })),
  };
}
export type FullyDefine = ReturnType<typeof useFullyDefine>;
