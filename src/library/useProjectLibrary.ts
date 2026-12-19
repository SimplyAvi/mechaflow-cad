/* The libraries as one project sees them, and what can be done with them. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { canonicalJson, type AssemblyDocument, type PartDocument } from '../precision/documents';
import { projectDocuments } from '../precision/decisions';
import { keepWorn } from '../measure/worn';
import type { ProjectDirectory } from '../precision/projectDirectory';
import type { Documents } from '../precision/useDocuments';
import { projectLayout, type LayoutReference } from './layout';
import { pinnedPart } from './part';
import { readPins, restorePin, type Pin } from './pins';
import { syncProject } from './projectFiles';
import { compareVersions, partFromRecord, recordContent, refKey, type LibraryRecord, type LibraryRef, type UserRecord } from './records';
import { UserLibrary } from './userLibrary';
import { libraryView, updatesFor, type LibraryView } from './view';
import { upgradeAssembly, usesVersion } from './upgrade';

export type ReferenceStatus =
  /** Pinned, and the newest there is. */
  | 'current'
  | 'update'
  /** The shared library's same version holds something else; the project's copy is used. */
  | 'differs'
  /** Only the project has it, so it works here and nowhere else is needed. */
  | 'project-copy'
  | 'missing'
  | 'altered';
export interface ReferenceState extends LayoutReference {
  status: ReferenceStatus;
  latest?: LibraryRecord;
}

const reason = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export interface PendingUpdate {
  from: LibraryRef;
  to: LibraryRecord;
  name: string;
  /** What this computer holds of the version in use, to compare with. */
  current: LibraryRecord | undefined;
  assemblies: AssemblyDocument[];
}

export function useProjectLibrary({ projectId, openProject, shared, documents }: {
  projectId: string;
  openProject: () => Promise<ProjectDirectory>;
  /** The workspace folder, where the user's own library is kept; null without storage. */
  shared: (() => ProjectDirectory) | null;
  documents: Documents;
}) {
  const [user, setUser] = useState<UserRecord[]>([]);
  const [pins, setPins] = useState<Pin[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>(shared ? 'loading' : 'unavailable');
  const [error, setError] = useState('');
  const [userProblem, setUserProblem] = useState('');
  const [kept, setKept] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [shelf] = useState(() => shared ? new UserLibrary(shared()) : null);
  const { savedDocuments, tabs } = documents;

  // Reading the libraries also brings the project folder up to date, which is how a
  // project saved before library tiers gets its copies and layout.
  useEffect(() => {
    if (!shelf) return;
    let live = true;
    void (async () => {
      let records: UserRecord[] = [], problem = '';
      try {
        const listed = await shelf.list();
        records = listed.records;
        problem = listed.unreadable.join(' ');
      } catch (cause) {
        problem = `Your library could not be read and was left untouched. ${reason(cause)}`;
      }
      try {
        const directory = await openProject();
        const result = await syncProject(projectId, directory, libraryView({ user: records }));
        const found = await readPins(directory);
        if (!live) return;
        setPins(found);
        setKept(result.kept);
        setError('');
      } catch (cause) {
        if (live) setError(`The project folder could not be brought up to date. ${reason(cause)}`);
      }
      if (!live) return;
      setUser(records);
      setUserProblem(problem);
      setStatus('ready');
    })();
    return () => { live = false; };
  }, [shelf, openProject, projectId, savedDocuments, refresh]);

  const view: LibraryView = useMemo(() => libraryView({ pins: pins.flatMap(pin => pin.record ?? []), user }), [pins, user]);
  const sharedOnly = useMemo(() => libraryView({ user }), [user]);

  /** Each document as it is now: the open copy, else the saved one. */
  const current = useMemo(() => {
    const open = new Map(tabs.map(tab => [tab.file.document.id, tab.file.document]));
    for (const { file } of savedDocuments) if (!open.has(file.document.id)) open.set(file.document.id, file.document);
    return [...open.values()];
  }, [tabs, savedDocuments]);
  const assemblies = useMemo(() => current.flatMap(document => document.kind === 'assembly' ? [document] : []), [current]);

  /** The folder as saved documents lay it out. */
  const layout = useMemo(() => projectLayout(savedDocuments.map(item => item.file)), [savedDocuments]);
  const references = useMemo((): ReferenceState[] => layout.library.map(reference => {
    const key = refKey(reference);
    const pin = pins.find(item => refKey(item.asset) === key);
    const offered = sharedOnly.record(reference), latest = sharedOnly.latest(reference);
    const state: ReferenceStatus = pin?.problem === 'missing' ? 'missing' : pin?.problem === 'tampered' ? 'altered'
      : !pin && !offered ? 'missing'
        : latest && compareVersions(latest.version, reference.version) > 0 ? 'update'
          : !offered ? 'project-copy'
            : pin?.record && canonicalJson(recordContent(pin.record)) !== canonicalJson(recordContent(offered)) ? 'differs'
              : 'current';
    return { ...reference, status: state, latest };
  }), [layout, pins, sharedOnly]);

  const updates = useMemo((): PendingUpdate[] => {
    const found = new Map<string, PendingUpdate>();
    for (const assembly of assemblies) {
      for (const update of updatesFor(assembly, view)) {
        if (!usesVersion(assembly, update.from)) continue;
        const entry = found.get(refKey(update.from)) ?? { ...update, current: view.record(update.from), assemblies: [] };
        entry.assemblies.push(assembly);
        found.set(refKey(update.from), entry);
      }
    }
    return [...found.values()];
  }, [assemblies, view]);

  /** The version of an item the project already builds with, so inserting keeps to it. */
  const projectPart = useCallback((libraryId: string, itemId: string): PartDocument | undefined => {
    const held = assemblies.flatMap(assembly => pinnedPart(assembly, libraryId, itemId) ?? []);
    const version = (part: PartDocument) => part.source.kind === 'library' ? part.source.version : '';
    return held.sort((a, b) => compareVersions(version(b), version(a)))[0];
  }, [assemblies]);

  const change = async (action: (library: UserLibrary) => Promise<string>) => {
    if (!shelf) return;
    setError('');
    try {
      const message = await action(shelf);
      documents.announce(message);
      setRefresh(value => value + 1);
    } catch (cause) {
      setError(reason(cause));
    }
  };

  return {
    status, error, userProblem, kept, view, layout, references, updates, assemblies,
    /** The newest version of each of the user's own parts, by name. */
    own: useMemo(() => {
      const newest = new Map<string, UserRecord[]>();
      for (const record of user) newest.set(record.itemId, [...newest.get(record.itemId) ?? [], record]);
      return [...newest.values()].map(versions => versions.sort((a, b) => compareVersions(b.version, a.version))[0])
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    }, [user]),
    dismissError: () => setError(''),
    projectPart,
    partFor: (record: LibraryRecord): PartDocument => projectPart(record.libraryId, record.itemId) ?? partFromRecord(view.record(record) ?? record),
    publish: (part: PartDocument) => change(async library => {
      const { record, added } = await library.publish(keepWorn(part, projectDocuments(savedDocuments.map(item => item.file.document), tabs.map(tab => tab.file.document))));
      return added ? `Saved ${record.name} to your library as version ${record.version}.` : `${record.name} is already in your library as version ${record.version}.`;
    }),
    remove: (record: UserRecord) => change(async library => {
      await library.remove(record.itemId);
      return `Removed ${record.name} from your library. Designs that use it keep their copy.`;
    }),
    /** Move every assembly that uses the old version to the new one, unsaved. */
    upgrade(update: PendingUpdate) {
      const names = update.assemblies.map(assembly => assembly.name).join(', ');
      documents.revise(update.assemblies.map(assembly => upgradeAssembly(assembly, update.from, update.to)),
        `Update to version ${update.to.version}`,
        `${update.to.name} is now version ${update.to.version} in ${names}. Save to keep it.`);
    },
    /** Repair a missing or altered copy from a file that holds the exact original. */
    async relink(reference: LibraryRef, file: File) {
      setError('');
      try {
        const directory = await openProject();
        const pin = (await readPins(directory)).find(item => refKey(item.asset) === refKey(reference));
        if (!pin) throw Error('This project has no record of that copy. Open the project bundle it came from instead.');
        const { recordsIn } = await import('./bundle');
        const record = (await recordsIn(new Uint8Array(await file.arrayBuffer()))).find(item => refKey(item) === refKey(reference));
        if (!record) throw Error(`${file.name} does not hold ${pin.asset.name} version ${pin.asset.version}.`);
        await restorePin(directory, pin.asset, record);
        documents.announce(`Restored ${pin.asset.name} version ${pin.asset.version}.`);
        setRefresh(value => value + 1);
      } catch (cause) {
        setError(reason(cause));
      }
    },
  };
}
export type ProjectLibrary = ReturnType<typeof useProjectLibrary>;
