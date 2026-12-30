/* Where a line of a machine's data sheet runs in the plant: which station and which piece of its equipment a failure
 * mode or a planned task is about. A sheet that covers several stations or several pieces of equipment says so with
 * `on` on the line, or its words name the piece (its name, or its tag such as "E-722"). A line whose words name
 * nothing is not given to the first piece of equipment or to every station: it is unplaced, which checkDefinition
 * reports, so a fault never lands on a machine the sheet did not mean. */
import type { DataSheet, EquipmentDef, SheetFailureMode, SheetTask, StationDef } from './model';

export interface Host { station: StationDef; equipment?: string }

/** A sheet line, whichever kind: its words and where the sheet puts it. */
export interface SheetLine { text: string; on?: string[] }

const slug = (text: string): string => text.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').slice(0, 5).join('-');

/** The tags a line names, as equipment or station hints: "Change the suction cups of CE-410 and PK-411". */
export const tagsIn = (text: string): string[] => (text.match(/[A-Z]{2,3}-\d{3}/g) ?? []).map(tag => tag.toLowerCase());

const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^a-zà-ü0-9]+/).filter(word => word.length >= 4).map(word => word.replace(/s$/, ''));

/** The piece of a station's equipment a line is about, when the sheet is for the whole station: the one the line's
 * `on` names, the one whose tag it names, or the one whose name shares the most words with it ("Jacket fouling" is
 * the cooling jacket's). A station of one piece is that piece's. Null when nothing scores. */
export function equipmentFor(station: StationDef, line: SheetLine): string | null {
  const ids = station.equipment.map(item => item.id);
  const named = line.on?.find(id => ids.includes(id));
  if (named) return named;
  if (station.equipment.length === 1) return station.equipment[0].id;
  const tagged = tagsIn(line.text).find(tag => ids.includes(tag));
  if (tagged) return tagged;
  const words = wordsOf(line.text);
  let best: string | null = null;
  let most = 0;
  for (const item of station.equipment) {
    const shared = wordsOf(item.name).filter(word => words.includes(word)).length;
    if (shared > most) [best, most] = [item.id, shared];
  }
  return best;
}

/** Where a sheet's machine is among the stations: the equipment it names, a station it names whole, or, for a tank
 * or a conveyor, a piece of equipment of its own on the station that draws from it. */
export function hostsOf(sheet: DataSheet, stations: StationDef[]): { hosts: Host[]; added: Array<{ station: string; equipment: EquipmentDef }> } {
  const hosts: Host[] = [];
  const added: Array<{ station: string; equipment: EquipmentDef }> = [];
  for (const place of sheet.at) {
    if ('station' in place) hosts.push({ station: stations.find(candidate => candidate.id === place.station)!, equipment: place.equipment });
  }
  if (hosts.length) return { hosts, added };
  const id = slug(sheet.tag);
  for (const place of sheet.at) {
    if (!('buffer' in place)) continue;
    const taker = stations.find(candidate => candidate.inputs.some(input => input.buffer === place.buffer));
    if (!taker || hosts.some(host => host.station === taker)) continue;
    hosts.push({ station: taker, equipment: id });
    added.push({ station: taker.id, equipment: { id, name: `${sheet.tag} ${sheet.name.toLowerCase()}`, kind: 'vessel', does: sheet.purpose, failureModes: [] } });
  }
  return { hosts, added };
}

/** The hosts a line of a sheet shared by several stations is about: "Film breaks" on the sheet of the wrapper and the
 * pallet labeller is the wrapper's, whose film carriage it names. The line's `on` can name its stations. Hosts that
 * are single pieces of equipment each keep every line, but for two instruments on one sheet. Null when a line of
 * several stations names none of them. */
export function hostsFor(hosts: Host[], line: SheetLine): Host[] | null {
  if (hosts.length < 2) return hosts;
  if (hosts.some(host => host.equipment)) return instrumentHosts(hosts, line.text);
  const on = hosts.filter(host => line.on?.includes(host.station.id));
  if (on.length) return on;
  const owners = hosts.filter(host => host.station.equipment.some(item => line.on?.includes(item.id)));
  if (owners.length) return owners;
  const words = wordsOf(line.text);
  const score = (host: Host): number => {
    const names = wordsOf([host.station.name, ...host.station.equipment.map(item => item.name)].join(' '));
    return words.filter(word => names.some(other => word.startsWith(other) || other.startsWith(word))).length;
  };
  const most = Math.max(...hosts.map(score));
  return most === 0 ? null : hosts.filter(host => score(host) === most);
}

/** One sheet for two instruments of one station, the viscometer and the pH probe: a line is the instrument's whose
 * name it shares a word with, short words too ("pH"), and both instruments' when it names neither. */
function instrumentHosts(hosts: Host[], text: string): Host[] {
  const together = hosts.every(host => host.equipment && host.station === hosts[0].station
    && host.station.equipment.find(item => item.id === host.equipment)?.kind === 'sensor');
  if (!together) return hosts;
  const tokens = (words: string): string[] => words.toLowerCase().split(/[^a-zà-ü]+/).filter(word => word.length >= 2);
  const line = tokens(text);
  const score = (host: Host): number => tokens(host.station.equipment.find(item => item.id === host.equipment)!.name).filter(word => line.includes(word)).length;
  const most = Math.max(...hosts.map(score));
  return most === 0 ? hosts : hosts.filter(host => score(host) === most);
}

/** A sheet line placed on one piece of one station's equipment; `equipment` is null where nothing scored. */
export interface Placement { kind: 'mode' | 'task'; text: string; line: SheetFailureMode | SheetTask; host: Host; equipment: string | null }

/** Where each line of a sheet runs, in the order the engine builds them. A line that points at another sheet is not
 * a mode, and a tank's pump has its own sheet. A planned task counts only for a technician's task with an interval in
 * running hours or cycles; the others stay on the sheet. */
export function placements(sheet: DataSheet, stations: StationDef[]): Placement[] {
  const { hosts } = hostsOf(sheet, stations);
  const ownTank = hosts.length > 0 && !sheet.at.some(place => 'station' in place);
  const placed: Placement[] = [];
  for (const host of hosts) {
    for (const mode of sheet.failureModes) {
      if (/as listed for/i.test(mode.name) || (ownTank && /^pump /i.test(mode.name))) continue;
      const line = { text: mode.name, on: mode.on };
      const chosen = hostsFor(hosts, line);
      if (chosen && !chosen.includes(host)) continue;
      placed.push({ kind: 'mode', text: mode.name, line: mode, host, equipment: chosen ? host.equipment ?? equipmentFor(host.station, line) : null });
    }
    for (const task of sheet.maintenance) {
      if (!task.by.includes('maintenance') || (!task.every.hours && !task.every.cycles)) continue;
      const named = tagsIn(task.task);
      if (named.length && !named.some(tag => host.station.name.toLowerCase().includes(tag))) continue;
      const line = { text: task.task, on: task.on };
      // A task is every host's unless its tag or its `on` names stations: its words rarely name a whole station.
      if (line.on?.some(id => hosts.some(other => other.station.id === id)) && !line.on.includes(host.station.id)) continue;
      const owners = hosts.filter(other => other.station.equipment.some(item => line.on?.includes(item.id)));
      if (owners.length && !owners.includes(host)) continue;
      placed.push({ kind: 'task', text: task.task, line: task, host, equipment: host.equipment ?? equipmentFor(host.station, line) });
    }
  }
  return placed;
}
