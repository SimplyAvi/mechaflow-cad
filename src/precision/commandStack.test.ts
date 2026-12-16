import { describe, expect, it } from 'vitest';
import { emptyStack, record, redoStep, undoStep } from './commandStack';

const run = (...values: number[]) => values.slice(1).reduce(
  (stack, _, index) => record(stack, `step ${index + 1}`, values[index]), emptyStack<number>());

describe('command stack', () => {
  it('has nothing to undo or redo when empty', () => {
    expect(undoStep(emptyStack<number>(), 0)).toBeNull();
    expect(redoStep(emptyStack<number>(), 0)).toBeNull();
  });

  it('walks back and forth through states in order', () => {
    let stack = run(0, 1, 2), state = 2;
    const move = (step: typeof undoStep<number>) => {
      const next = step(stack, state)!;
      ({ stack, state } = next);
      return [next.label, state];
    };
    expect(move(undoStep)).toEqual(['step 2', 1]);
    expect(move(undoStep)).toEqual(['step 1', 0]);
    expect(undoStep(stack, state)).toBeNull();
    expect(move(redoStep)).toEqual(['step 1', 1]);
    expect(move(redoStep)).toEqual(['step 2', 2]);
    expect(redoStep(stack, state)).toBeNull();
  });

  it('drops the redo branch when a new command runs', () => {
    const undone = undoStep(run(0, 1, 2), 2)!;
    const stack = record(undone.stack, 'other', undone.state);
    expect(redoStep(stack, 9)).toBeNull();
    expect(undoStep(stack, 9)).toMatchObject({ state: 1, label: 'other' });
  });

  it('keeps only the newest entries', () => {
    let stack = emptyStack<number>();
    for (let value = 0; value < 5; value++) stack = record(stack, 'add', value, 3);
    expect(stack.past.map(entry => entry.state)).toEqual([2, 3, 4]);
  });

  it('leaves the stack it was given untouched', () => {
    const stack = run(0, 1);
    undoStep(stack, 1);
    record(stack, 'next', 1);
    expect(stack).toEqual({ past: [{ label: 'step 1', state: 0 }], future: [] });
  });
});
