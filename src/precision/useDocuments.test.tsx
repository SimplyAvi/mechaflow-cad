import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { newReference, withReference } from '../measure/reference';
import { withoutMeasurements } from '../measure/share';
import { ringPart } from '../measure/testRings';
import { keepWorn, wornIn } from '../measure/worn';
import { memoryProject } from '../test/memoryDirectory';
import { saveDocument } from './documentFile';
import { insertPart, newAssembly, type PartDocument } from './documents';
import { setProcess } from './printing';
import { SavedDocuments } from './savedDocuments';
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

describe('opening a download that was marked as worn', () => {
  afterEach(() => { delete window.mechaflowProject; });
  const reading = { id: 'r', distanceMm: 15, circumferenceMm: 165, widthMm: 58 };
  const cuff: PartDocument = { ...ringPart('m', reading, 'Cuff'), metadata: {} };
  const arm = insertPart(withReference(newAssembly('Arm'), { ...newReference('2026-12-19'), notes: 'Swollen' }), cuff);
  const copy = { ...withoutMeasurements(saveDocument(cuff)), document: keepWorn(cuff, [arm, cuff]) };
  const text = (file: unknown) => JSON.stringify(file);

  async function project() {
    const { directory } = memoryProject();
    await new SavedDocuments(directory).save(saveDocument(cuff), null);
    const open = () => Promise.resolve(directory);
    const { result } = renderHook(() => useDocuments(open));
    await waitFor(() => expect(result.current.storage).toBe('ready'));
    await waitFor(() => expect(result.current.active?.file.document.id).toBe(cuff.id));
    return result;
  }
  const openFile = (value: string) => new File([value], 'Cuff.mfpart.json');

  it.each(['open', 'closed'])('shows the saved part when it is %s, which takes the mark and can be saved', async state => {
    const result = await project();
    if (state === 'closed') act(() => result.current.close(cuff.id));
    await act(() => result.current.openFile(openFile(text(copy))));
    expect(result.current.error).toBe('');
    expect(result.current.tabs).toHaveLength(1);
    expect(wornIn([])(result.current.active!.file.document)).toBe(true);
    await act(() => result.current.save());
    expect(result.current.error).toBe('');
    expect(result.current.active!.file.document.revision).toBe(cuff.revision + 1);
    // An unmarked copy of the same version is this part too, and does not take the mark off.
    const { worn: _mark, ...metadata } = result.current.active!.file.document.metadata;
    const { file } = result.current.active!;
    await act(() => result.current.openFile(openFile(text({ ...file, document: { ...file.document, metadata } }))));
    expect(result.current.error).toBe('');
    expect(wornIn([])(result.current.active!.file.document)).toBe(true);
  });

  it('does the same for a file chosen through the desktop app', async () => {
    const result = await project();
    act(() => result.current.close(cuff.id));
    window.mechaflowProject = {
      currentProject: async () => ({ available: true, context: 'c' }),
      importFromDevice: async () => ({ filename: 'Cuff.mfpart.json', bytes: new TextEncoder().encode(text(copy)) }),
    } as unknown as typeof window.mechaflowProject;
    await act(() => result.current.openDevice());
    await act(() => result.current.save());
    expect(result.current.error).toBe('');
    expect(result.current.notice).toContain('Saved Cuff');
    expect(wornIn([])(result.current.active!.file.document)).toBe(true);
  });

  it('keeps the mark through Undo, and still refuses a copy that differs', async () => {
    const result = await project();
    act(() => result.current.rename('Wrist cuff'));
    const { file } = result.current.active!;
    await act(() => result.current.openFile(openFile(text({ ...file, document: { ...file.document, metadata: { worn: true } } }))));
    act(() => { result.current.undo(); });
    expect(result.current.active!.file.document.name).toBe('Cuff');
    expect(wornIn([])(result.current.active!.file.document)).toBe(true);
    await act(() => result.current.openFile(openFile(text({ ...copy, document: { ...copy.document, name: 'Another' } }))));
    expect(result.current.error).toContain('A different copy of Cuff is already open');
  });
});
