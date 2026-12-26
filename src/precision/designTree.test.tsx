import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildBrief } from '../intent/brief';
import { items } from '../library/catalog';
import { insertItem } from '../library/part';
import { memoryProject } from '../test/memoryDirectory';
import { saveDocument } from './documentFile';
import { insertPart, newAssembly, newPart, type AssemblyDocument, type PartDocument } from './documents';

import PrecisionWorkspace from './PrecisionWorkspace';
import { acceptProposals } from './proposals';
import { SavedDocuments } from './savedDocuments';
import { acceptableIds, proposeSystemTree } from './systemTree';

vi.mock('./SceneController', () => ({ SceneController: class {
  setSelected() {} setJoint() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; } setPinning() {} setPin() {} setCenterOfMass() {} setGraspPoint() {} setResult() {} setStudyMarks() {} setPoses() {} setGhosts() {} setWiring() {} setParts() {} setPicking() {}
  setView() {} setDimensions() {} setSketch() {} setSketchLabels() {} setRevolve() {} setGlyphs() {} setRelations() {} setFilter() {} setExploded() {} fit() {} reveal() {} uncover() {} dispose() {}
  pin() { return () => {}; }
} }));

const heading = () => screen.getByRole('heading', { name: 'Design tree' });
const tabs = () => screen.queryByRole('tablist', { name: 'Design tree views' });
const tree = () => within(screen.getByRole('navigation', { name: 'Feature tree' }));

/** A part with one sketch and an extrusion, so it has features of its own to list. */
const bracket = (): PartDocument => {
  const part = newPart('Bracket');
  part.features = [
    { id: 'sketch', kind: 'sketch', name: 'Sketch 1', planeId: part.datumPlanes[0].id, points: [[0, 0], [40, 0], [40, 20], [0, 20]].map((uv, i) => ({ id: `p${i}`, uv: uv as [number, number] })),
      entities: [0, 1, 2, 3].map(i => ({ id: `e${i}`, kind: 'line' as const, start: `p${i}`, end: `p${(i + 1) % 4}` })), constraints: [], dimensions: [], metadata: {} },
    { id: 'extrude', kind: 'extrude', name: 'Extrusion 1', sketchId: 'sketch', depthMm: 12, metadata: {} },
  ];
  part.body = { id: 'body', featureId: 'extrude', color: '#356caa' };
  return part;
};

const screw = items.find(item => item.category === 'screw')!;

/** An assembly with a custom part, a screw and a nut, saved in a project. */
function fastened(): AssemblyDocument {
  let assembly = insertPart(newAssembly('Bracketed'), bracket());
  assembly = insertItem(assembly, screw.itemId);
  assembly = insertItem(assembly, items.find(item => item.category === 'nut')!.itemId);
  return assembly;
}

async function open(document: AssemblyDocument) {
  const memory = memoryProject(), documents = new SavedDocuments(memory.directory);
  await documents.save(saveDocument(document), null);
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
  await screen.findByRole('button', { name: /^Switch project/ });
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name: 'Open…' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Open a document' })).getByRole('button', { name: new RegExp(`^${document.name}`) }));
  await screen.findByRole('navigation', { name: 'Feature tree' });
}

describe('the design tree', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('names the open documents "Open", apart from the tree', async () => {
    await open(fastened());
    const strip = screen.getByRole('navigation', { name: 'Open documents' });
    expect(strip).toHaveTextContent('Open');
    expect(strip).not.toContainElement(heading());
  });

  it('lists an assembly’s components, fasteners and mates under one heading, with no tabs to pick between', async () => {
    await open(fastened());
    expect(heading()).toBeVisible();
    // Without a plan or requirements there is only the tree.
    expect(tabs()).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Components' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Fasteners' })).toBeVisible();
    expect(tree().getByRole('list', { name: 'Components' })).toHaveTextContent('Bracket');
    expect(tree().getByRole('list', { name: 'Components' })).not.toHaveTextContent(screw.name);
    expect(tree().getByRole('list', { name: 'Fasteners' })).toHaveTextContent(screw.name);
    expect(tree().getByRole('list', { name: 'Fasteners' })).toHaveTextContent(/hex nut/i);
    expect(screen.getByRole('heading', { name: 'Mates' })).toBeVisible();
  });

  it('opens a component to its features with Right and closes it with Left, and lists none for a bought part', async () => {
    await open(fastened());
    const row = tree().getByRole('button', { name: /^Bracket/ });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(tree().queryByRole('list', { name: 'Features of Bracket' })).not.toBeInTheDocument();
    row.focus();
    fireEvent.keyDown(row, { key: 'ArrowRight' });
    expect(row).toHaveAttribute('aria-expanded', 'true');
    const features = tree().getByRole('list', { name: 'Features of Bracket' });
    expect(features).toHaveTextContent('Sketch 1');
    expect(features).toHaveTextContent('Extrusion 1');
    fireEvent.keyDown(row, { key: 'ArrowLeft' });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(tree().queryByRole('list', { name: 'Features of Bracket' })).not.toBeInTheDocument();
    // A bought screw has nothing of the user's to open.
    expect(tree().getByRole('button', { name: new RegExp(`^${screw.name}`) })).not.toHaveAttribute('aria-expanded');
  });

  describe('with a plan', () => {
    const designed = () => {
      const brief = buildBrief({ statement: 'A pick and place arm', domain: { id: 'arm', chosen: true }, kind: { id: 'industrial', chosen: true }, entries: {} });
      const proposed = proposeSystemTree({ ...newAssembly('Planned'), brief });
      return acceptProposals(proposed, acceptableIds(proposed));
    };

    it('shows one tab at a time, so the plan cannot push the components out of sight', async () => {
      await open(designed());
      expect(heading()).toBeVisible();
      const strip = tabs()!;
      const names = within(strip).getAllByRole('tab').map(tab => tab.textContent);
      expect(names.slice(0, 2)).toEqual(['Tree', 'Plan']);
      // The tree is where it opens, and the plan is not in the way.
      expect(within(strip).getByRole('tab', { name: 'Tree' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('heading', { name: 'Components' })).toBeVisible();
      expect(screen.queryByRole('tree', { name: 'System tree' })).not.toBeInTheDocument();

      fireEvent.click(within(strip).getByRole('tab', { name: 'Plan' }));
      expect(screen.getByRole('tree', { name: 'System tree' })).toBeVisible();
      expect(screen.queryByRole('heading', { name: 'Components' })).not.toBeInTheDocument();
    });

    it('moves between tabs with the arrow keys, and Home and End', async () => {
      await open(designed());
      const strip = within(tabs()!);
      const tab = (name: string) => strip.getByRole('tab', { name });
      tab('Tree').focus();
      fireEvent.keyDown(tab('Tree'), { key: 'ArrowRight' });
      expect(tab('Plan')).toHaveAttribute('aria-selected', 'true');
      expect(tab('Plan')).toHaveFocus();
      expect(tab('Tree')).toHaveAttribute('tabindex', '-1');
      fireEvent.keyDown(tab('Plan'), { key: 'ArrowLeft' });
      expect(tab('Tree')).toHaveAttribute('aria-selected', 'true');
      fireEvent.keyDown(tab('Tree'), { key: 'End' });
      expect(strip.getAllByRole('tab').at(-1)).toHaveAttribute('aria-selected', 'true');
      fireEvent.keyDown(strip.getAllByRole('tab').at(-1)!, { key: 'Home' });
      expect(tab('Tree')).toHaveAttribute('aria-selected', 'true');
    });

    it('remembers the tab each document was left on', async () => {
      await open(designed());
      fireEvent.click(within(tabs()!).getByRole('tab', { name: 'Plan' }));
      fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name: 'New part' }));
      // A part has no plan, so it is only the tree.
      expect(tabs()).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Features' })).toBeVisible();
      fireEvent.click(within(screen.getByRole('navigation', { name: 'Open documents' })).getByRole('button', { name: /^Planned/ }));
      expect(within(tabs()!).getByRole('tab', { name: 'Plan' })).toHaveAttribute('aria-selected', 'true');
    });
  });
});
