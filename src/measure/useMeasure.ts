import { useRef, useState } from 'react';
import type { CadDocument, MeasuredReference } from '../precision/documents';
import type { Documents } from '../precision/useDocuments';
import type { Side } from '../body/sides';
import { referenceFor, withReferenceFor } from './arm/arms';
import { newReference, withReference } from './reference';

/** Changing the measured reference of the open document. Typing in one field is one Undo step:
 * each keystroke is in the document at once, so the view, Save and autosave all see it. */
/** `arm` is the arm of a design for both arms that is being measured: each has its own reference. */
export function useMeasure(documents: Documents, arm: Side | null = null) {
  const document = documents.active?.file.document;
  /** The field last typed in, and the document that made. */
  const typing = useRef<{ field: string; made: CadDocument } | null>(null);
  /** The reading whose row has the focus, marked in the view. */
  const [focused, setFocused] = useState<string | null>(null);
  /** Whether the hand is drawn see-through over its bones, in the rest view and in the cup grab. */
  const [showBones, setShowBones] = useState(false);
  /** The documents whose arm is not shown in the view. */
  const [hiddenIn, setHiddenIn] = useState<ReadonlySet<string>>(() => new Set());

  /** The empty table opened on a document that has none. It is put in the document with the first thing typed. */
  const [blank, setBlank] = useState<{ documentId: string; arm: Side | null; reference: MeasuredReference } | null>(null);
  const held = document?.kind === 'assembly' && arm ? referenceFor(document, arm) : document?.measuredReference;
  const shown = held ?? (blank && blank.documentId === document?.id && blank.arm === arm ? blank.reference : null);

  /** `field` names what is being typed in; without it every call is a step of its own. */
  const change = (update: (draft: MeasuredReference) => void, label: string, field?: string) => {
    if (!document || !shown) return;
    const reference = structuredClone(shown);
    update(reference);
    const next = document.kind === 'assembly' && arm ? withReferenceFor(document, arm, reference) : withReference(document, reference);
    const same = field !== undefined && typing.current?.field === field && typing.current.made === document;
    const made = same ? documents.amend(document, next, '') : documents.apply(next, label);
    typing.current = field !== undefined && made ? { field, made } : null;
  };

  return {
    reference: shown,
    /** Show an empty table for a document with no measurements. The document is not changed. */
    begin(takenOn: string) {
      if (document && !(document.kind === 'assembly' && arm ? referenceFor(document, arm) : document.measuredReference)) setBlank({ documentId: document.id, arm, reference: { ...newReference(takenOn), arm } });
    },
    change,
    /** Leaving a field ends its step, so typing in it again is a new one. */
    endField: () => { typing.current = null; },
    focused, setFocused,
    showBones, setShowBones,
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
