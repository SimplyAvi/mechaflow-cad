import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { DocumentFile } from './documents';
import type { Draft, RecoveryDrafts } from './recoveryDrafts';
import { worthCopying, type DocumentTab } from './documentTab';

const PREFERENCE = 'mechaflow.autosave';
/** A change is copied this long after it is made, so a burst of edits is one write. */
export const AUTOSAVE_DELAY_MS = 1500;
/** After a failed copy, the next try. A further change tries sooner. */
export const AUTOSAVE_RETRY_MS = 10_000;

const storedOn = () => {
  try { return window.localStorage.getItem(PREFERENCE) !== 'off'; } catch { return true; }
};
/** The time of day as the status bar shows it, such as 14:32. */
export const clockTime = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

const idOf = (tab: DocumentTab) => tab.file.document.id;
const draftOf = (tab: DocumentTab, savedAt: number): Draft => ({
  documentId: idOf(tab), savedAt, base: tab.token?.sha256 ?? null, baseline: tab.token ? null : tab.saved, file: tab.file,
});

interface Made { file: DocumentFile | null; at: number }
export type AutosaveState = 'off' | 'idle' | 'pending' | 'saved' | 'failed';
export interface Autosave {
  on: boolean;
  setOn(on: boolean): void;
  /** Copies found waiting that are now the page's own, to be kept up to date or removed. */
  adopt(ids: string[]): void;
  state: AutosaveState;
  /** When the last copy was made. */
  at: number | null;
  /** Why the last copy failed. */
  problem: string;
  /** Every change at risk is covered by a copy, or one is about to be made. */
  covered: boolean;
}

/** A recovery copy of every document with unsaved changes, kept a moment behind the work.
 * It is a separate file, so a revision is made only when the user saves. */
export function useAutosave(
  drafts: RefObject<RecoveryDrafts | null>, ready: boolean, tabs: DocumentTab[],
  /** Told after each attempt, also once the project has left the screen. */
  settled: (covered: boolean) => void,
): Autosave {
  const [on, setOnState] = useState(storedOn);
  const [result, setResult] = useState<{ state: 'idle' | 'saved' | 'failed'; at: number | null; problem: string }>({ state: 'idle', at: null, problem: '' });
  /** What each copy was made from, and when that change was made; no file for a copy found waiting, which is ours to take away once the work is saved. */
  const written = useRef(new Map<string, Made>());
  // What the screen shows of `written`, which changes only when a copy is made.
  const [made, setMade] = useState<ReadonlyMap<string, Made>>(new Map());
  const latest = useRef({ tabs, on, ready });
  useLayoutEffect(() => { latest.current = { tabs, on, ready }; });
  const report = useRef(settled);
  useLayoutEffect(() => { report.current = settled; });

  /** Whether the copies on disk differ from what is on screen. */
  const differs = (current: DocumentTab[], enabled: boolean, made: ReadonlyMap<string, Made>) => {
    const wanted = enabled ? current.filter(worthCopying) : [];
    return wanted.some(tab => made.get(idOf(tab))?.file !== tab.file) || [...made.keys()].some(id => !wanted.some(tab => idOf(tab) === id));
  };

  const copy = useCallback(() => {
    const store = drafts.current;
    if (!store || !latest.current.ready) return;
    // What is on screen when the write begins, not when it was asked for.
    const { tabs: current, on: enabled } = latest.current;
    const wanted = enabled ? current.filter(worthCopying) : [];
    const mine = new Set([...written.current.keys(), ...wanted.map(idOf)]);
    const now = Date.now();
    // A copy keeps the time of the change it holds, so the newest work can be told apart.
    const next = new Map<string, Made>(wanted.map(tab => [idOf(tab), { file: tab.file, at: written.current.get(idOf(tab))?.file === tab.file ? written.current.get(idOf(tab))!.at : now }]));
    if (!differs(current, enabled, written.current)) return;
    store.update(all => [...all.filter(draft => !mine.has(draft.documentId)), ...wanted.map(tab => draftOf(tab, next.get(idOf(tab))!.at))])
      .then(() => {
        written.current = next;
        setMade(next);
        setResult({ state: 'saved', at: now, problem: '' });
        report.current(true);
      }, (cause: unknown) => {
        setResult(previous => ({ state: 'failed', at: previous.at, problem: cause instanceof Error ? cause.message : String(cause) }));
        report.current(false);
      });
  }, [drafts]);

  // A change is copied a moment after it, and removals at once: a document just saved needs no copy.
  useEffect(() => {
    if (!ready || !differs(tabs, on, written.current)) return;
    const removing = !on || tabs.filter(worthCopying).every(tab => written.current.get(idOf(tab))?.file === tab.file);
    const timer = setTimeout(copy, removing ? 0 : AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [tabs, on, ready, copy]);
  useEffect(() => {
    if (result.state !== 'failed' || !on) return;
    const timer = setTimeout(copy, AUTOSAVE_RETRY_MS);
    return () => clearTimeout(timer);
  }, [result, on, copy]);

  // Work left behind when the page is hidden or the project is put away is copied now.
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') copy(); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [copy]);
  useEffect(() => () => copy(), [copy]);

  const adopt = (ids: string[]) => { for (const id of ids) if (!written.current.has(id)) written.current.set(id, { file: null, at: Date.now() }); };
  const setOn = (value: boolean) => {
    try { window.localStorage.setItem(PREFERENCE, value ? 'on' : 'off'); } catch { /* kept for this visit */ }
    setOnState(value);
  };

  const dirty = ready && tabs.some(worthCopying);
  const failed = result.state === 'failed';
  const waiting = on && ready && !failed && differs(tabs, on, made);
  const state: AutosaveState = !on ? 'off' : failed ? 'failed' : waiting ? 'pending' : result.state === 'saved' && dirty ? 'saved' : 'idle';
  return { on, setOn, adopt, state, at: result.at, problem: result.problem, covered: on && !failed };
}
