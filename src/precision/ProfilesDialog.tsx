import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Limit, MachineLimits, MachineProfile, ProfileProcess } from './documents';
import { LimitOrigin } from './FindingList';
import { materialOptions } from './massProperties';
import { draftOf, limitFrom, profileFrom, type ProfileDraft } from './profileDraft';
import { isBuiltInProfile, limitFields, limitText, materialName, processes, processIds, isMoldProcess } from './processRules';
import type { MachineProfiles } from './useMachineProfiles';

/* The printers and machines parts can be checked against. Built-in ones are read-only and
 * show where each limit was read; your own are copies you can change. */

const profileProcesses = processIds.filter((id): id is ProfileProcess => !isMoldProcess(id));
const newId = () => `profile-${crypto.randomUUID()}`;

export function ProfilesDialog({ initialId, profiles, onClose }: {
  /** The profile to show first; empty for the first in the list. */
  initialId: string;
  profiles: MachineProfiles;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const [selectedId, setSelectedId] = useState(initialId);
  const selected = profiles.all.find(item => item.id === selectedId) ?? profiles.all[0];
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState('');
  const own = !isBuiltInProfile(selected.id);
  const keeps = profiles.status === 'ready';

  const choose = (id: string) => { setSelectedId(id); setProblem(''); setSaved(''); };
  const keep = async (profile: MachineProfile, done: string) => {
    try {
      await profiles.save(profile);
      setSelectedId(profile.id);
      setProblem('');
      setSaved(done);
    } catch (cause) {
      setSaved('');
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const duplicate = () => keep({ ...structuredClone(selected), id: newId(), name: `${selected.name} (copy)`.slice(0, 120) }, 'Copied. Change what differs and save.');
  const add = (process: ProfileProcess) => keep({ id: newId(), name: `My ${processes[process].shortName} profile`, process, limits: {}, materials: [] }, 'Added. State the limits you know and save.');
  const remove = async () => {
    try {
      await profiles.remove(selected.id);
      choose('');
      setSaved(`Deleted ${selected.name}. Parts that use it keep their own copy.`);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const group = (label: string, items: MachineProfile[]) => items.length > 0 && <optgroup label={label}>
    {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
  </optgroup>;

  return <dialog ref={dialog} className="precision-dialog profiles-dialog" aria-labelledby="profiles-title" onClose={onClose}>
    <h2 id="profiles-title">Printer and machine profiles</h2>
    <label className="profiles-choice">Profile
      <select name="profile" value={selected.id} onChange={event => choose(event.target.value)}>
        {group('Built in', profiles.all.filter(item => isBuiltInProfile(item.id)))}
        {group('Yours', profiles.own)}
      </select>
    </label>
    <div className="profiles-new">
      <button type="button" disabled={!keeps} onClick={() => void duplicate()}>Duplicate</button>
      <label>New blank profile
        <select name="new-profile" value="" disabled={!keeps} onChange={event => void add(event.target.value as ProfileProcess)}>
          <option value="">Choose a process…</option>
          {profileProcesses.map(id => <option key={id} value={id}>{processes[id].name}</option>)}
        </select>
      </label>
    </div>
    {profiles.status === 'loading' && <p role="status">Reading your profiles…</p>}
    {profiles.status === 'unavailable' && <p>{profiles.problem || 'Your own profiles cannot be kept here.'} The built-in ones can still be used.</p>}

    {own ? <ProfileForm key={`${selected.id}:${JSON.stringify(selected)}`} profile={selected} onSave={profile => void keep(profile, 'Saved.')} onInvalid={message => { setSaved(''); setProblem(message); }} onDelete={() => void remove()} />
      : <>
        <p>Built in, for {processes[selected.process].name}. Duplicate it to change a limit.</p>
        <table className="profiles-table">
          <thead><tr><th scope="col">Limit</th><th scope="col">Value</th><th scope="col">Source</th></tr></thead>
          <tbody>{limitFields[selected.process].map(field => {
            const limit = selected.limits[field.key as keyof MachineLimits] as Limit<unknown> | undefined;
            return limit && <tr key={field.key}>
              <th scope="row">{field.label}</th>
              <td>{limitText(limit.value, field.unit)}</td>
              <td><LimitOrigin source={limit.source} />{limit.note && <span className="profiles-note">{limit.note}</span>}</td>
            </tr>;
          })}</tbody>
        </table>
        <p>Materials, as MechaFlow lists them for this profile: {selected.materials.map(materialName).join(', ') || 'any'}.</p>
      </>}

    {problem && <p className="study-problem" role="alert">{problem}</p>}
    <p role="status">{saved}</p>
    <div className="dialog-actions">
      <button type="button" className="dialog-cancel" onClick={() => dialog.current?.close()}>Close</button>
    </div>
  </dialog>;
}

function ProfileForm({ profile, onSave, onInvalid, onDelete }: {
  profile: MachineProfile;
  onSave: (profile: MachineProfile) => void;
  onInvalid: (message: string) => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState<ProfileDraft>(() => draftOf(profile));
  const [confirming, setConfirming] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const preview = profileFrom(profile, draft);
    if (typeof preview === 'string') onInvalid(preview);
    else onSave(preview);
  };
  const setValue = (key: keyof MachineLimits, index: number, value: string) =>
    setDraft(current => ({ ...current, limits: { ...current.limits, [key]: current.limits[key]!.map((old, i) => i === index ? value : old) } }));

  return <form className="profiles-form" aria-label="Edit profile" noValidate onSubmit={submit}>
    <label>Name
      <input name="profile-name" value={draft.name} maxLength={120} autoComplete="off" onChange={event => setDraft({ ...draft, name: event.target.value })} />
    </label>
    <p>For {processes[profile.process].name}. A limit left empty is not checked.</p>
    {limitFields[profile.process].map(field => {
      const values = draft.limits[field.key]!;
      const limit = limitFrom(profile, draft, field);
      const names = field.kind === 'box' ? ['X', 'Y', 'Z'] : field.kind === 'range' ? ['from', 'to'] : [''];
      const unsupported = field.kind === 'overhang' && draft.noSupport;
      return <fieldset key={field.key}>
        <legend>{field.label} <span>({field.unit})</span></legend>
        <div className="profiles-values">{names.map((name, index) =>
          <input key={name} name={`${field.key}-${index}`} aria-label={`${field.label}${name ? ` ${name}` : ''}`} inputMode="decimal" autoComplete="off"
            value={unsupported ? '' : values[index]} disabled={unsupported} onChange={event => setValue(field.key, index, event.target.value)} />)}
        </div>
        {field.kind === 'overhang' && <label className="profiles-check">
          <input type="checkbox" name="no-support" checked={draft.noSupport} onChange={event => setDraft({ ...draft, noSupport: event.target.checked })} />
          No support needed
        </label>}
        <p className="profiles-note">{typeof limit === 'string' ? limit : limit ? <>Source: <LimitOrigin source={limit.source} /></> : 'Not stated'}</p>
      </fieldset>;
    })}
    <fieldset>
      <legend>Materials</legend>
      {materialOptions.map(material => <label key={material.materialId} className="profiles-check">
        <input type="checkbox" name="profile-material" checked={draft.materials.includes(material.materialId)}
          onChange={event => setDraft({ ...draft, materials: event.target.checked
            ? [...draft.materials, material.materialId] : draft.materials.filter(id => id !== material.materialId) })} />
        {material.name}
      </label>)}
    </fieldset>
    <div className="dialog-actions">
      <button type="submit" className="primary">Save profile</button>
      {confirming
        ? <><button type="button" onClick={onDelete}>Delete it</button><button type="button" autoFocus onClick={() => setConfirming(false)}>Keep it</button></>
        : <button type="button" onClick={() => setConfirming(true)}>Delete profile</button>}
    </div>
  </form>;
}
