import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import { loadSketchSolver } from './sketchSolver';

vi.mock('./SceneController', () => ({ SceneController: class {
  setGhosts() {}
  setWiring() {} setParts() {} setPicking() {} setPoses() {} setJoint() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; } setPinning() {} setPin() {} setCenterOfMass() {} setGraspPoint() {} setResult() {} setStudyMarks() {}
  reveal() {} setView() {} setSelected() {} setDimensions() {} setSketch() {} setSketchLabels() {} setRevolve() {} setGlyphs() {} setRelations() {}
  setFilter() {} fit() {} setExploded() {} dispose() {}
  pin() { return () => {}; }
} }));

const command = (name: string) => fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name }));
const press = (name: string, inside: string) => fireEvent.click(within(screen.getByRole('region', { name: inside })).getByRole('button', { name }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const weight = () => within(screen.getByRole('group', { name: /^Weight$/ }));

/** A 100 × 80 × 8 mm plate of PETG, which is 81.28 g solid. */
async function plate() {
  render(<PrecisionWorkspace openWorkspace={async () => memoryProject().workspace} createKernel={inProcessKernel} />);
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  command('New part');
  command('New sketch');
  press('XY', 'Sketch');
  for (const [u, v] of [[0, 0], [100, 0], [100, 80], [0, 80]]) {
    if (!screen.queryByLabelText('Point U (mm)')) fireEvent.click(screen.getByRole('button', { name: 'Enter coordinates' }));
    fill('Point U (mm)', String(u));
    fill('Point V (mm)', String(v));
    press('Add point', 'Sketch');
  }
  press('Close profile', 'Sketch');
  command('Finish sketch');
  command('Extrude');
  fill('Extrusion depth (mm)', '8');
  press('Create extrusion', 'Feature');
}

describe('a part’s weight in its left panel', () => {
  beforeAll(async () => { await loadSketchSolver(); });
  beforeEach(() => { HTMLDialogElement.prototype.showModal = function () { this.open = true; }; HTMLDialogElement.prototype.close = function () { this.open = false; }; });

  it('is unknown without a material, solid once it has one, and a printed estimate with the solid figure beside it once it is FDM printed', async () => {
    await plate();
    expect(weight().getByText(/Unknown/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Material' }), { target: { value: 'mat-petg-generic' } });
    expect(weight().getByText('Solid')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Weight' })).toHaveTextContent(/81\.28 g/);
    expect(weight().getByText('Counted solid until you say how it is made.')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: 'Manufacturing process' }), { target: { value: 'fdm' } });
    const group = screen.getByRole('group', { name: 'Weight' });
    expect(group).toHaveTextContent('Printed estimate');
    expect(group).toHaveTextContent(/39\.\d+ g/);
    expect(group).toHaveTextContent('81.28 g if solid');
    expect(group).toHaveTextContent('20% infill inside a 1.2 mm shell');
  });

  it('keeps a mass you measured, labelled, in place of the estimate, and reads it in the project’s units', async () => {
    await plate();
    fireEvent.change(screen.getByRole('combobox', { name: 'Material' }), { target: { value: 'mat-petg-generic' } });
    const field = screen.getByRole('textbox', { name: 'Measured weight (g)' });
    fireEvent.change(field, { target: { value: '83' } });
    fireEvent.blur(field);
    const group = await screen.findByRole('group', { name: 'Weight' });
    await waitFor(() => expect(group).toHaveTextContent(/83 g\s*Measured/));
    expect(group).toHaveTextContent(/calculates 81\.28 g \(solid\)/);

    // A number that is not a mass says so and changes nothing.
    fireEvent.change(screen.getByRole('textbox', { name: 'Measured weight (g)' }), { target: { value: 'heavy' } });
    fireEvent.blur(screen.getByRole('textbox', { name: 'Measured weight (g)' }));
    expect(within(group).getByRole('alert')).toBeInTheDocument();
    expect(group).toHaveTextContent(/83 g\s*Measured/);

    // Emptied, it goes back to the calculation.
    fireEvent.change(screen.getByRole('textbox', { name: 'Measured weight (g)' }), { target: { value: '' } });
    fireEvent.blur(screen.getByRole('textbox', { name: 'Measured weight (g)' }));
    await waitFor(() => expect(screen.getByRole('group', { name: 'Weight' })).not.toHaveTextContent(/g\s*Measured/));
    expect(screen.getByRole('group', { name: 'Weight' })).toHaveTextContent(/81\.28 g/);
  });
});
