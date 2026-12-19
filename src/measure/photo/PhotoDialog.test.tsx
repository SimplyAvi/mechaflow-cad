// The four steps of measuring from photos, with rendered photos read by the real OpenCV.
/// <reference types="node" />
import { createRequire } from 'node:module';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { unitsFor } from '../../units/units';
import { newReference } from '../reference';
import { PhotoDialog } from './PhotoDialog';
import { dotPlaces, FOREARM, render as photograph, seenAt, shots, type RenderedPhoto, type Shot } from './testScene';
import { findMarkers, ready, solveCameras, type OpenCv } from './vision';

let cv: OpenCv;
/** Small pictures keep the run short; the accuracy is tested on full ones in measuring.test.ts. */
const plan: Record<string, Shot> = Object.fromEntries(shots(0.6).map((shot, i) => [['above', 'one', 'other'][i]!, shot]));
plan.sameSide = { ...plan.one!, azimuth: -100 };
const rendered = new Map<string, RenderedPhoto>();
const photoNamed = (name: string): RenderedPhoto => {
  if (name === 'blank') return { width: 200, height: 150, data: new Uint8ClampedArray(200 * 150 * 4).fill(255) };
  if (!rendered.has(name)) rendered.set(name, photograph(FOREARM, plan[name]!, { samples: 2 }));
  return rendered.get(name)!;
};

beforeAll(async () => { ({ cv } = await ready(createRequire(import.meta.url)('@techstark/opencv-js'))); });
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  HTMLCanvasElement.prototype.getContext = () => null;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function open() {
  const reference = newReference('2026-12-19');
  reference.readings[0]!.circumferenceMm = 163;
  reference.readings[2]!.circumferenceMm = 240;
  const calls = { onFill: vi.fn(), onClose: vi.fn(), dispose: vi.fn() };
  const view = render(<PhotoDialog reference={reference} units={unitsFor('metric')} onFill={calls.onFill} onClose={calls.onClose}
    vision={() => ({ find: async photo => findMarkers(cv, photo), solve: async (views, bar) => solveCameras(cv, views, bar), dispose: calls.dispose })}
    decode={async file => photoNamed((file as File).name)} />);
  return { reference, ...calls, view };
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const next = () => button('Next');
const bar = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const add = (slot: string, name: string) => fireEvent.change(screen.getByLabelText(`Photo ${slot}`), { target: { files: [new File([''], name)] } });
const toPhotos = () => { bar('100'); fireEvent.click(next()); };
const addThree = async () => {
  add('from above', 'above');
  add('from one side', 'one');
  add('from the other side', 'other');
  await waitFor(() => expect(next()).toBeEnabled());
};

/** Clicks the photo where its own pixel (u, v) is shown. */
function clickPhoto([u, v]: [number, number]) {
  const frame = screen.getByRole('group', { name: /with its marks/ });
  const [left, top, width, height] = frame.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
  vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width, height } as DOMRect);
  fireEvent.pointerDown(frame.querySelector('canvas')!, { clientX: u - left, clientY: v - top });
}
const markDots = () => {
  for (const name of ['above', 'one', 'other']) for (const place of dotPlaces(FOREARM)) clickPhoto(seenAt(plan[name]!, place));
};

describe('measuring from photos', () => {
  it('will not go on until the printed bar is measured', () => {
    open();
    expect(next()).toBeDisabled();
    bar('50');
    expect(screen.getByText(/The bar measures close to 100 mm/)).toBeVisible();
    expect(next()).toBeDisabled();
    bar('98');
    expect(screen.getByText(/printed a little off size/)).toBeVisible();
    expect(next()).toBeEnabled();
  });

  it('says what is wrong with a photo, and will not go on with it', async () => {
    open();
    toPhotos();
    add('from above', 'blank');
    expect(await screen.findByText(/Only 0 of the sheet’s squares can be read/)).toBeVisible();
    add('from above', 'above');
    add('from one side', 'one');
    add('from the other side', 'sameSide');
    expect(await screen.findByText(/Both side photos are from the same side/)).toBeVisible();
    expect(next()).toBeDisabled();
    // A side photo where the one from above belongs.
    add('from above', 'other');
    expect(await screen.findByText(/This was not taken from above/)).toBeVisible();
  }, 60_000);

  it('takes dots and edges in each photo, moves a mark by arrow key, and fills only numbers after comparing with the tape', async () => {
    const { onFill, onClose } = open();
    toPhotos();
    await addThree();
    fireEvent.click(next());
    expect(next()).toBeDisabled();
    markDots();
    const edge = await screen.findByRole('button', { name: 'Line at 105 mm, first edge' });
    const before = Number(edge.dataset.u);
    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    expect(Number(screen.getByRole('button', { name: 'Line at 105 mm, first edge' }).dataset.u)).toBe(before + 1);
    fireEvent.click(next());

    expect(screen.getByText(/Movement check passed/)).toBeVisible();
    const row = (at: string) => screen.getByRole('row', { name: new RegExp(`^${at} mm`) });
    expect(row('15')).toHaveTextContent('Agrees with the tape');
    expect(row('105')).toHaveTextContent('Take this reading again');
    expect(row('60')).toHaveTextContent('No tape reading to check it');
    fireEvent.click(button('Fill the table'));
    const [values] = onFill.mock.calls[0]!;
    expect(values.map((value: { distanceMm: number }) => value.distanceMm)).toEqual([15, 60, 105, 150, 195]);
    expect(Object.keys(values[0]).sort()).toEqual(['circumferenceMm', 'distanceMm', 'id', 'widthMm']);
    expect(values[1].widthMm).toBeGreaterThan(64);
    expect(values[1].widthMm).toBeLessThan(68);
    expect(onClose).toHaveBeenCalled();
  }, 60_000);

  it('asks before it discards photos, and lets go of the worker when it closes', async () => {
    const { onClose, dispose, view } = open();
    toPhotos();
    await addThree();
    fireEvent.click(button('Close photo measuring'));
    const question = screen.getByRole('alertdialog', { name: 'Discard the photos?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Keep working' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(button('Close photo measuring'));
    fireEvent.click(button('Discard and close'));
    expect(onClose).toHaveBeenCalled();
    view.unmount();
    expect(dispose).toHaveBeenCalled();
  }, 60_000);

  it('closes at once when no photo has been added', () => {
    const { onClose } = open();
    fireEvent.click(button('Close photo measuring'));
    expect(onClose).toHaveBeenCalled();
  });
});
