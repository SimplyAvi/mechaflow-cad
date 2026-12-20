// Taking the three photos with a simulated camera: rendered frames go through the dialog, the real
// OpenCV and the real guidance, as the phone is "moved" from a bad angle to a good one.
/// <reference types="node" />
import { createRequire } from 'node:module';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { unitsFor } from '../../units/units';
import { newReference } from '../reference';
import type { Vision } from './client';
import type { Feed, OpenFeed } from './feed';
import { PAGES } from './layout';
import { PhotoDialog } from './PhotoDialog';
import { FOREARM, render as photograph, shots, type RenderedPhoto, type Shot } from './testScene';
import { findMarkers, poseOf, ready, solveCameras, type OpenCv } from './vision';

let cv: OpenCv;
const [ABOVE, ONE, OTHER] = shots(0.5, 30) as [Shot, Shot, Shot];
const PLAN: Record<string, Shot> = { above: ABOVE, one: ONE, other: OTHER, high: { ...ONE, elevation: 55 }, endOn: { ...ONE, azimuth: -55 } };
const rendered = new Map<string, RenderedPhoto>();
const picture = (name: string): RenderedPhoto => {
  if (!rendered.has(name)) rendered.set(name, photograph(FOREARM, PLAN[name]!, { samples: 1, page: PAGES.a3 }));
  return rendered.get(name)!;
};

/** A camera pointed wherever the test says, with the list a computer with a phone beside it gives. */
function simulatedCamera() {
  const stopped = vi.fn(), opened: (string | undefined)[] = [];
  let showing: RenderedPhoto | null = null, gone = false, slip: string | null = null;
  const open: OpenFeed = async id => {
    opened.push(id);
    gone = false;
    const feed: Feed = {
      cameras: [{ id: 'built-in', label: 'Built-in camera' }, { id: 'phone', label: 'iPhone camera' }],
      cameraId: id ?? 'built-in',
      attach: () => {},
      frame: longest => {
        if (longest === undefined && slip) {
          showing = picture(slip);
          slip = null;
        }
        return showing && { ...showing, data: showing.data.slice() };
      },
      live: () => !gone,
      stop: () => stopped(feed.cameraId),
    };
    return feed;
  };
  return { open, stopped, opened, point: (name: string) => { showing = picture(name); }, unplug: () => { gone = true; },
    /** Moves the phone just as the full-size photo is taken. */
    slipTo: (name: string) => { slip = name; } };
}

beforeAll(async () => {
  ({ cv } = await ready(createRequire(import.meta.url)('@techstark/opencv-js')));
  Object.keys(PLAN).forEach(picture);
}, 60_000);
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  HTMLCanvasElement.prototype.getContext = () => null;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const vision = (): Vision => ({
  find: async photo => findMarkers(cv, photo),
  look: async (photo, barMm) => {
    const markers = findMarkers(cv, photo);
    return { markers, camera: poseOf(cv, { ...photo, markers }, barMm) };
  },
  solve: async (views, barMm) => solveCameras(cv, views, barMm),
  dispose: () => {},
});

function openDialog(open: OpenFeed) {
  const view = render(<PhotoDialog reference={newReference('2026-12-19')} units={unitsFor('metric')} onFill={vi.fn()} onClose={vi.fn()} vision={vision} decode={async file => picture((file as File).name)} camera={open} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  return view;
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const live = () => screen.getByRole('region', { name: /^Photo \d of 3/ });
const says = (text: string) => waitFor(() => expect(within(live()).getByText(text)).toBeVisible());
const slot = (name: string) => screen.getByRole('region', { name });

describe('taking the photos with the camera', () => {
  it('says which way to move, takes each of the three by itself and hands them to the same checks as files', async () => {
    const camera = simulatedCamera();
    openDialog(camera.open);
    expect(camera.opened).toEqual([]);
    camera.point('endOn');
    fireEvent.click(button('Start the camera'));

    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 1 of 3: From above' })).toBeVisible());
    await says('Move over the arm');
    expect(screen.getByTestId('sheet-outline')).toBeInTheDocument();
    expect(within(live()).getByText(/of 10 squares read/)).toBeVisible();
    camera.point('above');
    await says('Hold still');

    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 2 of 3: From one side' })).toBeVisible());
    expect(within(live()).getByText('Photo “From above” taken')).toBeVisible();
    await says('Lower the phone');
    camera.point('high');
    await says('Lower the phone');
    camera.point('endOn');
    await says('Move toward the wrist');
    camera.point('one');
    await says('Hold still');

    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 3 of 3: From the other side' })).toBeVisible());
    // Still on the first side: it is not taken twice from there.
    await says('Go to the other side');
    camera.point('other');

    // All three taken: the camera is let go, and the photos are where chosen files would be.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled());
    expect(camera.stopped).toHaveBeenCalledWith('built-in');
    for (const name of ['From above', 'From one side', 'From the other side']) expect(slot(name)).toHaveTextContent(/of 10 squares read/);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(button('Next'));
    expect(screen.getByRole('group', { name: /From above, with its marks/ })).toBeVisible();

    // The arm moved, say: nothing is refused by itself, so the whole set can be taken again.
    fireEvent.click(button('Back'));
    fireEvent.click(button('Retake all three with the camera'));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 1 of 3: From above' })).toBeVisible());
    expect(within(live()).getAllByRole('listitem').map(item => item.dataset.state)).toEqual(['now', 'next', 'next']);
    expect(button('Next')).toBeDisabled();
  }, 60_000);

  it('does not keep a photo in which the phone had moved, however still it was before', async () => {
    const camera = simulatedCamera();
    openDialog(camera.open);
    camera.point('above');
    camera.slipTo('endOn');
    fireEvent.click(button('Start the camera'));
    await says('Hold still');
    await says('Move over the arm');
    expect(screen.getByRole('region', { name: 'Photo 1 of 3: From above' })).toBeVisible();
    camera.point('above');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 2 of 3: From one side' })).toBeVisible());
  }, 60_000);

  it('goes back to choosing files, and then takes only the photos still missing', async () => {
    const camera = simulatedCamera();
    openDialog(camera.open);
    camera.point('above');
    fireEvent.click(button('Start the camera'));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 2 of 3: From one side' })).toBeVisible());
    fireEvent.click(button('Upload photos instead'));
    expect(camera.stopped).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Photo from one side')).toBeInTheDocument();
    expect(slot('From above')).toHaveTextContent(/of 10 squares read/);

    fireEvent.click(button('Retake with the camera'));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 2 of 3: From one side' })).toBeVisible());
    // Closing the step lets the camera go.
    fireEvent.click(button('Back'));
    expect(camera.stopped).toHaveBeenCalledTimes(2);
  }, 60_000);

  it('keeps the photos when the camera is changed, and warns that they are not from one', async () => {
    const camera = simulatedCamera();
    openDialog(camera.open);
    camera.point('above');
    fireEvent.click(button('Start the camera'));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 2 of 3: From one side' })).toBeVisible());
    fireEvent.change(screen.getByRole('combobox', { name: 'Camera' }), { target: { value: 'phone' } });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Camera' })).toHaveValue('phone'));
    camera.point('one');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 3 of 3: From the other side' })).toBeVisible());
    camera.point('other');
    expect(await screen.findByRole('alert')).toHaveTextContent('Take all three with the same camera');
    for (const name of ['From above', 'From one side', 'From the other side']) expect(slot(name)).toHaveTextContent(/of 10 squares read/);
    expect(camera.opened).toEqual([undefined, 'phone']);
    await waitFor(() => expect(button('Retake all three with the camera')).toBeEnabled());
  }, 60_000);

  it('warns when files and camera photos are mixed, whichever came first', async () => {
    const camera = simulatedCamera();
    openDialog(camera.open);
    const addFile = (name: string, file: string) => fireEvent.change(screen.getByLabelText(`Photo ${name}`), { target: { files: [new File([''], file)] } });
    const region = (name: string) => within(slot(name)).findByText(/of 10 squares read/);
    addFile('from above', 'above');
    await region('From above');
    expect(screen.queryByRole('alert')).toBeNull();
    camera.point('one');
    fireEvent.click(button('Retake with the camera'));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 3 of 3: From the other side' })).toBeVisible());
    camera.point('other');
    expect(await screen.findByRole('alert')).toHaveTextContent('both files and the camera');
    expect(slot('From above')).toHaveTextContent(/of 10 squares read/);

    camera.point('above');
    fireEvent.click(await screen.findByRole('button', { name: 'Retake all three with the camera' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 2 of 3: From one side' })).toBeVisible());
    camera.point('one');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Photo 3 of 3: From the other side' })).toBeVisible());
    camera.point('other');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();

    addFile('from one side', 'one');
    expect(await screen.findByRole('alert')).toHaveTextContent('both files and the camera');
  }, 60_000);

  it('takes only a refused photo again, but all three once they are not from one camera', async () => {
    const camera = simulatedCamera();
    openDialog(camera.open);
    const addFile = (name: string, file: string) => fireEvent.change(screen.getByLabelText(`Photo ${name}`), { target: { files: [new File([''], file)] } });
    addFile('from above', 'above');
    addFile('from one side', 'high');
    addFile('from the other side', 'other');
    expect(await within(slot('From one side')).findByText(/too steeply down/)).toBeVisible();
    camera.point('one');
    fireEvent.click(button('Retake with the camera'));
    expect(within(live()).getAllByRole('listitem').map(item => item.dataset.state)).toEqual(['done', 'now', 'done']);
    expect(await screen.findByRole('alert')).toHaveTextContent('Take all three with the same camera');

    addFile('from the other side', 'high');
    expect(await within(slot('From the other side')).findByText(/too steeply down/)).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Take all three with the same camera');
    fireEvent.click(button('Retake all three with the camera'));
    expect(within(live()).getAllByRole('listitem').map(item => item.dataset.state)).toEqual(['now', 'next', 'next']);
  }, 60_000);

  it('says why the camera cannot be used, offers it again, and keeps files on offer', async () => {
    const camera = simulatedCamera();
    let refused = true;
    openDialog(async id => {
      if (refused) throw Error('The camera is blocked. Allow MechaFlow to use it in the browser’s or the computer’s settings, then try again.');
      return camera.open(id);
    });
    camera.point('endOn');
    fireEvent.click(button('Start the camera'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The camera is blocked.');
    expect(button('Upload photos instead')).toBeEnabled();
    refused = false;
    fireEvent.click(button('Try the camera again'));
    await says('Move over the arm');
    camera.unplug();
    expect(await screen.findByRole('alert')).toHaveTextContent('The camera stopped.');
  }, 60_000);

  it('stops a camera that opens after it is no longer wanted', async () => {
    const camera = simulatedCamera();
    let give = () => {};
    openDialog(id => new Promise(resolve => { give = () => void camera.open(id).then(resolve); }));
    fireEvent.click(button('Start the camera'));
    fireEvent.click(button('Upload photos instead'));
    give();
    await waitFor(() => expect(camera.stopped).toHaveBeenCalled());
  });
});
