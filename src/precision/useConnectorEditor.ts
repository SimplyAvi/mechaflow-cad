/* State and rules for adding an electrical connector to a part, on one of its faces. */
import { typedLength } from '../units/typedLength';
import { useState } from 'react';
import { faceKey, toFaceUV } from '../kernel/references';
import type { KernelFace, KernelSolid } from '../kernel/types';
import { lengthFromMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import { editDocument } from './documentFile';
import { identity, type FaceReference, type PartDocument, type Port } from './documents';
import type { Vec3 } from './model';
import { baseFeature, solidExtent } from './partSolid';
import { frameOnFace, portFrame } from './portFrames';
import { faceLabels } from './topologyLabels';
import type { Documents } from './useDocuments';

/** Starting points for common connectors. Pin order follows no particular datasheet. */
export const connectorPresets = [
  { id: 'servo', label: 'Servo or motor with driver', name: 'Drive', pins: 'V+, GND, PWM' },
  { id: 'output', label: 'Controller motor output', name: 'Motor output', pins: 'V+, GND, PWM' },
  { id: 'dc', label: 'DC motor leads', name: 'Motor leads', pins: 'M+, M-' },
  { id: 'stepper', label: 'Stepper motor phases', name: 'Phases', pins: 'A+, A-, B+, B-' },
  { id: 'encoder', label: 'Encoder', name: 'Encoder', pins: '5V, GND, A, B' },
  { id: 'sensor', label: 'Sensor', name: 'Sensor', pins: '3V3, GND, SIG' },
  { id: 'supply', label: 'Supply input', name: 'Supply', pins: 'V+, GND' },
  { id: 'custom', label: 'Custom', name: 'Connector', pins: '' },
] as const;

/** Values are typed text in display units. */
export interface ConnectorDraft {
  id: string | null; preset: string; name: string; connector: string; pins: string;
  /** The key of the chosen place, or '' while none is chosen. */
  place: string; u: string; v: string;
}

/** Somewhere a connector can sit: a flat face of the solid, or a side of an imported one. */
export interface Place { key: string; label: string; ref: FaceReference | null; center: Vec3; normal: Vec3 }

/** The flat faces of the kernel's solid; for an imported solid, which has none, the sides
 * of its bounding box. */
export function placesOn(part: PartDocument, solid: KernelSolid | null): Place[] {
  if (solid) {
    return faceLabels(solid, part).flatMap(({ key, label, item }) => item.surface === 'plane' && item.normal
      ? [{ key, label, ref: item.ref, center: item.center, normal: item.normal }] : []);
  }
  const feature = baseFeature(part);
  if (feature === null || feature.kind === 'profile-extrusion') return [];
  const { min, max } = solidExtent(feature);
  const middle = min.map((value, i) => (value + max[i]) / 2);
  return ([['Top', 2, 1], ['Bottom', 2, -1], ['Front', 1, -1], ['Back', 1, 1], ['Right', 0, 1], ['Left', 0, -1]] as const).map(([label, axis, sign]) => ({
    key: `box:${label}`, label: `${label} side`, ref: null,
    center: middle.map((value, i) => i === axis ? (sign > 0 ? max[i] : min[i]) : value) as unknown as Vec3,
    normal: [0, 1, 2].map(i => i === axis ? sign : 0) as unknown as Vec3,
  }));
}

const text = (valueMm: number, units: AuthoringUnit) => String(Number(lengthFromMm(valueMm, units).toFixed(4)));
export const pinList = (value: string): string[] => value.split(',').map(pin => pin.trim()).filter(Boolean);

/** Where an existing port sits among the places, by its face or else its direction. */
function placeOf(port: Port, part: PartDocument, places: Place[]): Place | undefined {
  const frame = portFrame(part, port);
  if (!frame) return undefined;
  const onPlane = (place: Place) => place.normal.every((value, i) => Math.abs(value - frame.zAxis[i]) < 1e-6)
    && Math.abs(frame.originMm.reduce((sum, value, i) => sum + (value - place.center[i]) * place.normal[i], 0)) < 1e-6;
  return places.find(place => port.face && place.ref && faceKey(place.ref) === faceKey(port.face) && onPlane(place)) ?? places.find(onPlane);
}

export function useConnectorEditor(documents: Documents, part: PartDocument | undefined, units: AuthoringUnit) {
  const [draft, setDraft] = useState<ConnectorDraft | null>(null);
  const [problem, setProblem] = useState('');
  const change = (next: Partial<ConnectorDraft>) => { setDraft(current => current && { ...current, ...next }); setProblem(''); };
  const at = (point: Vec3, normal: Vec3) => {
    const [u, v] = toFaceUV(point, normal);
    return { u: text(u, units), v: text(v, units) };
  };

  return {
    draft, problem, change,
    open(portId?: string) {
      setProblem('');
      const port = part?.ports.find(item => item.id === portId);
      if (!port) {
        const { id, name, pins } = connectorPresets[0];
        setDraft({ id: null, preset: id, name, connector: '', pins, place: '', u: '0', v: '0' });
        return;
      }
      setDraft({ id: port.id, preset: 'custom', name: port.name, connector: port.connector ?? '', pins: port.pins.join(', '), place: '', u: '0', v: '0' });
    },
    close() { setDraft(null); setProblem(''); },
    /** Once the faces are known, an existing connector shows where it already is. */
    locate(places: Place[]) {
      const port = draft && !draft.place ? part?.ports.find(item => item.id === draft.id) : undefined;
      if (!port || !part) return;
      const place = placeOf(port, part, places);
      if (place) change({ place: place.key, ...at(portFrame(part, port)!.originMm, place.normal) });
    },
    choosePreset(id: string) {
      const preset = connectorPresets.find(item => item.id === id)!;
      change({ preset: preset.id, name: preset.name, pins: preset.pins });
    },
    /** Choosing from the list centers the connector; clicking a face puts it where clicked. */
    choosePlace(place: Place, point: Vec3 = place.center) { change({ place: place.key, ...at(point, place.normal) }); },
    clickFace(face: KernelFace, point: Vec3, places: Place[]) {
      const place = places.find(item => item.key === faceKey(face.ref));
      if (place) change({ place: place.key, ...at(point, place.normal) });
      else setProblem('A connector needs a flat face.');
    },
    /** Add or replace the connector as one undoable step. Returns its identity. */
    submit(places: Place[]): string | null {
      if (!draft || !part) return null;
      try {
        const name = draft.name.trim(), pins = pinList(draft.pins);
        if (!name) throw Error('Name the connector.');
        if (!pins.length) throw Error('List at least one pin, separated by commas.');
        if (new Set(pins).size !== pins.length) throw Error('Give every pin its own label.');
        if (part.ports.some(port => port.id !== draft.id && port.kind === 'electrical' && port.name === name)) throw Error(`This part already has a connector named ${name}.`);
        const place = places.find(item => item.key === draft.place);
        if (!place) throw Error('Choose the face the connector sits on.');
        const uv = [draft.u, draft.v].map(value => typedLength(value, units)) as [number, number];
        if (uv.some(value => !Number.isFinite(value) || Math.abs(value) > 100000)) throw Error('Enter both coordinates.');
        const existing = part.ports.find(port => port.id === draft.id);
        const port: Port = {
          id: existing?.id ?? identity(), name, kind: 'electrical', pins, face: place.ref,
          frame: frameOnFace({ center: place.center, normal: place.normal }, uv),
          ...(draft.connector.trim() ? { connector: draft.connector.trim() } : {}),
          metadata: existing?.metadata ?? {},
        };
        const next = editDocument(part, edited => {
          edited.ports = existing ? edited.ports.map(item => item.id === port.id ? port : item) : [...edited.ports, port];
        });
        documents.apply(next, existing ? `Edit ${name}` : `Add ${name}`, `${existing ? 'Updated' : 'Added'} connector ${name}. Save the part to use it.`);
        setDraft(null);
        setProblem('');
        return port.id;
      } catch (cause) {
        setProblem(cause instanceof Error ? cause.message : String(cause));
        return null;
      }
    },
    remove(portId: string): boolean {
      const port = part?.ports.find(item => item.id === portId);
      if (!part || !port) return false;
      try {
        documents.apply(editDocument(part, edited => { edited.ports = edited.ports.filter(item => item.id !== portId); }), `Remove ${port.name}`, `Removed connector ${port.name}.`);
        return true;
      } catch (cause) {
        setProblem(cause instanceof Error ? cause.message : String(cause));
        return false;
      }
    },
  };
}
export type ConnectorEditor = ReturnType<typeof useConnectorEditor>;
