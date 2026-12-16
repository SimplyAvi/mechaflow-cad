/* Undo and redo as a stack of named commands over immutable states. Each entry
 * keeps the state on the far side of its command: `past` what it replaced,
 * `future` what it produced. */

export interface StackEntry<T> { label: string; state: T }
export interface CommandStack<T> { past: StackEntry<T>[]; future: StackEntry<T>[] }

export const STACK_LIMIT = 100;
export const emptyStack = <T>(): CommandStack<T> => ({ past: [], future: [] });

/** A new command replaced `before`. Anything that had been undone is gone. */
export const record = <T>(stack: CommandStack<T>, label: string, before: T, limit = STACK_LIMIT): CommandStack<T> =>
  ({ past: [...stack.past, { label, state: before }].slice(-limit), future: [] });

export interface Move<T> { stack: CommandStack<T>; state: T; label: string }

export function undoStep<T>(stack: CommandStack<T>, current: T): Move<T> | null {
  const entry = stack.past.at(-1);
  if (!entry) return null;
  return {
    stack: { past: stack.past.slice(0, -1), future: [...stack.future, { label: entry.label, state: current }] },
    state: entry.state,
    label: entry.label,
  };
}

export function redoStep<T>(stack: CommandStack<T>, current: T): Move<T> | null {
  const entry = stack.future.at(-1);
  if (!entry) return null;
  return {
    stack: { past: [...stack.past, { label: entry.label, state: current }], future: stack.future.slice(0, -1) },
    state: entry.state,
    label: entry.label,
  };
}
