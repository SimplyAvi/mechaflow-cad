import { useRef, useState } from 'react';
import type { CadDocument, MeasuredReference } from '../precision/documents';
import type { Documents } from '../precision/useDocuments';
import { withReference } from './reference';

/** Changing the measured reference of the open document. Typing in one field is one Undo step:
 * each keystroke is in the document at once, so the view, Save and autosave all see it. */
export function useMeasure(documents: Documents) {
  const document = documents.active?.file.document;
  /** The field last typed in, and the document that made. */
  const typing = useRef<{ field: string; made: CadDocument } | null>(null);
  /** The reading whose row has the focus, marked in the view. */
  const [focused, setFocused] = useState<string | null>(null);
  /** The documents whose arm is not shown in the view. */
  const [hiddenIn, setHiddenIn] = useState<ReadonlySet<string>>(() => new Set());

  /** `field` names what is being typed in; without it every call is a step of its own. */
  const change = (update: (draft: MeasuredReference) => void, label: string, field?: string) => {
    if (!document?.measuredReference) return;
    const reference = structuredClone(document.measuredReference);
    update(reference);
    const next = withReference(document, reference);
    const same = field !== undefined && typing.current?.field === field && typing.current.made === document;
    const made = same ? documents.amend(document, next, '') : documents.apply(next, label);
    typing.current = field !== undefined && made ? { field, made } : null;
  };

  return {
    reference: document?.measuredReference ?? null,
    change,
    /** Leaving a field ends its step, so typing in it again is a new one. */
    endField: () => { typing.current = null; },
    focused, setFocused,
    hidden: document !== undefined && hiddenIn.has(document.id),
    setHidden(hide: boolean) {
      if (!document) return;
      setHiddenIn(current => {
        const next = new Set(current);
        if (hide) next.add(document.id); else next.delete(document.id);
        return next;
      });
    },
  };
}
export type MeasureSession = ReturnType<typeof useMeasure>;
