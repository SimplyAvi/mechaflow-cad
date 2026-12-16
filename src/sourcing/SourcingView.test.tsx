// The sourcing view as a user meets it, with imported shapes so no kernel is needed. Every
// shop here is synthetic test data.
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import pack from '../../tests/fixtures/shops/synthetic-shops.json';
import { insertItem } from '../library/part';
import { sharedView } from '../library/view';
import { insertPart, newAssembly, newPart, type CadDocument, type PartDocument } from '../precision/documents';
import { setProcess } from '../precision/printing';
import { readShops } from '../shops/schema';
import { shopStore, sourcingStore } from '../shops/store';
import { memoryProject } from '../test/memoryDirectory';
import { SourcingView } from './SourcingView';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const petg = { materialId: 'mat-petg-generic', name: 'PETG' };
const block = (name: string): PartDocument => setProcess({
  ...newPart(name), material: petg,
  features: [{ id: 'f', kind: 'imported-primitive', name: 'Block', primitive: { kind: 'box', size: [40, 30, 20] }, metadata: {} }],
  body: { id: 'b', featureId: 'f', color: '#5b7c99' },
}, 'fdm');

async function open(documents: CadDocument[], shops = readShops(pack.shops), evaluate?: () => Promise<never>) {
  const memory = memoryProject();
  if (shops.length) await shopStore(memory.directory).change(value => ({ ...value, shops }));
  const user = userEvent.setup();
  const openProject = async () => memory.directory, shared = () => memory.directory;
  const unused = async () => { throw Error('No kernel is needed for an imported shape.'); };
  const onOpenPart = vi.fn(), onClose = vi.fn();
  render(<SourcingView documents={documents} activeId={documents[0]?.id ?? null} openProject={openProject} shared={shared} library={sharedView}
    evaluate={evaluate ?? unused} packetSolid={unused} meshSolid={unused} onOpenPart={onOpenPart} onClose={onClose} today="2026-12-16" />);
  return { memory, user, onOpenPart, onClose };
}
const section = (name: RegExp) => screen.getByRole('region', { name });
const field = (name: string) => screen.getByRole('textbox', { name });

describe('the sourcing view', () => {
  it('says what to do with nothing to source', async () => {
    const { user, onClose } = await open([], []);
    expect(screen.getByText(/Nothing to source yet/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Close sourcing' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('offers the shop directory while there are no shops', async () => {
    const { user } = await open([block('Cover')], []);
    await user.click(await screen.findByRole('button', { name: 'Open shop directory' }));
    expect(screen.getByRole('dialog', { name: 'Shop directory' })).toBeInTheDocument();
  });

  it('ranks shops for a part apart from what is bought, and keeps what is chosen', async () => {
    let design = insertPart(insertPart(newAssembly('Rig'), block('Cover')), block('Lid'));
    design = insertItem(design, 'bearing-608zz', 2);
    const { user, memory } = await open([design]);

    const shops = await screen.findByRole('list', { name: 'Shops for Cover' });
    const first = () => within(shops).getAllByRole('listitem')[0];
    expect(first()).toHaveTextContent(/Synthetic Print Bench.*Can make/);
    expect(first()).toHaveTextContent(/about \$[\d.]+ to \$[\d.]+/);
    expect(first()).toHaveTextContent('Dated 2026-12-01, valid to 2027-03-31');
    expect(section(/standard parts/i)).toHaveTextContent('608ZZ');
    expect(section(/shops for custom parts/i)).not.toHaveTextContent('608ZZ');
    expect(section(/make or buy/i)).toHaveTextContent('$3.48');
    // Parts are matched one at a time, so the whole design's figures arrive with the last one.
    const overview = await screen.findByRole('list', { name: 'Shops ranked for this design' });
    await vi.waitFor(() => expect(overview).toHaveTextContent('Can make 2 of 2 parts'));

    await user.click(within(shops).getByRole('button', { name: /Choose Synthetic Print Bench/ }));
    await user.type(field('Needed within, days'), '30{Enter}');
    await user.type(within(screen.getByRole('article', { name: 'Cover' })).getByRole('textbox', { name: 'Pieces' }), '80{Enter}');
    expect(await within(screen.getByRole('article', { name: 'Cover' })).findByText(/is chosen for this part but cannot make it/)).toBeVisible();
    await expect.poll(async () => sourcingStore(memory.directory).load()).toMatchObject({
      neededWithinDays: 30, parts: [{ quantity: 80, pinnedShopId: 'syn-print' }],
    });
  });

  it('does not count parts for the whole design while one is still being matched', async () => {
    // A hole has to be built by the kernel, which here never answers, so Lid stays unmatched.
    const slow = block('Lid');
    slow.features = [...slow.features, {
      id: 'h', kind: 'hole', name: 'Hole', face: { featureId: 'f', face: 'top' }, at: [0, 0], diameterMm: 4, depthMm: null, metadata: {},
    }];
    const design = insertPart(insertPart(newAssembly('Rig'), block('Cover')), slow);
    await open([design], readShops(pack.shops), () => new Promise(() => {}));

    await screen.findByRole('list', { name: 'Shops for Cover' });
    const overview = screen.getByRole('list', { name: 'Shops ranked for this design' });
    expect(overview).toHaveTextContent('Matching parts…');
    expect(overview).not.toHaveTextContent(/Can make|One order of/);
    expect(within(overview).queryByRole('button', { name: /Quote packet/ })).toBeNull();
  });

  it('refuses a number that is not one, and sends a part without a process back to be set up', async () => {
    const bare = { ...block('Bare'), manufacturing: undefined };
    const { user, onOpenPart } = await open([bare]);
    expect(await screen.findByText('Choose how this part is made first.')).toBeVisible();
    await user.type(field('Pieces'), '1.5{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('A whole number, 1 or more.');
    await user.click(screen.getByRole('button', { name: 'Open part Bare' }));
    expect(onOpenPart).toHaveBeenCalledWith(bare);
  });
});
