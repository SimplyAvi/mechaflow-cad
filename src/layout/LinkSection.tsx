/* What a link is made of and whether it holds: a bar or a round tube, its material, the strength of a tube against the
 * load it carries, and the search for the thinnest wall that holds. See docs/layout.md#hollow-links. */
import { useId, useState } from 'react';
import { materialOptions } from '../precision/massProperties';
import type { AssemblyDocument, PartDocument } from '../precision/documents';
import type { Units } from '../units/units';
import { updateStandIn } from './edit';
import { Figure } from './fields';
import type { Link } from './geometry';
import { DEFAULT_LINK_MATERIAL_ID, linkMaterial, MIN_WALL_MM, strengthOf } from './hollow';
import { lightestWall, linkStrength, type WallSearch } from './linkCheck';
import type { LayoutSession } from './useLayout';

/** Materials a link can be made of: those with a density, so it can be weighed. */
const choices = materialOptions.filter(item => item.densityKgM3 > 0 && item.materialId !== 'mat-eva-foam-generic');

export function LinkSection({ item, assembly, session, units, locked, part }: {
  item: Link; assembly: AssemblyDocument; session: LayoutSession; units: Units; locked: boolean; part: PartDocument | undefined;
}) {
  const placed = part !== undefined;
  const id = useId(), { change, loadContext } = session;
  const { hollow } = item.shape, material = linkMaterial(item);
  /** The search last asked for, kept only while the drawing it was made for stands. */
  const [searched, setSearched] = useState<{ for: AssemblyDocument; found: WallSearch } | null>(null);
  const found = searched?.for === assembly ? searched.found : null;
  const strength = hollow ? linkStrength(assembly, item.id, loadContext, units) : null;
  const make = (next: Parameters<typeof updateStandIn>[2], label: string, said: string) => change(current => updateStandIn(current, item.id, next), label, said);
  return <>
    <div className="layout-fields">
      <label className="layout-field" htmlFor={`${id}-section`}>
        <span>Section</span>
        <select id={`${id}-section`} value={hollow ? 'tube' : 'bar'} disabled={locked || placed} onChange={event => {
          if (event.target.value === 'tube') make({ hollow: { outerMm: item.shape.widthMm, wallMm: Math.min(2, item.shape.widthMm / 4) } }, 'Make hollow', `${item.name} is a tube.`);
          else make({ hollow: null }, 'Make solid', `${item.name} is a bar.`);
        }}>
          <option value="bar">Bar</option>
          <option value="tube">Tube</option>
        </select>
      </label>
      {hollow && <>
        <Figure label="Diameter" quantity="length" value={hollow.outerMm} units={units} disabled={locked}
          onApply={value => value !== null && make({ hollow: { outerMm: value, wallMm: Math.min(hollow.wallMm, value / 2) } }, 'Set tube diameter', `Set ${item.name}'s diameter.`)} />
        <Figure label="Wall" quantity="length" value={hollow.wallMm} units={units} disabled={locked}
          onApply={value => value !== null && make({ hollow: { outerMm: hollow.outerMm, wallMm: value } }, 'Set tube wall', `Set ${item.name}'s wall.`)} />
      </>}
    </div>
    {part ? <p className="layout-note">Made of {part.material?.name ?? 'no material yet'}, as set on its part.</p> : <label className="layout-field is-wide" htmlFor={`${id}-material`}>
      <span>Made of</span>
      <select id={`${id}-material`} value={item.materialId ?? ''} disabled={locked}
        onChange={event => make({ materialId: event.target.value || null }, 'Set material', event.target.value ? `${item.name} is ${choices.find(option => option.materialId === event.target.value)?.name}.` : `${item.name} is printed PLA.`)}>
        <option value="">Printed PLA, the default</option>
        {choices.filter(option => option.materialId !== DEFAULT_LINK_MATERIAL_ID).map(option => <option key={option.materialId} value={option.materialId}>
          {option.name}{strengthOf(option) ? '' : ' (no strength figure)'}
        </option>)}
      </select>
    </label>}
    {hollow && strength && <section className="layout-strength" aria-label={`Strength of ${item.name}`}>
      <div className="layout-verdict">
        <span className={`layout-tag ${strength.state === 'pass' ? 'is-pass' : strength.state === 'fail' ? 'is-fail' : ''}`}>
          {strength.state === 'pass' ? 'Holds' : strength.state === 'fail' ? 'Fails' : 'Not checked'}
        </span>
        <p className={strength.state === 'pass' ? undefined : 'is-warning'}>{strength.why}</p>
      </div>
      {strength.fix && <p className="layout-note">{strength.fix}</p>}
      <div className="layout-actions">
        <button type="button" disabled={locked || (strength.state === 'not-checked' && !strength.figures)}
          onClick={() => setSearched({ for: assembly, found: lightestWall(assembly, item.id, loadContext, units) })}>Lightest wall</button>
      </div>
      {found && (found.ok ? <div role="status">
        <p className="layout-note">
          Thinnest wall that holds: <strong>{units.text('length', found.wallMm)}</strong> on this {units.text('length', hollow.outerMm)} tube in {material.name}
          {found.savedKg >= 0 ? <>, {units.text('mass', found.kg)} against {units.text('mass', found.wasKg)} now: saves <strong>{units.text('mass', found.savedKg)}</strong>.</>
            : <>. The wall now, {units.text('length', found.wasMm)}, is too thin: this one weighs {units.text('mass', -found.savedKg)} more.</>}
          {found.wallMm <= MIN_WALL_MM && ' That is the thinnest wall offered, so the load is not what limits it: a wall this thin may also dent or crumple, which is not checked.'}
        </p>
        {(placed || item.massKg !== undefined || item.kgPerMetre !== undefined) && <p className="layout-note">The joints count {placed ? 'its part' : 'the mass given for it'} rather than the tube, so this does not change the machine's weight.</p>}
        {found.wallMm !== hollow.wallMm && <div className="layout-actions">
          <button type="button" className="is-primary" disabled={locked}
            onClick={() => make({ hollow: found.hollow }, 'Use lightest wall', `${item.name}'s wall is ${units.text('length', found.wallMm)}.`)}>Use {units.text('length', found.wallMm)}</button>
        </div>}
      </div> : <p className="layout-note is-warning" role="status">{found.why}</p>)}
      <details className="layout-working">
        <summary>How this was worked out</summary>
        <ul>{strength.steps.map(step => <li key={step}>{step}</li>)}</ul>
      </details>
    </section>}
  </>;
}
