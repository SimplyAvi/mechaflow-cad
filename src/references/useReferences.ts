import { useEffect, useRef, useState } from 'react';
import type { ProjectDirectory } from '../precision/projectDirectory';
import { seedEntries, type AttachedFile, type ReferenceEntry } from './entry';
import { MAX_IMPORT_BYTES, parseImport } from './importer';
import { ReferenceLibrary } from './library';

const reason = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

/** The index as the panel sees it: built-in rules plus the user's stored entries. */
export function useReferences(openProject: () => Promise<ProjectDirectory>) {
  const library = useRef<ReferenceLibrary | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [own, setOwn] = useState<ReferenceEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const opened = new ReferenceLibrary(await openProject());
        const entries = await opened.list();
        if (!live) return;
        library.current = opened;
        setOwn(entries);
        setStatus('ready');
      } catch (cause) {
        if (!live) return;
        setStatus('unavailable');
        setError(`Your references could not be read and were left untouched. Built-in rules are still listed. ${reason(cause)}`);
      }
    })();
    return () => { live = false; };
  }, [openProject]);

  /** One change at a time, with its outcome or failure said in the panel. */
  const run = async (action: (store: ReferenceLibrary) => Promise<string>) => {
    const store = library.current;
    if (!store || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try { setNotice(await action(store)); }
    catch (cause) { setError(reason(cause)); }
    finally { setBusy(false); }
  };

  return {
    status, busy, notice, error,
    entries: [...seedEntries, ...own],
    isOwn: (id: string) => own.some(entry => entry.id === id),
    importFile: (file: File) => run(async store => {
      if (file.size > MAX_IMPORT_BYTES) throw Error('Import files are limited to 2 MB.');
      const result = await store.import(parseImport(file.name, await file.text()));
      setOwn(result.entries);
      return `Imported ${file.name}: ${result.added} added, ${result.updated} updated.`;
    }),
    attach: (id: string, file: File) => run(async store => {
      setOwn(await store.attach(id, file.name, new Uint8Array(await file.arrayBuffer())));
      return `Attached ${file.name}. It stays in this computer's storage.`;
    }),
    download: (file: AttachedFile) => run(async store => {
      const bytes = await store.readFile(file);
      const link = document.createElement('a');
      // Downloaded, never shown in the page: an attached file must not run in the app's origin.
      link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }));
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 0);
      return `Downloaded ${file.name}.`;
    }),
    remove: (entry: ReferenceEntry) => run(async store => {
      setOwn(await store.remove(entry.id));
      return `Removed ${entry.identifier} from your index. Designs that cite it keep their record.`;
    }),
  };
}
export type References = ReturnType<typeof useReferences>;
