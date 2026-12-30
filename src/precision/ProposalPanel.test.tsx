/* The Proposals panel, without a workspace: a proposal's values as they are shown and typed in each unit system. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ASSIST_DEFAULTS } from '../measure/hand/assist';
import { proposeHandAssist } from '../measure/hand/parts';
import { fitCuff } from '../measure/hand/standard';
import { arm, assemblyFor } from '../measure/hand/standardTestSupport';
import { UnitsProvider } from '../units/UnitsContext';
import type { UnitSystem } from '../units/units';
import type { AssemblyDocument, CadDocument, ProposalParameter } from './documents';
import { ProposalPanel } from './ProposalPanel';
import { proposalsOf } from './proposals';
import type { Documents } from './useDocuments';
import type { Projects } from '../workspace/useWorkspace';

afterEach(cleanup);

/** The large simulated hand with its cuff fitted along the palm side and its hand assist proposed at the starting figures. */
const proposed: AssemblyDocument = proposeHandAssist(fitCuff(assemblyFor(arm('arm-24'))), ASSIST_DEFAULTS);
/** The same design as a file saved before 2.54 keeps it: the stiffness and grip have no unit of their own and their
 * labels name N·m and N. */
const savedBefore: AssemblyDocument = {
  ...proposed,
  proposals: proposed.proposals.map(proposal => proposal.title !== 'Finger rings' ? proposal : {
    ...proposal,
    source: {
      ...proposal.source,
      parameters: proposal.source.parameters.map(parameter => ({
        'hand.stiffness': { ...parameter, label: 'Finger stiffness at each knuckle, N·m', unit: null },
        'hand.grip': { ...parameter, label: 'Wearer’s grip at a middle ring, N', unit: null },
      } as Record<string, ProposalParameter>)[parameter.name] ?? parameter),
    },
  }),
};

/** The panel on a design, in a unit system that can be switched, keeping each document an edit makes. */
function panel(start: UnitSystem, from: CadDocument = proposed) {
  let document: CadDocument = from;
  let system = start;
  const documents = {
    get active() { return { file: { document } }; },
    apply: (next: CadDocument) => { document = next; rerender(view()); },
    revise: () => {}, savedDocuments: [], tabs: [],
  } as unknown as Documents;
  const projects = { active: undefined, charters: {} } as unknown as Projects;
  const view = () => <UnitsProvider system={system}>
    <ProposalPanel documents={documents} projects={projects} charterAsked={false} onCharterAsked={() => {}} units={system === 'us' ? 'in' : 'mm'}
      locked={false} preview={false} onPreview={() => {}} onPropose={() => {}} onProposeTree={() => {}} onClose={() => {}} />
  </UnitsProvider>;
  const { rerender } = render(view());
  return {
    /** The rings' values as the document keeps them. */
    kept: (name: string): ProposalParameter => proposalsOf(document).find(item => item.title === 'Finger rings')!.source.parameters.find(item => item.name === name)!,
    switchTo: (next: UnitSystem) => { system = next; rerender(view()); },
  };
}
const rings = () => screen.getByRole('article', { name: 'Finger rings' });
/** A value as the rings' Values list shows it, without where it came from. */
const value = (term: string) => within(rings()).getByText(term, { selector: 'dt' }).nextElementSibling!.firstChild!.textContent;
const field = (label: string) => within(rings()).getByRole('textbox', { name: label });
const update = () => fireEvent.click(within(rings()).getByRole('button', { name: 'Update proposal' }));
const edit = () => fireEvent.click(within(rings()).getByRole('button', { name: 'Edit' }));

describe('the hand assist proposal in the Proposals panel', () => {
  // Asked: in a US customary project the hand assist proposal's values and its edit form show and take the finger
  // stiffness in lbf·in and the grip in lbf, keeping newtons. Worked out from the starting figures: 0.03 N·m is 0.265522
  // lbf·in, 3 N is 0.674427 lbf, 1 lbf is 4.44822161526 N to twelve figures, and the limits of 0.001 to 1 N·m are 0.00885
  // to 8.85 lbf·in.
  it('shows and takes the stiffness in lbf·in and the grip in lbf in US customary, keeping newtons', () => {
    const { kept } = panel('us');
    expect(value('Finger stiffness at each knuckle')).toBe('0.265522 lbf·in');
    expect(value('Wearer’s grip at a middle ring')).toBe('0.674427 lbf');

    edit();
    expect(field('Finger stiffness at each knuckle (lbf·in)')).toHaveValue('0.265522');
    fireEvent.change(field('Wearer’s grip at a middle ring (lbf)'), { target: { value: '1' } });
    update();
    expect(value('Wearer’s grip at a middle ring')).toBe('1 lbf');
    expect(kept('hand.grip')).toMatchObject({ value: 4.44822161526, unit: 'N' });
    // A field left as it was shown keeps the number stored, not the six figures shown.
    expect(kept('hand.stiffness')).toMatchObject({ value: 0.03, unit: 'N·m' });

    edit();
    fireEvent.change(field('Finger stiffness at each knuckle (lbf·in)'), { target: { value: '9' } });
    update();
    expect(within(rings()).getByRole('alert')).toHaveTextContent('A finger’s stiffness at its knuckle is 0.00885 to 8.85 lbf·in.');
    // The least stiffness as that sentence shows it is that least, though 0.00885 lbf·in is a little under 0.001 N·m.
    fireEvent.change(field('Finger stiffness at each knuckle (lbf·in)'), { target: { value: '0.00885' } });
    update();
    expect(kept('hand.stiffness')).toMatchObject({ value: 0.001, unit: 'N·m' });
    expect(kept('hand.grip').value).toBe(4.44822161526);
  });

  it('shows and takes them in N·m and N in metric, and a grip typed in lbf is never read as newtons after a switch', () => {
    const { kept, switchTo } = panel('metric');
    expect(value('Finger stiffness at each knuckle')).toBe('0.03 N·m');
    expect(value('Wearer’s grip at a middle ring')).toBe('3 N');

    switchTo('us');
    edit();
    fireEvent.change(field('Wearer’s grip at a middle ring (lbf)'), { target: { value: '1' } });
    fireEvent.change(field('Grasps a day'), { target: { value: '150' } });
    switchTo('metric');
    // The grip typed in lbf is shown again in newtons; a figure without a unit stays as typed.
    expect(field('Wearer’s grip at a middle ring (N)')).toHaveValue('4.44822');
    expect(field('Finger stiffness at each knuckle (N·m)')).toHaveValue('0.03');
    expect(field('Grasps a day')).toHaveValue('150');
    update();
    expect(kept('hand.grip').value).toBe(4.44822161526);
    expect(kept('hand.stiffness').value).toBe(0.03);

    edit();
    fireEvent.change(field('Wearer’s grip at a middle ring (N)'), { target: { value: '60' } });
    update();
    expect(within(rings()).getByRole('alert')).toHaveTextContent('The wearer’s grip at a middle ring is 0.2 to 50 N.');
    fireEvent.change(field('Wearer’s grip at a middle ring (N)'), { target: { value: '4.5' } });
    update();
    expect(value('Wearer’s grip at a middle ring')).toBe('4.5 N');
    expect(kept('hand.grip').value).toBe(4.5);
  });

  // A proposal saved before its values had units is shown as saved, its labels naming N·m and N; edited, it is made again
  // with them. 5 N is 1.12404 lbf.
  it('brings a proposal saved before 2.54 to the project’s units once it is edited', () => {
    const { kept } = panel('us', savedBefore);
    expect(value('Wearer’s grip at a middle ring, N')).toBe('3');
    edit();
    fireEvent.change(field('Wearer’s grip at a middle ring, N'), { target: { value: '5' } });
    update();
    expect(value('Wearer’s grip at a middle ring')).toBe('1.12404 lbf');
    expect(value('Finger stiffness at each knuckle')).toBe('0.265522 lbf·in');
    expect(kept('hand.grip')).toMatchObject({ value: 5, unit: 'N' });
    expect(kept('hand.stiffness')).toMatchObject({ value: 0.03, unit: 'N·m' });
  });
});
