import type { CommandStack } from './commandStack';
import type { CadDocument, DocumentFile } from './documents';
import type { DocumentSaveToken } from './savedDocuments';

export interface DocumentTab {
  file: DocumentFile;
  /** The bytes this tab came from or last saved (project storage or an opened file). */
  saved: DocumentFile | null;
  /** Present once the document has a head in project storage. */
  token: DocumentSaveToken | null;
  /** Edits made in this session. Saving keeps it; closing the document drops it. */
  history: CommandStack<CadDocument>;
  /** Started blank or as the sample, not from anything the user said. While nothing is edited
   * there is nothing in it to lose, so no recovery copy is made of it. */
  scratch?: true;
}
/** Work that exists only in this page and would be lost by closing it. */
export const atRisk = (tab: DocumentTab): boolean => tab.file !== tab.saved;
export const saveState = (tab: DocumentTab): 'Saved' | 'Unsaved changes' | 'Not saved yet' =>
  !tab.token ? 'Not saved yet' : atRisk(tab) ? 'Unsaved changes' : 'Saved';
/** Unsaved work a recovery copy is worth making of. */
export const worthCopying = (tab: DocumentTab): boolean => atRisk(tab) && !(tab.scratch && tab.history.past.length === 0);
