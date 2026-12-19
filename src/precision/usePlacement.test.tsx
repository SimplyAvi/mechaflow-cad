import { act, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import type { PlaceSource } from './placeSources';
import { useDocuments } from './useDocuments';
import { usePlacement } from './usePlacement';

const broken: PlaceSource = {
  name: 'Broken bracket', count: 1, label: 'Insert Broken bracket', message: () => 'Inserted Broken bracket.',
  build: () => { throw Error('Broken bracket has no solid to place.'); },
};

function setup() {
  const { directory } = memoryProject();
  const open = () => Promise.resolve(directory);
  return renderHook(() => {
    const documents = useDocuments(open);
    const [problem, setProblem] = useState('');
    const attempt = (step: () => void) => {
      try { step(); setProblem(''); } catch (cause) { setProblem((cause as Error).message); }
    };
    const placement = usePlacement(documents, { attempt, withFitNote: (_, said) => said, onPlaced() {}, onAbandon: (owner, back) => documents.discardStarted(owner, back), locked: false });
    return { documents, placement, problem };
  });
}

describe('taking a part in hand with no assembly open', () => {
  it('says why a part that cannot be built is not taken, and starts no assembly for it', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.documents.storage).toBe('ready'));
    act(() => result.current.documents.create('part'));
    const part = result.current.documents.active!.file.document.id;

    act(() => result.current.placement.start(broken, 'insert'));

    expect(result.current.problem).toBe('Broken bracket has no solid to place.');
    expect(result.current.placement.carried).toBeNull();
    expect(result.current.documents.tabs.map(tab => tab.file.document.id)).toEqual([part]);
    expect(result.current.documents.active!.file.document.id).toBe(part);
    expect(result.current.documents.undoLabel).toBeUndefined();
  });
});
