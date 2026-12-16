/* The user's own printer and machine profiles, shared by every project of a workspace in
 *   profiles/machines.json
 * A part keeps its own copy of the profile it is checked against, so a document stays
 * complete on another computer and does not change when a profile is edited here. */

import { rangeProblem } from './documentFile';
import { assertShape } from './documentSchema';
import type { MachineProfile } from './documents';
import { isBuiltInProfile } from './processRules';
import { encode, MAX_FILE_BYTES, type ProjectDirectory } from './projectDirectory';

export const MACHINE_PROFILES = 'profiles/machines.json';
const MAX_PROFILES = 100;
const FORMAT = 'mechaflow-cad.machine-profiles';

function check(profile: MachineProfile): void {
  assertShape('MachineProfile', profile);
  const backwards = rangeProblem(profile);
  if (backwards) throw Error(backwards);
  if (isBuiltInProfile(profile.id)) throw Error(`${profile.name} has the identity of a built-in profile.`);
}

export class MachineProfileStore {
  constructor(private readonly directory: ProjectDirectory) {}

  private async read(): Promise<{ bytes: Uint8Array | null; profiles: MachineProfile[] }> {
    const bytes = await this.directory.read(MACHINE_PROFILES);
    if (!bytes) return { bytes, profiles: [] };
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as { format?: unknown; schema_version?: unknown; profiles?: unknown };
    if (value?.format !== FORMAT || value.schema_version !== '1.0' || !Array.isArray(value.profiles) || value.profiles.length > MAX_PROFILES) {
      throw Error('Your saved profiles are in a format this version does not read. They were left as they are.');
    }
    for (const profile of value.profiles as MachineProfile[]) check(profile);
    return { bytes, profiles: value.profiles as MachineProfile[] };
  }

  async list(): Promise<MachineProfile[]> {
    return (await this.read()).profiles;
  }

  /** Change the list as it is on disk now, so another window's profiles stay. */
  private async write(change: (profiles: MachineProfile[]) => MachineProfile[]): Promise<MachineProfile[]> {
    const { bytes, profiles } = await this.read();
    const next = change(profiles);
    const encoded = encode({ format: FORMAT, schema_version: '1.0', profiles: next });
    if (next.length > MAX_PROFILES || encoded.length > MAX_FILE_BYTES) throw Error('There is no room for more profiles. Delete one first.');
    await this.directory.write(MACHINE_PROFILES, encoded, bytes);
    return next;
  }

  /** Add a profile, or replace the one with its identity. */
  save(profile: MachineProfile): Promise<MachineProfile[]> {
    check(profile);
    return this.write(profiles => profiles.some(item => item.id === profile.id)
      ? profiles.map(item => item.id === profile.id ? profile : item)
      : [...profiles, profile]);
  }

  remove(id: string): Promise<MachineProfile[]> {
    return this.write(profiles => profiles.filter(item => item.id !== id));
  }
}
