// The shop directory as a user meets it. Every shop here is synthetic test data.
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import hardwarePack from '../../tests/fixtures/shops/synthetic-hardware-store.json';
import pack from '../../tests/fixtures/shops/synthetic-shops.json';
import { memoryProject } from '../test/memoryDirectory';
import { OSM_PIN } from '../test/osmFixture';
import { UnitsProvider } from '../units/UnitsContext';
import type { UnitSystem } from '../units/units';
import { readShops } from './schema';
import { ShopDirectoryDialog } from './ShopDirectoryDialog';
import { shopStore } from './store';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function open(shops = readShops(pack.shops), system: UnitSystem = 'metric') {
  const memory = memoryProject();
  const store = shopStore(memory.directory);
  if (shops.length) await store.change(value => ({ ...value, shops }));
  const onClose = vi.fn(), user = userEvent.setup();
  const shared = () => memory.directory;
  render(<UnitsProvider system={system}><ShopDirectoryDialog shared={shared} today="2026-12-16" onClose={onClose} /></UnitsProvider>);
  await screen.findByRole('form', { name: 'Distance' });
  return { memory, store, onClose, user };
}
const list = () => screen.getByRole('list', { name: 'Shops' });
const names = () => within(list()).queryAllByRole('button').map(button => button.querySelector('.shops-name')!.textContent);
const field = (name: string | RegExp) => screen.getByRole('textbox', { name });

describe('the shop directory', () => {
  it('starts empty, saying how to fill it, and keeps a shop that is typed in', async () => {
    const { user, store } = await open([]);
    expect(screen.getByRole('heading', { name: 'No shops yet' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Export JSON' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Add shop' }));
    await user.click(screen.getByRole('button', { name: 'Save shop' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Give the shop a name.');
    await user.type(field('Name'), 'Synthetic Typed Shop (test data)');
    await user.click(screen.getByRole('button', { name: 'Add machine' }));
    const machine = screen.getByRole('group', { name: 'Machine 1' });
    await user.type(within(machine).getByRole('textbox', { name: 'Name' }), 'Printer');
    await user.click(within(machine).getByRole('checkbox', { name: 'Generic PETG printed polymer' }));
    await user.type(within(machine).getByRole('textbox', { name: 'Per machine hour, US$, from' }), '5');
    await user.click(screen.getByRole('button', { name: 'Save shop' }));

    expect(await screen.findByText('Added Synthetic Typed Shop (test data).')).toBeVisible();
    const [saved] = (await store.load()).shops;
    expect(saved).toMatchObject({ provenance: 'user-entered', asOf: '2026-12-16', machines: [{ materialIds: ['mat-petg-generic'], rate: { hourUsd: [5, 5] } }] });
  });

  it('shows distances once the location is set, and narrows the list by them', async () => {
    const { user, store } = await open();
    expect(screen.getByRole('textbox', { name: 'Within' })).toBeDisabled();
    await user.type(field('Your location'), '40.9, -105');
    await user.click(screen.getByRole('button', { name: 'Set' }));
    await vi.waitFor(() => expect(names()[0]).toBe('Synthetic Mill Room (test data)'));
    expect(within(list()).getByRole('button', { name: /Print Bench.*100 km/ })).toBeVisible();

    await user.type(field('Within'), '50');
    expect(names()).toEqual(['Synthetic Mill Room (test data)']);
    expect(screen.getByText(/1 of 3 shops within 50 km\. 1 without a location is hidden/)).toBeVisible();
    expect((await store.load()).location).toMatchObject({ latitudeDeg: 40.9, longitudeDeg: -105 });

    await user.clear(field('Your location'));
    await user.type(field('Your location'), 'Denver');
    await user.click(screen.getByRole('button', { name: 'Set' }));
    expect(screen.getByRole('alert')).toHaveTextContent('latitude and a longitude');
  });

  it('asks before leaving unsaved changes behind', async () => {
    const { user, store, onClose } = await open();
    await user.click(within(list()).getByRole('button', { name: /Mill Room/ }));
    await user.type(field('City or region'), ' east');
    await user.click(within(list()).getByRole('button', { name: /Print Bench/ }));
    const guard = screen.getByRole('alertdialog', { name: 'Unsaved changes' });
    await user.click(within(guard).getByRole('button', { name: 'Keep editing' }));
    expect(field('City or region')).toHaveValue('Mockford (fictional) east');

    await user.click(screen.getByRole('button', { name: 'Close shop directory' }));
    expect(onClose).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await store.load()).shops.find(shop => shop.id === 'syn-mill')!.place).toBe('Mockford (fictional) east');
  });

  it('imports a CSV, asking before it replaces a shop, and refuses a bad file whole', async () => {
    const { user, store } = await open();
    const input = screen.getByLabelText('Shop pack or CSV to import');
    const csv = 'shop_id,shop_name,as_of\nsyn-mill,Synthetic Mill Renamed (test data),2026-12-10\nsyn-new,Synthetic New (test data),2026-12-10\n';
    await user.upload(input, new File([csv], 'shops.csv', { type: 'text/csv' }));
    const guard = await screen.findByRole('alertdialog', { name: 'Replace shops' });
    expect(guard).toHaveTextContent('1 shop you already have: Synthetic Mill Room (test data)');
    await user.click(within(guard).getByRole('button', { name: 'Keep mine, add the rest' }));
    expect(await screen.findByText('Added 1 shop from shops.csv.')).toBeVisible();
    expect((await store.load()).shops.map(shop => shop.name)).toEqual(expect.arrayContaining(['Synthetic Mill Room (test data)', 'Synthetic New (test data)']));

    await user.upload(input, new File(['shop_name\nx'], 'bad.csv', { type: 'text/csv' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('bad.csv was not imported. This CSV has no as_of column.');
    expect((await store.load()).shops).toHaveLength(4);
  });

  it('deletes a shop only after a second press', async () => {
    const { user, store } = await open();
    await user.click(within(list()).getByRole('button', { name: /Unstated/ }));
    await user.click(screen.getByRole('button', { name: 'Delete shop' }));
    await user.click(screen.getByRole('button', { name: 'Delete Synthetic Unstated Works (test data)' }));
    await vi.waitFor(async () => expect((await store.load()).shops).toHaveLength(2));
  });

  it('keeps a hardware store apart from a fabrication shop, with what it supplies and whether it offers pickup', async () => {
    const { user, store } = await open([]);
    await user.click(screen.getByRole('button', { name: 'Add shop' }));
    await user.type(field('Name'), 'Synthetic Typed Counter (test data)');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Kind' }), 'hardware');
    await user.type(field('What it supplies, separated by commas'), 'Fasteners, Bearings');
    await user.type(field('Phone'), '+1 555 0150');
    expect(field('Pickup hours or note')).toBeDisabled();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Can you pick up an order?' }), 'yes');
    await user.type(field('Pickup hours or note'), 'Weekdays 9 to 17');
    await user.click(screen.getByRole('button', { name: 'Save shop' }));
    expect(await screen.findByText('Added Synthetic Typed Counter (test data).')).toBeVisible();
    expect((await store.load()).shops[0]).toMatchObject({ kind: 'hardware', supplies: ['Fasteners', 'Bearings'], pickup: { offered: true, hours: 'Weekdays 9 to 17' } });
    // The saved shop shows how to reach it above the form.
    expect(await screen.findByRole('link', { name: 'Call +1 555 0150' })).toHaveAttribute('href', 'tel:+15550150');
    expect(within(list()).getByRole('button', { name: /Typed Counter.*Hardware store/ })).toBeVisible();
  });

  it('filters the list by kind once there is more than one', async () => {
    const { user } = await open([...readShops(pack.shops), ...readShops(hardwarePack.shops)]);
    expect(names()).toHaveLength(4);
    await user.click(screen.getByRole('radio', { name: 'Hardware stores' }));
    expect(names()).toEqual(['Synthetic Hardware Counter (test data)']);
    await user.click(screen.getByRole('radio', { name: 'Fabrication shops' }));
    expect(names()).toHaveLength(3);
    cleanup();
    await open();
    expect(screen.queryByRole('radio', { name: 'Hardware stores' })).toBeNull();
  });

  it('measures how far in miles under US customary units', async () => {
    const { user } = await open(readShops(pack.shops), 'us');
    await user.type(field('Your location'), '40.9, -105');
    await user.click(screen.getByRole('button', { name: 'Set' }));
    await vi.waitFor(() => expect(names()[0]).toBe('Synthetic Mill Room (test data)'));
    expect(within(list()).getByRole('button', { name: /Print Bench.*62 mi/ })).toBeVisible();
    await user.type(field('Within'), '40');
    expect(names()).toEqual(['Synthetic Mill Room (test data)']);
    expect(screen.getByText(/1 of 3 shops within 40 mi/)).toBeVisible();
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/\bkm\b(?! \(|,)/);
  });
});

describe('a store a lookup found', () => {
  it('is listed as unverified, says where it came from, and can be edited and confirmed by the user', async () => {
    const { user, store } = await open([OSM_PIN]);
    expect(within(list()).getByRole('button')).toHaveTextContent('Unverified, from OpenStreetMap');
    const form = screen.getByRole('form', { name: 'Example Hardware (made up)' });
    expect(form).toHaveTextContent('Found by a lookup.');
    expect(form).toHaveTextContent(/Unverified.*From OpenStreetMap.*fetched 2026-12-17/);
    expect(within(form).getByRole('link', { name: 'Call +1 555-0142' })).toBeVisible();

    // Editing keeps the source and the day it was fetched: it is still not something anyone checked.
    await user.clear(field('Phone'));
    await user.type(field('Phone'), '+1 555-0199');
    await user.click(screen.getByRole('button', { name: 'Save shop' }));
    expect((await store.load()).shops[0]).toMatchObject({ phone: '+1 555-0199', provenance: 'user-entered', source: { confirmedOn: null, fetchedOn: '2026-12-17' } });
    expect(screen.getByRole('form', { name: 'Example Hardware (made up)' })).toHaveTextContent('Found by a lookup, then edited by you.');

    await user.click(screen.getByRole('checkbox', { name: /I confirmed these details myself/ }));
    await user.click(screen.getByRole('button', { name: 'Save shop' }));
    expect((await store.load()).shops[0]!.source).toMatchObject({ confirmedOn: '2026-12-16' });
    expect(within(list()).getByRole('button')).not.toHaveTextContent('Unverified');
    expect(screen.getByRole('form', { name: 'Example Hardware (made up)' })).toHaveTextContent('Confirmed by you 2026-12-16');
  });

  it('is in a shop pack with its source and the licence, and the pack still holds no location', async () => {
    const { user, store } = await open([OSM_PIN]);
    await store.change(value => ({ ...value, location: { latitudeDeg: 40.01512, longitudeDeg: -105.26987, label: '' } }));
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((made: Blob) => { blob = made; return 'blob:test'; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await user.click(screen.getByRole('button', { name: 'Export JSON' }));
    const text = await (blob as unknown as Blob).text();
    expect(text).toContain('© OpenStreetMap contributors');
    expect(text).toContain('"reference": "node/42"');
    expect(text).not.toMatch(/40\.01512|105\.26987/);
  });
});

