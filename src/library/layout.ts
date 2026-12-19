/* How a project's folder is organized: by assembly and the parts each one needs.
 *   assemblies/<assembly>/assembly.mfassembly.json
 *   assemblies/<assembly>/parts/<part>/part.mfpart.json    custom parts only this one uses
 *   shared-parts/<part>/part.mfpart.json                   custom parts several use
 *   parts/<part>/part.mfpart.json                          custom parts no assembly uses
 *   library-references.json                                library parts, by pinned version
 * Library parts have no files here: they are references to a pinned version.
 * The folder, the project browser and the export bundle all read this. */
import { withoutMeasurements } from '../measure/share';
import { keepWorn } from '../measure/worn';
import { saveDocument } from '../precision/documentFile';
import type { AssemblyDocument, DocumentFile, PartDocument } from '../precision/documents';
import { encode } from '../precision/projectDirectory';
import { slug } from '../workspace/workspace';
import { compareVersions, libraryRefs, placements, refKey, type LibraryRef } from './records';

export const LIBRARY_REFERENCES = 'library-references.json';

export interface LayoutPart {
  path: string;
  documentId: string;
  name: string;
  file: DocumentFile;
  /** The part has its own saved document, as against living only inside an assembly. */
  saved: boolean;
  /** An assembly using it pins another revision than the one in this file. */
  behind: boolean;
}
export interface LayoutAssembly { path: string; folder: string; documentId: string; name: string; file: DocumentFile; parts: LayoutPart[] }
export interface LayoutReference extends LibraryRef {
  name: string;
  /** Placements across the project's assemblies. */
  quantity: number;
  /** The assemblies that depend on this version. */
  assemblies: string[];
}
export interface ProjectLayout {
  assemblies: LayoutAssembly[];
  shared: LayoutPart[];
  loose: LayoutPart[];
  library: LayoutReference[];
}

/** Folder names that are safe, readable and, within one folder, distinct. */
function namer() {
  const used = new Set<string>();
  return (name: string) => {
    const base = slug(name);
    let folder = base;
    for (let index = 2; used.has(folder); index++) folder = `${base}-${index}`;
    used.add(folder);
    return folder;
  };
}
const byName = <T extends { name: string; id: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'en', { numeric: true }) || a.id.localeCompare(b.id);

export function projectLayout(saved: DocumentFile[]): ProjectLayout {
  const assemblies = saved.flatMap(file => file.document.kind === 'assembly' ? [{ file, document: file.document }] : [])
    .sort((a, b) => byName(a.document, b.document));
  const partFiles = new Map(saved.flatMap(file => file.document.kind === 'part' && file.document.source.kind === 'custom'
    ? [[file.document.id, file] as const] : []));

  /** Each custom part with the assemblies that place it and the versions they pin. */
  const used = new Map<string, { part: PartDocument; users: Set<string>; versions: Set<string> }>();
  for (const { document } of assemblies) {
    for (const instance of document.instances) {
      const part = document.parts.find(item => item.id === instance.reference.documentId && item.versionId === instance.reference.versionId);
      if (part?.source.kind !== 'custom') continue;
      const found = used.get(part.id) ?? { part, users: new Set(), versions: new Set() };
      if (part.revision > found.part.revision) found.part = part;
      found.users.add(document.id);
      found.versions.add(part.versionId);
      used.set(part.id, found);
    }
    // A part modeled for a node of the design belongs to it before it is placed.
    for (const node of document.nodes) {
      const stored = node.part && partFiles.get(node.part.documentId);
      if (stored?.document.kind !== 'part') continue;
      const found = used.get(stored.document.id) ?? { part: stored.document, users: new Set(), versions: new Set() };
      found.users.add(document.id);
      used.set(stored.document.id, found);
    }
  }

  const layoutPart = (id: string, part: PartDocument, folder: string, versions: Set<string>): LayoutPart => {
    const stored = partFiles.get(id);
    const file = stored ?? saveDocument(part);
    return {
      path: `${folder}/part.mfpart.json`, documentId: id, name: file.document.name, file, saved: Boolean(stored),
      behind: [...versions].some(version => version !== file.document.versionId),
    };
  };
  const ordered = [...used].sort((a, b) => byName(a[1].part, b[1].part));

  const sharedName = namer();
  const shared = ordered.filter(([, use]) => use.users.size > 1)
    .map(([id, use]) => layoutPart(id, use.part, `shared-parts/${sharedName(use.part.name)}`, use.versions));

  const assemblyName = namer();
  const laid = assemblies.map(({ file, document }): LayoutAssembly => {
    const folder = `assemblies/${assemblyName(document.name)}`;
    const partName = namer();
    return {
      folder, path: `${folder}/assembly.mfassembly.json`, documentId: document.id, name: document.name, file,
      parts: ordered.filter(([, use]) => use.users.size === 1 && use.users.has(document.id))
        .map(([id, use]) => layoutPart(id, use.part, `${folder}/parts/${partName(use.part.name)}`, use.versions)),
    };
  });

  const looseName = namer();
  const loose = [...partFiles].filter(([id]) => !used.has(id))
    .map(([id, file]) => ({ id, file, name: file.document.name })).sort(byName)
    .map(({ id, file }) => layoutPart(id, file.document as PartDocument, `parts/${looseName(file.document.name)}`, new Set()));

  return { assemblies: laid, shared, loose, library: libraryUse(assemblies.map(item => item.document), saved) };
}

function libraryUse(assemblies: AssemblyDocument[], saved: DocumentFile[]): LayoutReference[] {
  const found = new Map<string, LayoutReference>();
  const names = new Map<string, string>();
  for (const { document } of saved) {
    for (const part of document.kind === 'part' ? [document] : document.parts) {
      if (part.source.kind === 'library') names.set(refKey(part.source), part.name);
    }
    for (const ref of libraryRefs(document)) {
      if (!found.has(refKey(ref))) found.set(refKey(ref), { ...ref, name: '', quantity: 0, assemblies: [] });
    }
  }
  for (const assembly of assemblies) {
    const count = placements(assembly);
    for (const part of assembly.parts) {
      const entry = part.source.kind === 'library' ? found.get(refKey(part.source)) : undefined;
      if (entry && !entry.assemblies.includes(assembly.name)) entry.assemblies.push(assembly.name);
    }
    for (const [key, quantity] of count) {
      const entry = found.get(key);
      if (entry) entry.quantity += quantity;
    }
  }
  return [...found].map(([key, entry]) => ({ ...entry, name: names.get(key) ?? entry.itemId }))
    .sort((a, b) => a.libraryId.localeCompare(b.libraryId) || a.name.localeCompare(b.name, 'en', { numeric: true }) || compareVersions(a.version, b.version));
}

/** The files the layout puts in the project folder. Empty for a project with nothing saved. */
export function layoutFiles(layout: ProjectLayout): { path: string; bytes: Uint8Array }[] {
  const parts = [...layout.assemblies.flatMap(assembly => assembly.parts), ...layout.shared, ...layout.loose];
  // Copies for reading, so body measurements stay in the saved documents and out of these.
  const all = [...layout.assemblies, ...parts], documents = all.map(({ file }) => file.document);
  const files = all.map(({ path, file }) => {
    const copy = withoutMeasurements(file);
    return { path, bytes: encode({ ...copy, document: keepWorn(copy.document, documents) }) };
  });
  if (layout.library.length) {
    files.push({
      path: LIBRARY_REFERENCES,
      bytes: encode({
        format: 'mechaflow-cad.library-references', schema_version: '1.0',
        references: layout.library.map(({ libraryId, itemId, version, name, quantity, assemblies }) => ({ libraryId, itemId, version, name, quantity, assemblies })),
      }),
    });
  }
  return files;
}
