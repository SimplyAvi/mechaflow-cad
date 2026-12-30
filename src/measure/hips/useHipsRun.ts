/* What the overseer's tablet is playing on the simulated wearer: a scenario, what has been pressed in it, and the moment
 * shown. A press is laid onto the scenario at the moment it was made and the scenario is worked again from the start with
 * it (scenarios.ts), so what is shown after it is what the cords and the monitor do. Nothing is saved. */
import { useEffect, useMemo, useState } from 'react';
import { attempt } from '../StandardShell';
import type { HipsDesign, SuitLegs, WearerId } from './design';
import { isWorked, standardFor } from './progress';
import { play, shownAt, type Played, type Press, type ScenarioId, type Shown } from './scenarios';
import type { Alert } from './suit';

export interface HipsRun { scenario: ScenarioId; presses: readonly Press[]; seconds: number; playing: boolean }
const NOTHING_PRESSED: readonly Press[] = [];
const atStart = (scenario: ScenarioId): HipsRun => ({ scenario, presses: NOTHING_PRESSED, seconds: 0, playing: false });

export const openAlerts = (shown: Shown): Alert[] => shown.alerts.filter(alert => alert.closed === null);

/** The standard's design for a wearer, worked out after the view has drawn, so that choosing a wearer says it is working
 * first: it takes about a second. */
export function useHipsStandard(wearer: WearerId | null, legs: SuitLegs = 'both') {
  const [failed, setFailed] = useState<{ wearer: WearerId; problem: string } | null>(null);
  const [, setWorked] = useState(0);
  const ready = wearer !== null && isWorked(wearer, legs);
  useEffect(() => {
    if (!wearer || ready) return;
    // Long enough for the panel to say it is working before the work holds up the page.
    const timer = setTimeout(() => {
      const result = attempt(() => standardFor(wearer, legs));
      if (result.problem) setFailed({ wearer, problem: result.problem });
      setWorked(count => count + 1);
    }, 30);
    return () => clearTimeout(timer);
  }, [wearer, legs, ready]);
  const problem = failed && failed.wearer === wearer ? failed.problem : '';
  return { standard: wearer && ready ? standardFor(wearer, legs) : null, problem, working: Boolean(wearer && !ready && !problem) };
}

export function useHipsRun(design: HipsDesign | null) {
  const key = design ? `${design.wearer.heightMm} ${design.wearer.massKg} ${design.wearer.strength} ${design.wearer.legs ?? 'both'}` : null;
  const [state, setState] = useState<{ key: string; run: HipsRun } | null>(null);
  const run = key ? state?.key === key ? state.run : atStart('stand-up') : null;
  const scenario = run?.scenario, presses = run?.presses;
  const played: Played | null = useMemo(() => design && scenario && presses ? play(design, scenario, presses) : null, [design, scenario, presses]);
  const shown = played && run ? shownAt(played, run.seconds) : null;
  const update = (change: (run: HipsRun) => HipsRun) => { if (key && run) setState({ key, run: change(run) }); };

  const playing = run?.playing ?? false, duration = played?.duration ?? 0;
  useEffect(() => {
    if (!playing || !key) return;
    let last = performance.now(), frame = requestAnimationFrame(function tick(now) {
      const passed = Math.max(0, now - last) / 1000;
      last = now;
      // It stops at the end, where it can be played again from the start.
      setState(current => current && current.key === key ? { key, run: current.run.seconds + passed >= duration
        ? { ...current.run, seconds: duration, playing: false } : { ...current.run, seconds: current.run.seconds + passed } } : current);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, key, duration]);

  return {
    run, played, shown,
    open: shown ? openAlerts(shown) : [],
    choose: (id: ScenarioId, playing = false) => update(() => ({ ...atStart(id), playing })),
    seek: (seconds: number) => update(current => ({ ...current, seconds: Math.max(0, Math.min(duration, seconds)), playing: false })),
    setPlaying: (on: boolean) => update(current => ({ ...current, playing: on, seconds: on && current.seconds >= duration ? 0 : current.seconds })),
    press: (kind: Press['kind']) => update(current => ({ ...current, presses: [...current.presses, { at: Math.round(current.seconds * 100) / 100, kind }] })),
  };
}
export type HipsRunControls = ReturnType<typeof useHipsRun>;
