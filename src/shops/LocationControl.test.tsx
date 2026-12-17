// "Use my location": asked once, on a click, kept in the workspace folder, never exported.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import pack from '../../tests/fixtures/shops/synthetic-shops.json';
import { memoryProject } from '../test/memoryDirectory';
import { shopPack, shopsCsv } from './exchange';
import { LocationControl } from './LocationControl';
import { readShops } from './schema';
import { SHOP_DIRECTORY, shopStore } from './store';
import { useShops } from './useShops';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true });
  delete (window as { mechaflowProject?: unknown }).mechaflowProject;
});

function Harness({ shared }: { shared: () => import('../precision/projectDirectory').ProjectDirectory }) {
  const shops = useShops(shared);
  return shops.status === 'ready' ? <LocationControl shops={shops} label="Your location" /> : <p>Reading…</p>;
}

type Done = (position: { coords: { latitude: number; longitude: number } }) => void;
type Failed = (error: { code: number }) => void;
function device(answer: (done: Done, failed: Failed, options?: PositionOptions) => void) {
  const getCurrentPosition = vi.fn(answer);
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
  return getCurrentPosition;
}
async function open() {
  const memory = memoryProject();
  await shopStore(memory.directory).change(value => ({ ...value, shops: readShops(pack.shops) }));
  const user = userEvent.setup();
  render(<Harness shared={() => memory.directory} />);
  await screen.findByRole('form', { name: 'Your location' });
  return { memory, user };
}

describe('use my location', () => {
  it('is offered where the browser can ask, asks nothing until it is pressed, and then asks once', async () => {
    const ask = device(done => done({ coords: { latitude: 40.01549, longitude: -105.27051 } }));
    const { user, memory } = await open();
    expect(ask).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Use my location' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Your location' })).toHaveValue('40.015, -105.271'));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('rounded to about 100 m. It is kept in your workspace folder and in no export.');
    // Asked once for a reading, not watched.
    expect(ask.mock.calls[0][2]).toMatchObject({ enableHighAccuracy: false });
    expect((await shopStore(memory.directory).load()).location).toEqual({ latitudeDeg: 40.015, longitudeDeg: -105.271, label: 'This device' });
  });

  it('keeps the point in the workspace folder and out of every export', async () => {
    device(done => done({ coords: { latitude: 12.3456, longitude: 65.4321 } }));
    const { user, memory } = await open();
    await user.click(screen.getByRole('button', { name: 'Use my location' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Your location' })).toHaveValue('12.346, 65.432'));
    const store = shopStore(memory.directory), { shops, location } = await store.load();
    expect(new TextDecoder().decode((await memory.directory.read(SHOP_DIRECTORY))!)).toContain('12.346');
    for (const file of [shopPack(shops), shopsCsv(shops)]) {
      expect(file).not.toContain('12.346');
      expect(file).not.toContain('65.432');
      expect(file).not.toContain('This device');
    }
    expect(location).not.toBeNull();
  });

  it.each([
    [1, /did not share your location/],
    [2, /could not work out where it is/],
    [3, /took too long/],
  ])('says what went wrong when the device answers with code %s, and keeps what was there', async (code, message) => {
    device((_, failed) => failed({ code }));
    const { user, memory } = await open();
    await user.click(screen.getByRole('button', { name: 'Use my location' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Use my location' })).toBeEnabled();
    expect((await shopStore(memory.directory).load()).location).toBeNull();
  });

  it('still takes a typed location', async () => {
    device(() => {});
    const { user, memory } = await open();
    await user.type(screen.getByRole('textbox', { name: 'Your location' }), '40.9, -105');
    await user.click(screen.getByRole('button', { name: 'Set' }));
    await waitFor(async () => expect((await shopStore(memory.directory).load()).location).toMatchObject({ latitudeDeg: 40.9, longitudeDeg: -105 }));
  });

  it('is not offered where the browser cannot ask, and not in the desktop app, which has no way to ask safely', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'Use my location' })).toBeNull();
    expect(screen.getByRole('status')).not.toHaveTextContent('let your device say once');
    cleanup();
    device(() => {});
    (window as unknown as { mechaflowProject: object }).mechaflowProject = {};
    await open();
    expect(screen.queryByRole('button', { name: 'Use my location' })).toBeNull();
  });
});
