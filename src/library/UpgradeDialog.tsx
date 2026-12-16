/* The review a version change goes through: what differs, what it touches, then a choice
 * for each part. Nothing is changed by opening it. */
import type { RefObject } from 'react';
import { recordDiff, upgradeEffects } from './upgrade';
import type { PendingUpdate } from './useProjectLibrary';

function Change({ update, onUpgrade }: { update: PendingUpdate; onUpgrade: () => void }) {
  const { from, to, current, assemblies } = update;
  const rows = current ? recordDiff(current, to) : [];
  const title = `upgrade-${from.itemId}-${from.version}`;
  return <section className="upgrade-part" aria-labelledby={title}>
    <h3 id={title}>{to.name}</h3>
    <p className="upgrade-versions">{to.tier === 'standard' ? 'Standard library' : 'My library'} · version {from.version} to version {to.version}</p>
    {!current ? <p>Version {from.version} cannot be read on this computer, so the difference cannot be shown.</p>
      : !rows.length ? <p>Nothing that is recorded differs between the two versions.</p>
        : <table className="upgrade-diff">
          <caption className="sr-only">What differs in {to.name}</caption>
          <thead><tr><th scope="col">Field</th><th scope="col">Version {from.version}</th><th scope="col">Version {to.version}</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.before}</td><td>{row.after}</td></tr>)}</tbody>
        </table>}
    <ul className="upgrade-effects">
      {assemblies.map(assembly => <li key={assembly.id}>
        <strong>{assembly.name}</strong>
        <ul>{upgradeEffects(assembly, from, to).map(effect => <li key={effect}>{effect}</li>)}</ul>
      </li>)}
    </ul>
    <button type="button" className="primary" onClick={onUpgrade}>Update to version {to.version}</button>
  </section>;
}

export function UpgradeDialog({ dialog, updates, onUpgrade }: {
  dialog: RefObject<HTMLDialogElement | null>;
  updates: PendingUpdate[];
  onUpgrade: (update: PendingUpdate) => void;
}) {
  return <dialog ref={dialog} className="precision-dialog upgrade-dialog" aria-labelledby="upgrade-title">
    <h2 id="upgrade-title">Library updates</h2>
    <p>{updates.length ? 'This project keeps the version it was designed with until you update it. An update is left unsaved, and Undo takes it back.'
      : 'Every library part in this project is at the newest version.'}</p>
    {updates.map(update => <Change key={`${update.from.libraryId}:${update.from.itemId}@${update.from.version}`} update={update}
      onUpgrade={() => { dialog.current?.close(); onUpgrade(update); }} />)}
    <div className="dialog-actions">
      <button type="button" className="dialog-cancel" onClick={() => dialog.current?.close()}>Close</button>
    </div>
  </dialog>;
}
