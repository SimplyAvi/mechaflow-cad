/* Asked before a copy leaves the project with body measurements in it: they are health
 * information, so they stay out unless the box is ticked. */
import { useEffect, useId, useRef, useState } from 'react';
import './measure.css';

export interface ShareQuestion {
  title: string;
  /** The button that goes ahead: "Download", "Export bundle". */
  confirm: string;
  run: (includeMeasurements: boolean) => void;
}

export function ShareDialog({ question, onClose }: { question: ShareQuestion | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [include, setInclude] = useState(false);
  const [asked, setAsked] = useState(question);
  if (asked !== question) {
    setAsked(question);
    setInclude(false);
  }
  useEffect(() => {
    if (question && !dialog.current?.open) dialog.current?.showModal();
    if (!question && dialog.current?.open) dialog.current.close();
  }, [question]);
  return <dialog ref={dialog} className="precision-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-about`} onClose={onClose}>
    {question && <form method="dialog" onSubmit={() => question.run(include)}>
      <h2 id={`${id}-title`}>{question.title}</h2>
      <p id={`${id}-about`}>This holds measurements of a person’s arm, which are health information. They are left out unless you include them.</p>
      <label className="measure-share">
        <input type="checkbox" checked={include} onChange={event => setInclude(event.target.checked)} />
        Include body measurements
      </label>
      <p>Parts shaped from the measurements, such as test rings, are included either way and still show those sizes.</p>
      <div className="dialog-actions">
        <button type="button" className="dialog-cancel" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="submit">{question.confirm}</button>
      </div>
    </form>}
  </dialog>;
}
