/* The selection check of a placed part: the rating it is judged by is the one shown, with where that comes from. */
import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { METRIC } from '../units/units';
import { insertItem, setDemand, setShearPlane } from './part';
import { StandardPartsPanel } from './StandardPartsPanel';
import { sharedView } from './view';

type Props = ComponentProps<typeof StandardPartsPanel>;

function check(assembly: AssemblyDocument) {
  const props = {
    documents: { active: { file: { document: assembly } }, apply: vi.fn(), announce: vi.fn() }, library: { view: sharedView, updates: [], error: '', projectPart: () => undefined },
    open: true, view: 'check', request: 0, ask: null, selectedId: null, locked: false, choosing: null,
    motor: { needs: new Map(), rebuilt: () => null, units: METRIC, safetyFactor: 2 },
    onView: vi.fn(), onSelect: vi.fn(), onClose: vi.fn(), onPlace: vi.fn(), onDragPart: vi.fn(), onChoose: vi.fn(), onBrowse: vi.fn(), onReview: vi.fn(), onChangeScrews: vi.fn(), onChangePins: vi.fn(),
  } as unknown as Props;
  const { unmount } = render(<StandardPartsPanel {...props} />);
  const sources = within(screen.getByText('Rating sources').closest('details')!);
  const shown = { text: sources.getByRole('list').textContent, links: sources.queryAllByRole('link', { hidden: true }).length };
  unmount();
  return shown;
}

describe('the rating sources of a placed pin', () => {
  it('show the strength the designer stated, without the table’s source', () => {
    const bare = insertItem(newAssembly(), 'pin~dowel-hardened~6~20~hardened');
    const assembly = setDemand(bare, bare.instances[0].id, { shearN: 100, safetyFactor: 2 });
    // Ø6 is 28.27 mm²: 25,330 N at the table's 896 MPa, 14,140 N at 500 MPa.
    const listed = check(assembly), stated = check(setShearPlane(assembly, assembly.instances[0].id, { count: null, through: 'shank', strengthMpa: 500 }));
    expect(listed.text).toContain('25,330 N');
    expect(listed.links).toBe(1);
    expect(stated.text).toContain('14,140 N');
    expect(stated.text).toContain('500 MPa shear strength, as you stated it');
    expect(stated.links).toBe(0);
  });
});
