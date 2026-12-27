import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { OcctKernel } from 'occt-wasm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeometryKernel } from '../kernel/client';
import { JOINT } from '../library/fasteners';
import { libraryPartDocument } from '../library/part';
import { pinItemId } from '../library/standards';
import { drilled, extruded } from '../test/drawingParts';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import { saveDocument } from './documentFile';
import { newAssembly, referenceTo } from './documents';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';

vi.mock('./SceneController', () => ({ SceneController: class {
  setFit() {} frameRegion() {} setSelected() {} setJoint() {} setCenterOfMass() {} setGraspPoint() {} setResult() {} setStudyMarks() {} setPoses() {} setGhosts() {} setWiring() {} setParts() {} setPicking() {}
  setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; } setPinning() {} setPin() {} setView() {} setDimensions() {} setSketch() {} setSketchLabels() {} setRevolve() {} setGlyphs() {} setRelations() {} setFilter() {} setExploded() {}
  fit() {} reveal() {} uncover() {} dispose() {}
  pin() { return () => {}; }
} }));

const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const command = (name: string) => fireEvent.click(commands().getByRole('button', { name: new RegExp(`^${name}\\b`) }));
const status = () => screen.getByRole('contentinfo');

let occt: OcctKernel;
beforeAll(async () => { occt = await OcctKernel.init(); });

/** Open a plate with a Ø6 hole `fromEdge` mm from one side and a clevis pin in it, and show the check of that pin. */
async function openPinned(fromEdge: number, createKernel: () => GeometryKernel = inProcessKernel) {
  const plate = drilled(occt, extruded('Plate', { rectangle: [40, 30] }, 5), [[20, fromEdge, 6, null]]);
  const pin = libraryPartDocument(pinItemId({ component: 'pin', type: 'clevis', diameterMm: 6, lengthMm: 20, grade: 'St' }));
  const hole = plate.features.find(feature => feature.kind === 'hole')!;
  const memory = memoryProject(), documents = new SavedDocuments(memory.directory);
  await documents.save(saveDocument({
    ...newAssembly('Pinned'), parts: [plate, pin],
    instances: [
      { id: 'plate', name: 'Plate', reference: referenceTo(plate), positionMm: [0, 0, 0], rotationRad: [0, 0, 0], grounded: true, metadata: {} },
      { id: 'pin', name: 'Hinge pin', reference: referenceTo(pin), positionMm: [20, fromEdge, 5], rotationRad: [0, 0, 0], grounded: false, metadata: { [JOINT]: { hardware: [], holes: [{ instanceId: 'plate', ref: { kind: 'hole', featureId: hole.id } }] } } },
    ],
  }), null);
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} createKernel={createKernel} />);
  await screen.findByRole('button', { name: /^Switch project/ });
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  fireEvent.click(commands().getByRole('button', { name: 'Open…' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Open a document' })).getByRole('button', { name: /^Pinned/ }));
  const tree = await screen.findByRole('navigation', { name: 'Feature tree' });
  fireEvent.click(within(tree).getAllByRole('button', { name: /^Hinge pin/ })[0]);
  command('Standard parts');
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Standard parts' })).getByRole('button', { name: 'Check' }));
  await screen.findByRole('combobox', { name: 'Pin size' });
}
/** The same pin, asked to become a Ø10 one. */
async function askForTen(...plate: Parameters<typeof openPinned>) {
  await openPinned(...plate);
  fireEvent.change(screen.getByRole('combobox', { name: 'Pin size' }), { target: { value: '10' } });
  await waitFor(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Review the change' }));
    expect(status()).not.toHaveTextContent('still being built');
  });
}
const accept = () => screen.queryByRole('button', { name: 'Accept' });

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

describe('a pin size offered by its check', () => {
  it('is offered again when the load goes back to one whose size was already tried', async () => {
    await openPinned(15);
    const load = (newtons: string) => {
      const field = screen.getByRole('textbox', { name: /Shear load/ });
      fireEvent.change(field, { target: { value: newtons } });
      fireEvent.submit(field.closest('form')!);
    };
    const offer = (size: number) => ({ name: new RegExp(`^Review: change the pin to Ø${size} mm`) });
    const offered = (size: number) => screen.findByRole('button', offer(size), { timeout: 5000 });
    // One plane of a St pin at 240 MPa and a safety factor of 2: Ø10 takes 9.4 kN, Ø12 13.6 kN.
    load('8000');
    fireEvent.click(commands().getByRole('tab', { name: /^Analyze/ }));
    command('Checks');
    await offered(10);
    fireEvent.click(commands().getByRole('tab', { name: /^Assembly/ }));
    command('Standard parts');
    load('12000');
    fireEvent.click(commands().getByRole('tab', { name: /^Analyze/ }));
    command('Checks');
    await offered(12);
    command('Undo');
    // At once, since its parts are already built: a later refresh of the library would work the checks out afresh.
    expect(screen.getByRole('button', offer(10))).toBeVisible();
  });
});

describe('a pin size asked for by hand', () => {

  it('is put up for review where the hole keeps its wall', async () => {
    await askForTen(10);
    await waitFor(() => expect(accept()).toBeInTheDocument());
  });

  it('is refused, with nothing to accept, where the hole would break out of the part', async () => {
    await askForTen(4);
    await waitFor(() => expect(status()).toHaveTextContent('A Ø10 mm hole would break out of the side of Plate, so its wall would not go all the way round the pin. Nothing was changed.'));
    expect(accept()).not.toBeInTheDocument();
  });

  it('says the kernel is not running where it stops, rather than that the part does not build', async () => {
    const real = inProcessKernel();
    await askForTen(10, () => ({
      ...real,
      evaluate: async (part, options) => {
        if (part.features.some(feature => feature.kind === 'hole' && feature.diameterMm === 10)) throw Error('The geometry kernel stopped unexpectedly.');
        return real.evaluate(part, options);
      },
    }));
    await waitFor(() => expect(status()).toHaveTextContent('The pin size could not be checked because the geometry kernel is not running. The geometry kernel stopped unexpectedly. Nothing was changed.'));
    expect(status()).not.toHaveTextContent('does not build');
    expect(accept()).not.toBeInTheDocument();
  });
});
