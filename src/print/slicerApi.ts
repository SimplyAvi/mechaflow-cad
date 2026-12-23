/* The slicer routes of the local service (`backend/mechaflow_api/slicer`), and the
 * settings a part hands to it. */

import { isPrintSetup, type PartDocument } from '../precision/documents';
import { materialOptions } from '../precision/massProperties';
import { overhangs, type Mesh } from '../precision/printChecks';
import { machineFor } from '../precision/processRules';
import { solverBaseUrl, withAuth } from '../solver/api';

export interface SliceSettings {
  bed_mm: readonly [number, number, number] | null;
  nozzle_mm: number | null;
  layer_height_mm: number;
  infill_percent: number;
  supports: boolean;
  /** How far from vertical a surface may lean before it is supported. */
  overhang_deg: number | null;
  filament_density_g_cm3: number | null;
}
export interface SlicerStatus {
  name: string;
  available: boolean;
  version: string | null;
  path: string | null;
  install: string;
  /** The user's own exported configuration, when the service was given one. */
  config: string | null;
  config_problem: string | null;
}
export interface SliceResult {
  slicer: string;
  version: string | null;
  print_time: string | null;
  filament_mm: number | null;
  filament_cm3: number | null;
  filament_g: number | null;
  layers: number;
  settings: { label: string; value: string }[];
  config: string | null;
  gcode_url: string | null;
  gcode_name: string | null;
}

/** What a filament printing setup says to a slicer. Null for any other process, which the
 * slicer is not asked to slice. */
export function sliceSettings(part: PartDocument, mesh: Mesh): SliceSettings | null {
  const setup = part.manufacturing;
  if (!isPrintSetup(setup) || setup.process !== 'fdm') return null;
  const { limits } = machineFor(setup);
  const lean = limits.maxOverhangDeg?.value ?? null;
  const density = materialOptions.find(item => item.materialId === part.material?.materialId)?.densityKgM3;
  return {
    bed_mm: limits.buildVolumeMm?.value ?? null,
    nozzle_mm: limits.nozzleMm?.value ?? null,
    layer_height_mm: setup.layerHeightMm,
    infill_percent: setup.infillPercent,
    // The same reading as the overhang rule.
    supports: lean !== null && overhangs(mesh, setup.buildDirection, lean).areaMm2 > 0.5,
    overhang_deg: lean,
    filament_density_g_cm3: density ? density / 1000 : null,
  };
}

/** The service cannot be reached, or what answers there has no slicer routes. */
export class SlicerUnreachable extends Error {}

export interface SlicerApi {
  status(): Promise<SlicerStatus>;
  slice(name: string, stl: Uint8Array, settings: SliceSettings, signal?: AbortSignal): Promise<SliceResult>;
  open(name: string, stl: Uint8Array): Promise<void>;
  /** The bytes of a sliced file. */
  file(path: string): Promise<Uint8Array<ArrayBuffer>>;
}

export function base64(bytes: Uint8Array): string {
  let text = '';
  // In pieces: one call takes only so many arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

export function createSlicerApi(base: () => string | undefined = solverBaseUrl): SlicerApi {
  const call = async (path: string, init?: RequestInit): Promise<Response> => {
    const url = base();
    if (!url) throw new SlicerUnreachable('No local service is configured.');
    let response: Response;
    try {
      response = await fetch(path.startsWith('/api/') ? `${url}${path}` : `${url}/api/slicer${path}`, withAuth(init));
    } catch (cause) {
      if (init?.signal?.aborted) throw cause;
      throw new SlicerUnreachable(`Nothing answered at ${url}.`);
    }
    if (!response.ok) {
      if (response.status === 404 && path === '/status') throw new SlicerUnreachable(`The service at ${url} cannot run a slicer.`);
      const detail = await response.json().then((body: { detail?: unknown }) => body.detail, () => undefined);
      throw Error(typeof detail === 'string' ? detail : `The local service answered ${response.status}.`);
    }
    return response;
  };
  const post = (path: string, body: unknown, signal?: AbortSignal) =>
    call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  return {
    status: async () => await (await call('/status')).json() as SlicerStatus,
    slice: async (name, stl, settings, signal) => await (await post('/slice', { name, stl_base64: base64(stl), settings }, signal)).json() as SliceResult,
    open: async (name, stl) => { await post('/open', { name, stl_base64: base64(stl) }); },
    file: async path => new Uint8Array(await (await call(path)).arrayBuffer()),
  };
}
