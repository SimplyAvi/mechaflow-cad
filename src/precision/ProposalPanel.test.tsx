/* The Proposals panel, without a workspace: a proposal's values as they are shown and typed in each unit system and
 * display length unit. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { ASSIST_DEFAULTS } from '../measure/hand/assist';
import { proposeHandAssist } from '../measure/hand/parts';
import { fitCuff } from '../measure/hand/standard';
import { arm, assemblyFor } from '../measure/hand/standardTestSupport';
import type { AuthoringUnit } from '../types';
import { UnitsProvider } from '../units/UnitsContext';
import { effectiveLengthUnit, type UnitSystem } from '../units/units';
import type { AssemblyDocument, CadDocument, ProposalParameter } from './documents';
import { ProposalPanel } from './ProposalPanel';
import { proposalsOf, proposeDocument } from './proposals';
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

/** The plate the gate's proposal step asks for. */
const plate = () => proposeDocument('mounting-plate', 'A mounting plate 40 x 30 mm with M3 holes, 3 mm thick', 'Plate');

/** The panel on a design, in a unit system and a display length unit that can be switched, as the workspace's status bar
 * switches them, keeping each document an edit makes. */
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
    <ProposalPanel documents={documents} projects={projects} charterAsked={false} onCharterAsked={() => {}} units={effectiveLengthUnit(system, document.units)}
      locked={false} preview={false} onPreview={() => {}} onPropose={() => {}} onProposeTree={() => {}} onClose={() => {}} />
  </UnitsProvider>;
  const { rerender } = render(view());
  return {
    /** A proposal's values as the document keeps them, the rings' unless another is named. */
    kept: (name: string, title = 'Finger rings'): ProposalParameter =>
      proposalsOf(document).find(item => item.title === title)!.source.parameters.find(item => item.name === name)!,
    switchTo: (next: UnitSystem) => { system = next; rerender(view()); },
    /** The document's display length unit, which the Display units list sets. */
    display: (unit: AuthoringUnit) => { document = { ...document, units: unit }; rerender(view()); },
  };
}
/** One proposal's card in the panel. */
const card = (title: string) => {
  const article = () => screen.getByRole('article', { name: title });
  return {
    /** A value as the card's Values list shows it, without where it came from. */
    value: (term: string) => within(article()).getByText(term, { selector: 'dt' }).nextElementSibling!.firstChild!.textContent,
    field: (label: string) => within(article()).getByRole('textbox', { name: label }),
    list: (label: string) => within(article()).getByRole('combobox', { name: label }),
    update: () => fireEvent.click(within(article()).getByRole('button', { name: 'Update proposal' })),
    edit: () => fireEvent.click(within(article()).getByRole('button', { name: 'Edit' })),
    alert: () => within(article()).getByRole('alert'),
  };
};
const { value, field, list, update, edit, alert } = card('Finger rings');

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
    expect(alert()).toHaveTextContent('A finger’s stiffness at its knuckle is 0.00885 to 8.85 lbf·in.');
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
    expect(alert()).toHaveTextContent('The wearer’s grip at a middle ring is 0.2 to 50 N.');
    fireEvent.change(field('Wearer’s grip at a middle ring (N)'), { target: { value: '4.5' } });
    update();
    expect(value('Wearer’s grip at a middle ring')).toBe('4.5 N');
    expect(kept('hand.grip').value).toBe(4.5);
  });

  // Asked: in a US customary project the Spring value and its edit choices name each constant-force spring in lbf, as the
  // Measure arm panel's list does, and the document keeps the same spring. 0.89, 1.78 and 3.56 N are 0.200, 0.400 and
  // 0.800 lbf to three figures; the spring is kept as its label, which names newtons.
  it('names each spring in lbf in US customary and keeps the one picked as the label it is saved under', async () => {
    const user = userEvent.setup();
    const { kept, switchTo } = panel('us');
    edit();
    expect(within(list('Spring')).getAllByRole('option').map(option => option.textContent)).toEqual([
      'Chosen by the design', '0.2 lbf constant-force spring', '0.4 lbf constant-force spring', '0.8 lbf constant-force spring',
    ]);
    await user.selectOptions(list('Spring'), '0.4 lbf constant-force spring');
    // The pick is the same spring in the other system, with the form still open.
    switchTo('metric');
    expect(list('Spring')).toHaveDisplayValue('1.78 N constant-force spring');
    switchTo('us');
    expect(list('Spring')).toHaveDisplayValue('0.4 lbf constant-force spring');
    update();
    expect(value('Spring')).toBe('0.4 lbf constant-force spring');
    expect(kept('hand.spring')).toMatchObject({ value: '1.78 N constant-force spring', unit: null, basis: 'edited' });
    switchTo('metric');
    expect(value('Spring')).toBe('1.78 N constant-force spring');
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

describe('a length in a proposal’s edit form when the units change with the form open', () => {
  const plateCard = card('Mounting plate with M3 holes');

  // Asked: a length typed or prefilled in the edit form is shown again in the new length unit when the display units
  // change with it open, so Update never reads millimetres as centimetres. 4 mm is 0.4 cm and 40 mm is 4 cm.
  it('shows a typed and a prefilled length again in centimetres and takes them as the millimetres they were', () => {
    const { kept, display } = panel('metric', plate());
    plateCard.edit();
    expect(plateCard.field('Thickness (mm)')).toHaveValue('3');
    fireEvent.change(plateCard.field('Thickness (mm)'), { target: { value: '4' } });
    display('cm');
    expect(plateCard.field('Thickness (cm)')).toHaveValue('0.4');
    expect(plateCard.field('Width (cm)')).toHaveValue('4');
    plateCard.update();
    expect(kept('plate.thickness', 'Mounting plate with M3 holes')).toMatchObject({ value: 4, unit: 'mm', basis: 'edited' });
    // The width left as it was shown is no edit.
    expect(kept('plate.width', 'Mounting plate with M3 holes')).toMatchObject({ value: 40, unit: 'mm', basis: 'stated' });
    expect(plateCard.value('Thickness')).toBe('0.4 cm');
  });

  // A length typed before the change is still the length typed where the new unit shows it as the stored one: 3.04 mm
  // and the stored 3 mm are both 0.003 m to four places.
  it('takes a length typed before a change of display units though the new unit shows it as the stored one', () => {
    const { kept, display } = panel('metric', plate());
    plateCard.edit();
    fireEvent.change(plateCard.field('Thickness (mm)'), { target: { value: '3.04' } });
    display('m');
    expect(plateCard.field('Thickness (m)')).toHaveValue('0.003');
    plateCard.update();
    expect(kept('plate.thickness', 'Mounting plate with M3 holes')).toMatchObject({ value: 3.04, basis: 'edited' });
  });

  // Asked as above, for a change of unit system, which moves the length unit from millimetres to inches: 4 mm is 0.15748
  // in, shown to four places as 0.1575, and 0.1575 in would be 4.0005 mm; 40 mm is 1.5748 in.
  it('shows a length again in inches and back in millimetres without moving it, and takes it as typed', () => {
    const { kept, switchTo } = panel('metric', plate());
    plateCard.edit();
    fireEvent.change(plateCard.field('Thickness (mm)'), { target: { value: '4' } });
    switchTo('us');
    expect(plateCard.field('Thickness (in)')).toHaveValue('0.1575');
    expect(plateCard.field('Width (in)')).toHaveValue('1.5748');
    switchTo('metric');
    expect(plateCard.field('Thickness (mm)')).toHaveValue('4');
    expect(plateCard.field('Width (mm)')).toHaveValue('40');
    switchTo('us');
    plateCard.update();
    expect(kept('plate.thickness', 'Mounting plate with M3 holes')).toMatchObject({ value: 4, unit: 'mm', basis: 'edited' });
    expect(kept('plate.width', 'Mounting plate with M3 holes')).toMatchObject({ value: 40, basis: 'stated' });
  });
});
