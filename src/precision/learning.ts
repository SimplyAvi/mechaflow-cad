/* The Learning switch: a setting of the person using MechaFlow, kept in this browser or desktop profile
 * and not in any project, so it follows them and never travels in an export. While it is on, analysis
 * is never asked for: the prompts that nudge toward a study are gone. Nothing is claimed that was not
 * shown (a choice nobody analyzed still reads "not analyzed"), and every figure keeps its working. */
import { useSyncExternalStore } from 'react';

const KEY = 'mechaflow.learning';
const listeners = new Set<() => void>();
/** Where the choice is kept when storage is not available, for this visit. */
let session = false;

function stored(): boolean {
  try { return window.localStorage.getItem(KEY) === 'on'; } catch { return session; }
}

export function setLearning(on: boolean): void {
  session = on;
  try { window.localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* kept for this visit */ }
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === KEY || event.key === null) listener(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
}

/** Whether Learning is on, and a way to change it. Off until someone turns it on. */
export function useLearning(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, stored, () => false), setLearning];
}

/** What a choice nobody analyzed says under Learning, in place of any push toward analysis. */
export const LEARNING_NOT_ANALYZED = 'Analysis is not needed here. Your reason and the working below are what to check.';
