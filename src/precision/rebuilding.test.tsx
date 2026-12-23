/* A component stays in view while the kernel builds its part's new version, and the view says what is being
 * built. Asked for after the hand assist's forearm piece disappeared for the seconds the kernel took to rebuild it. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { drilled, extruded } from '../test/drawingParts';
import { heldKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import { saveDocument } from './documentFile';
import { identity, newAssembly } from './documents';
import type { SolidPart } from './model';
import { insertComponent } from './placeSources';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';
import { loadSketchSolver } from './sketchSolver';

const spies = vi.hoisted(() => ({ setParts: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  setParts = spies.setParts;
  setSelected() {} setJoint() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} aimClient() { return null; }
  setPinning() {} setPin() {} setCenterOfMass() {} setGraspPoint() {} setResult() {} setStudyMarks() {} setPoses() {} setPicking() {} setView() {}
  setDimensions() {} setSketch() {} setSketchLabels() {} setFilter() {} setRevolve() {} setGlyphs() {} setRelations() {} setGhosts() {} setWiring() {} setExploded() {}
  fit() {} reveal() {} uncover() {} dispose() {}
  pin() { return () => {}; }
} }));

let occt: OcctKernel;
beforeAll(async () => { occt = await OcctKernel.init(); await loadSketchSolver(); });

describe('a component whose part is being rebuilt', () => {
  it('keeps its earlier solid in view and names it until the new version is built', async () => {
    // A drilled plate needs the kernel; its revision 2 adds a second hole.
    const first = drilled(occt, extruded('Plate', { rectangle: [80, 30] }, 10), [[20, 15, 6, null]]);
    const second = { ...drilled(occt, first, [[60, 15, 6, null]]), revision: 2, versionId: identity() };
    const { assembly, instanceId } = insertComponent(newAssembly('Frame'), first);
    const memory = memoryProject(), documents = new SavedDocuments(memory.workspace.project('projects/my-project'));
    await documents.save(saveDocument(second), null);
    await documents.save(saveDocument(assembly), null);
    const kernel = heldKernel();
    render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} createKernel={kernel.create} />);
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());

    const plate = () => (spies.setParts.mock.lastCall?.[0] as SolidPart[] | undefined)?.find(part => part.id === instanceId);
    const volume = () => { const { feature } = plate()!; return feature.kind === 'mesh' ? feature.solid.volumeMm3 : null; };
    const hole = Math.PI * 3 ** 2 * 10;
    await waitFor(() => expect(volume()).toBeCloseTo(80 * 30 * 10 - hole, 3));
    const before = plate()!;
    expect(before.rebuilding).toBeUndefined();
    const note = () => screen.queryByText(/^Building the solid…/);
    expect(note()).toBeNull();

    kernel.hold();
    fireEvent.click(await screen.findByRole('button', { name: 'Update to revision 2 for Plate' }));
    // Drawn as it was, where it was, marked so the view never picks it; the note above the view buttons names it.
    await waitFor(() => expect(plate()).toMatchObject({ rebuilding: true, feature: before.feature, position: before.position }));
    expect(note()).toHaveTextContent('Building the solid… Plate');
    expect(note()!.closest('[role="toolbar"]')).toHaveAccessibleName('View');

    await act(async () => kernel.release());
    await waitFor(() => expect(plate()?.rebuilding).toBeUndefined());
    expect(volume()).toBeCloseTo(80 * 30 * 10 - 2 * hole, 3);
    expect(note()).toBeNull();
  });
});
