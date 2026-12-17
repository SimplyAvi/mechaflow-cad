/* Where shops and sourcing choices are kept.
 *   shops/directory.json  in the workspace folder: the user's shops and location, shared
 *                         by every project
 *   sourcing/plan.json    in a project folder: what that project needs of the shops
 * Neither is part of a design document, so changing them revises no part. */

import { encode, MAX_FILE_BYTES, type ProjectDirectory } from '../precision/projectDirectory';
import {
  list, object, readLeadLimit, readLocation, readNearbyLookup, readPartSourcing, readShops, type PartSourcing, type ShopDirectory, type SourcingPlan,
} from './schema';

export const SHOP_DIRECTORY = 'shops/directory.json';
export const SOURCING_PLAN = 'sourcing/plan.json';
const DIRECTORY_FORMAT = 'mechaflow-cad.shop-directory';
const PLAN_FORMAT = 'mechaflow-cad.sourcing-plan';
const MAX_PARTS = 5000;

interface Stored<T> {
  path: string;
  format: string;
  keys: string[];
  empty: T;
  read: (fields: Record<string, unknown>) => T;
  unreadable: string;
}

class JsonFile<T extends object> {
  constructor(private readonly directory: ProjectDirectory, private readonly file: Stored<T>) {}

  private async read(): Promise<{ bytes: Uint8Array | null; value: T }> {
    const { path, format, keys, empty, read, unreadable } = this.file;
    const bytes = await this.directory.read(path);
    if (!bytes) return { bytes, value: empty };
    try {
      const fields = object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), 'The file', ['format', 'schema_version', ...keys]);
      if (fields.format !== format || fields.schema_version !== '1.0') throw Error('It is in a format this version does not read.');
      return { bytes, value: read(fields) };
    } catch (cause) {
      throw Error(`${unreadable} It was left as it is. ${cause instanceof Error ? cause.message : ''}`.trim(), { cause });
    }
  }

  async load(): Promise<T> {
    return (await this.read()).value;
  }

  /** Change what is on disk now, so another window's edits stay. */
  async change(change: (value: T) => T): Promise<T> {
    const { bytes, value } = await this.read();
    const changed = change(value);
    const next = this.file.read(changed as Record<string, unknown>);
    const encoded = encode({ format: this.file.format, schema_version: '1.0', ...next });
    if (encoded.length > MAX_FILE_BYTES) throw Error('This is too much to keep. Remove some entries first.');
    await this.directory.write(this.file.path, encoded, bytes);
    return next;
  }
}

export const shopStore = (shared: ProjectDirectory) => new JsonFile<ShopDirectory>(shared, {
  path: SHOP_DIRECTORY, format: DIRECTORY_FORMAT, keys: ['location', 'shops', 'lookup'], empty: { location: null, shops: [] },
  read: fields => {
    const lookup = readNearbyLookup(fields.lookup);
    return { location: readLocation(fields.location), shops: readShops(fields.shops), ...lookup && { lookup } };
  },
  unreadable: 'Your shop directory could not be read.',
});

function readParts(value: unknown): PartSourcing[] {
  const parts = list(value, 'Sourced parts', MAX_PARTS).map(readPartSourcing);
  if (new Set(parts.map(part => part.partId)).size !== parts.length) throw Error('A part is sourced twice.');
  return parts;
}

export const sourcingStore = (project: ProjectDirectory) => new JsonFile<SourcingPlan>(project, {
  path: SOURCING_PLAN, format: PLAN_FORMAT, keys: ['parts', 'neededWithinDays'], empty: { parts: [] },
  read: fields => {
    const neededWithinDays = readLeadLimit(fields.neededWithinDays);
    return { parts: readParts(fields.parts), ...neededWithinDays !== null && { neededWithinDays } };
  },
  unreadable: 'This project’s sourcing choices could not be read.',
});
