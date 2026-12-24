/* Whether the shell wall of the cuff in the table holds the arm's lift, and the thinnest wall that does. */
import { useId, useMemo, useState } from 'react';
import type { MeasuredReference } from '../precision/documents';
import type { Units } from '../units/units';
import { CUFF_LEAST_WALL_MM, type CuffSettings } from './cuff';
import { cuffLoadNames, judgeCuffShell, lightestShellWall, type CuffLoadCase, type CuffWallSearch } from './cuffStrength';

export function CuffShellStrength({ reference, settings, safetyFactor, statureM, shellKg, units, locked, onUseWall }: {
  reference: MeasuredReference; settings: CuffSettings; safetyFactor: number; /** The standing height the arm's lengths are shares of, m, but for a forearm or hand length the measurement holds; the default adult's where absent. */ statureM?: number;
  /** What the shell weighs now, kg, once it is built and while the numbers are the ones it was built with. */
  shellKg: number | null; units: Units; locked: boolean; onUseWall: (wallMm: number) => void;
}) {
  const id = useId();
  const [loadCase, setLoadCase] = useState<CuffLoadCase>('arm');
  const [searched, setSearched] = useState<{ key: string; found: CuffWallSearch } | null>(null);
  const key = JSON.stringify([reference, settings, loadCase, safetyFactor, statureM]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by everything it reads, as text.
  const judged = useMemo(() => judgeCuffShell(reference, settings, loadCase, safetyFactor, statureM), [key]);
  // A search answers only for the numbers it was made with.
  const found = searched?.key === key ? searched.found : null;
  const saved = found?.ok && shellKg !== null ? shellKg * (1 - found.massRatio) : null;
  return <section className="measure-strength" aria-labelledby={`${id}-title`}>
    <h4 id={`${id}-title`}>Shell strength</h4>
    <label>The cuff holds
      <select value={loadCase} disabled={locked} onChange={event => setLoadCase(event.target.value as CuffLoadCase)}>
        {(Object.keys(cuffLoadNames) as CuffLoadCase[]).map(name => <option key={name} value={name}>{cuffLoadNames[name]}</option>)}
      </select>
    </label>
    <p className={`measure-note${judged.state === 'fail' ? ' measure-problem' : ''}`} role="status">
      <strong>{judged.state === 'pass' ? 'Holds. ' : judged.state === 'fail' ? 'Too thin. ' : 'Not checked. '}</strong>{judged.why}
    </p>
    <div className="measure-actions">
      <button type="button" disabled={locked || (judged.state === 'not-checked' && !judged.figures)} onClick={() => setSearched({ key, found: lightestShellWall(reference, settings, loadCase, safetyFactor, statureM) })}>Lightest wall</button>
      {found?.ok && found.wallMm !== settings.wallMm && <button type="button" className="is-primary" disabled={locked} onClick={() => onUseWall(found.wallMm)}>Use {units.text('length', found.wallMm)}</button>}
    </div>
    {found && <p className={`measure-note${found.ok ? '' : ' measure-problem'}`} role="status">
      {found.ok
        ? <>Thinnest wall that holds: <strong>{units.text('length', found.wallMm)}</strong>, against {units.text('length', found.wasMm)} now
          {saved !== null && found.massRatio < 1 ? <>: saves about <strong>{units.text('mass', saved)}</strong> of the shell&rsquo;s {units.text('mass', shellKg!)}.</>
            : found.massRatio < 1 ? <>: about {Math.round((1 - found.massRatio) * 100)}% less shell.</>
              : found.massRatio > 1 ? <>: the wall now is too thin, and this one weighs about {Math.round((found.massRatio - 1) * 100)}% more.</> : '.'}
          {found.wallMm <= CUFF_LEAST_WALL_MM && ' That is the least wall a cuff is made with, so strength is not what limits it.'}</>
        : found.why}
    </p>}
    <details className="layout-working">
      <summary>How this was worked out</summary>
      <ul>{judged.steps.map(step => <li key={step}>{step}</li>)}</ul>
    </details>
  </section>;
}
