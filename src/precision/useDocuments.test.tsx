import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import type { PartDocument } from './documents';
import { setProcess } from './printing';
import { useDocuments } from './useDocuments';

describe('renaming the open document', () => {
  // The workspace puts the user's 3D printing choice on a part as soon as it is made, and a user
  // who names it at once renames it from the page drawn before that choice was put on.
  it('keeps a change made since the page was drawn, and each is its own undo step', async () => {
    const { directory } = memoryProject();
    const open = () => Promise.resolve(directory);
    const { result } = renderHook(() => useDocuments(open));
    await waitFor(() => expect(result.current.storage).toBe('ready'));
    act(() => result.current.create('part'));

    act(() => {
      const drawn = result.current;
      drawn.apply(setProcess(drawn.active!.file.document as PartDocument, 'fdm'), 'Use your 3D printing choice');
      drawn.rename('Desk bracket');
    });

    const part = () => result.current.active!.file.document as PartDocument;
    expect(part().name).toBe('Desk bracket');
    expect(part().manufacturing?.process).toBe('fdm');
    act(() => { result.current.undo(); });
    expect(part().name).not.toBe('Desk bracket');
    expect(part().manufacturing?.process).toBe('fdm');
  });
});
