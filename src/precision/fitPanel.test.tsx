import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Matrix4 } from 'three';
import type { GeometryKernel } from '../kernel/client';
import { libraryPartDocument } from '../library/part';
import { extruded } from '../test/drawingParts';
import { insertFromDialog } from '../test/placing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import { saveDocument } from './documentFile';
import { newAssembly, newPart, referenceTo, type PartDocument } from './documents';
import { addSnapMate } from './mates';
import { putModifier } from './partAuthoring';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';

const spies = vi.hoisted(() => ({ setFit: vi.fn(), frameRegion: vi.fn(), saved: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  setFit = spies.setFit;
  frameRegion = spies.frameRegion;
  setSelected() {} setJoint() {} setCenterOfMass() {} setGraspPoint() {} setResult() {} setStudyMarks() {} setPoses() {} setGhosts() {} setWiring() {} setParts() {} setPicking() {}
  setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; } setPinning() {} setPin() {} setView() {} setDimensions() {} setSketch() {} setSketchLabels() {} setRevolve() {} setGlyphs() {} setRelations() {} setFilter() {} setExploded() {}
  fit() {} reveal() {} uncover() {} dispose() {}
  pin() { return () => {}; }
} }));
vi.mock('../print/saveFile', () => ({
  saveFile: async (name: string, bytes: Uint8Array) => { spies.saved(name, new TextDecoder().decode(bytes.slice(0, 40))); return `Downloaded ${name}`; },
}));

const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
// A command may carry a count, as Checks does.
const command = (name: string) => fireEvent.click(commands().getByRole('button', { name: new RegExp(`^${name}\\b`) }));
const choose = (label: string, option: string) => {
  const select = screen.getByRole('combobox', { name: label });
  fireEvent.change(select, { target: { value: within(select).getByRole<HTMLOptionElement>('option', { name: option }).value } });
};
const panel = () => screen.getByRole('region', { name: 'Assembly fit' });

const bar = (name: string): PartDocument => {
  const part = newPart(name), id = `${name}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [100, 20, 10] }, metadata: {} }];
  part.body = { id: `${name}-body`, featureId: id, color: '#356caa' };
  part.material = { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' };
  return part;
};

async function assembly() {
  const memory = memoryProject(), documents = new SavedDocuments(memory.directory);
  for (const name of ['Base', 'Link']) await documents.save(saveDocument(bar(name)), null);
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} createKernel={inProcessKernel} />);
  await screen.findByRole('button', { name: /^Switch project/ });
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  command('New assembly');
  command('Insert component');
  insertFromDialog(/^Base/);
  command('Insert component');
  insertFromDialog(/^Link/, 120);
  fireEvent.click(commands().getByRole('tab', { name: /^Analyze/ }));
}
/** Put Link's middle on Base's middle, so the two bars share the same place. */
function stack() {
  fireEvent.click(commands().getByRole('tab', { name: 'Assembly' }));
  command('Mate');
  choose('Base component', 'Base');
  choose('Base point', 'Center');
  choose('Moving component', 'Link');
  choose('Moving point', 'Center');
  fireEvent.click(screen.getByRole('button', { name: 'Create mate' }));
  fireEvent.click(commands().getByRole('tab', { name: /^Analyze/ }));
}

describe('how the parts of an assembly fit, in the workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('is not checked until asked, passes a clean assembly, and goes out of date as soon as a mate changes', async () => {
    await assembly();
    command('Checks');
    const checks = screen.getByRole('region', { name: 'Checks' });
    expect(within(checks).getByRole('list', { name: 'Checks' })).toHaveTextContent(/Parts fit together\s*Not checked/);

    command('Check fit');
    await waitFor(() => expect(within(panel()).getByRole('list', { name: 'Fit' })).toHaveTextContent(/Parts fit together\s*Pass/));
    expect(within(panel()).getByRole('list', { name: 'Fit' })).toHaveTextContent('2 parts compared');
    // Nothing to mark where nothing is wrong.
    expect(spies.setFit).not.toHaveBeenCalled();

    // A mate that puts Link where Base is changes the assembly, so what was found says nothing now.
    stack();
    command('Checks');
    expect(within(screen.getByRole('region', { name: 'Checks' })).getByRole('list', { name: 'Checks' })).toHaveTextContent(/Parts fit together\s*Out of date/);
    expect(commands().getByRole('button', { name: /^Checks/ })).toHaveAccessibleName(/to fix/);
  });

  it('lists what overlaps with the parts involved, shows it in the assembly, and warns without stopping the export', async () => {
    await assembly();
    stack();
    command('Check fit');
    const list = () => within(panel()).getByRole('list', { name: 'Fit' });
    await waitFor(() => expect(list()).toHaveTextContent(/Base and Link overlap\s*Fail/));
    expect(list()).toHaveTextContent(/share .* of material/);

    // The same row is in the Checks panel, and the ribbon counts it.
    const show = within(panel()).getByRole('button', { name: 'Show me: Base and Link overlap' });
    fireEvent.click(show);
    await waitFor(() => expect(spies.frameRegion).toHaveBeenCalled());
    await waitFor(() => expect(spies.setFit).toHaveBeenCalled());
    const view = spies.setFit.mock.calls.at(-1)![0];
    expect(view.overlaps).toHaveLength(1);
    expect(view.overlaps[0].id).toMatch(/^overlap:/);
    expect(view.focus).toBe(view.overlaps[0].id);
    expect(show).toHaveAttribute('aria-pressed', 'true');

    // The export says what is failing and is still there to press.
    const notes = within(panel()).getByText('Before you send this on').closest('div')!;
    expect(notes).toHaveTextContent(/1 check fails: Base and Link overlap/);
    const save = within(panel()).getByRole('button', { name: /STEP$/ });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(spies.saved).toHaveBeenCalledWith('Assembly 1.step', expect.stringContaining('ISO-10303-21')));
    await waitFor(() => expect(panel()).toHaveTextContent('2 components are in Assembly 1.step.'));
  });

  it('says what has not been checked before the file is made, and makes it anyway', async () => {
    await assembly();
    // Open the panel without running the check: the ribbon runs it, so close and reopen on the Checks row.
    command('Checks');
    fireEvent.click(within(screen.getByRole('region', { name: 'Checks' })).getByRole('button', { name: 'Show me: Parts fit together' }));
    expect(panel()).toBeInTheDocument();
    await waitFor(() => expect(within(panel()).getByRole('list', { name: 'Fit' })).toHaveTextContent(/Parts fit together\s*Not checked/));
    expect(panel()).toHaveTextContent(/have not been made: .*Parts fit together/);
    const save = within(panel()).getByRole('button', { name: /STEP$/ });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(spies.saved).toHaveBeenCalledWith('Assembly 1.step', expect.stringContaining('ISO-10303-21')));
  });

  it('offers to remake a bearing seat in Checks once the part is built that way', async () => {
    const block = extruded('Housing', { rectangle: [40, 40] }, 20);
    const housing = putModifier(block, {
      id: 'pocket', kind: 'bearing-seat', name: 'Bearing seat 1', face: { featureId: block.features.at(-1)!.id, face: 'end' }, seat: 'bore', at: [20, 20], rotating: 'shaft',
      standard: { component: 'bearing', designation: '608' }, metadata: {},
    });
    const bearing = libraryPartDocument('bearing-6000zz');
    const place = (part: PartDocument, id: string, positionMm: [number, number, number], grounded: boolean) =>
      ({ id, name: part.name, reference: referenceTo(part), positionMm, rotationRad: [0, 0, 0] as [number, number, number], grounded, metadata: {} });
    const { assembly: joined } = addSnapMate(
      { ...newAssembly('Seated'), parts: [housing, bearing], instances: [place(housing, 'housing', [0, 0, 0], true), place(bearing, 'bearing', [20, 20, 12], false)] },
      { baseId: 'housing', movingId: 'bearing', kind: 'cylindrical', transform: new Matrix4(), frame: new Matrix4().setPosition(20, 20, 12) },
    );
    const memory = memoryProject();
    await new SavedDocuments(memory.directory).save(saveDocument(joined), null);
    let finishTrial = () => {};
    const held = new Promise<void>(resolve => { finishTrial = resolve; });
    const slowTrial = (): GeometryKernel => {
      const real = inProcessKernel();
      return { ...real, evaluate: async (part, options) => {
        if (part.features.some(feature => feature.kind === 'bearing-seat' && feature.standard.designation === '6000')) await held;
        return real.evaluate(part, options);
      } };
    };
    render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} createKernel={slowTrial} />);
    await screen.findByRole('button', { name: /^Switch project/ });
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
    fireEvent.click(commands().getByRole('button', { name: 'Open…' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Open a document' })).getByRole('button', { name: /^Seated/ }));
    await screen.findByRole('navigation', { name: 'Feature tree' });
    fireEvent.click(commands().getByRole('tab', { name: /^Analyze/ }));
    command('Checks');
    const checks = within(screen.getByRole('region', { name: 'Checks' })), offer = { name: /Housing seat for the 6000 bearing/i };
    await checks.findByText(/Housing has a 608 seat/, undefined, { timeout: 5000 });
    expect(checks.queryByRole('button', offer)).toBeNull();
    // Let the project's library finish loading, so the trial build is all that is left to change.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
    expect(checks.queryByRole('button', offer)).toBeNull();
    await act(async () => finishTrial());
    expect(await checks.findByRole('button', offer, { timeout: 5000 })).toBeEnabled();
  });
});
