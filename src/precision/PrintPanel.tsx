import { useEffect, useMemo, useRef, useState } from 'react';
import type { PartDocument, PrintSetup } from './documents';
import type { Vec3 } from './model';
import {
  axisDirections, directionText, estimatePrint, hoursText, infillChoices, printFindings, printMaterial, printMaterialProblem,
  printProcesses, printSolid, sameDirection, setPrintSetup, usdText, type PrintFinding,
} from './printing';
import { PrintStrength } from './PrintStrength';
import type { Documents } from './useDocuments';
import type { Modeling } from './useModeling';

/* One part's 3D print: which way up, how fine, what the geometry says about printing
 * it, and roughly what it takes. Ranges and their assumptions, never a price. */

const stateLabels: Record<PrintFinding['state'], string> = { ok: 'OK', warning: 'Check', 'not-needed': 'Not needed' };

export function PrintPanel({ modeling, documents, part, locked, onClose }: {
  modeling: Modeling;
  documents: Documents;
  part: PartDocument;
  /** A sketch is in progress, so the document cannot change. */
  locked: boolean;
  onClose: () => void;
}) {
  const setup = part.manufacturing!, profile = printProcesses[setup.process];
  const panel = useRef<HTMLElement>(null);
  const [problem, setProblem] = useState('');
  // Opened by a button elsewhere, so focus follows it in.
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  const rebuild = modeling.assembling.rebuilt(part);
  const { faces, known } = modeling.facesOf(part);
  // The mesh checks cast thousands of rays, so they run again only when what they read changes.
  const solidKey = JSON.stringify([part.features, setup, part.material?.materialId, rebuild?.revision ?? null]);
  const checked = useMemo(() => {
    const solid = printSolid(part, () => rebuild);
    return 'mesh' in solid ? { solid, findings: printFindings(solid, setup), estimate: estimatePrint(part, solid) }
      : { solid, findings: [], estimate: null };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solidKey stands for the part and its solid.
  }, [solidKey]);
  const { estimate } = checked;
  const material = printMaterial(part);
  const broken = 'problem' in known ? known.problem : '';

  const change = (next: PrintSetup, label: string) => {
    try {
      documents.apply(setPrintSetup(part, next), label);
      setProblem('');
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };

  /** Flat faces that lie along no axis can be put on the bed too. */
  const angled = faces.flatMap(face => {
    if (!face.item.normal) return [];
    const up = face.item.normal.map(value => -value + 0) as unknown as Vec3;
    return axisDirections.some(axis => sameDirection(axis.unit, up)) ? [] : [{ name: `${face.label} on the bed`, unit: up }];
  });
  const ways = [...axisDirections.map(axis => ({ name: `${axis.name} up${axis.name === '+Z' ? ' (as modeled)' : ''}`, unit: axis.unit })), ...angled];
  const way = ways.findIndex(item => sameDirection(item.unit, setup.buildDirection));

  const show = (finding: PrintFinding) => {
    const solid = part.body?.id;
    if (solid) modeling.select({ kind: 'solid', id: solid, element: finding.faces[0] });
  };

  const title = `3D print of ${part.name}`;
  return <section ref={panel} className="precision-queue study-panel print-panel" aria-label={title} tabIndex={-1}>
    <div className="queue-heading">
      <h2>{title}</h2>
      <button type="button" className="panel-close" aria-label="Close print setup" onClick={onClose}>×</button>
    </div>
    <div className="study-body">
      <form className="study-form" aria-label="Print setup" onSubmit={event => event.preventDefault()}>
        <p className="print-process">{profile.name}</p>
        <label>Build direction
          <select name="build-direction" value={way} disabled={locked}
            onChange={event => change({ ...setup, buildDirection: ways[Number(event.target.value)].unit }, 'Turn print')}>
            {way < 0 && <option value={-1}>As set: {directionText(setup.buildDirection)} up</option>}
            {ways.map((item, index) => <option key={item.name} value={index}>{item.name}</option>)}
          </select>
        </label>
        <div className="study-pair">
          <label>Layer height
            <select name="layer-height" value={setup.layerHeightMm} disabled={locked}
              onChange={event => change({ ...setup, layerHeightMm: Number(event.target.value) }, 'Set layer height')}>
              {!profile.layerHeightsMm.includes(setup.layerHeightMm) && <option value={setup.layerHeightMm}>{setup.layerHeightMm} mm</option>}
              {profile.layerHeightsMm.map(value => <option key={value} value={value}>{value} mm</option>)}
            </select>
          </label>
          {setup.process === 'fdm' && <label>Infill
            <select name="infill" value={setup.infillPercent} disabled={locked}
              onChange={event => change({ ...setup, infillPercent: Number(event.target.value) }, 'Set infill')}>
              {!infillChoices.includes(setup.infillPercent) && <option value={setup.infillPercent}>{setup.infillPercent}%</option>}
              {infillChoices.map(value => <option key={value} value={value}>{value}%</option>)}
            </select>
          </label>}
        </div>
      </form>
      {problem && <p className="study-problem" role="alert">{problem}</p>}

      <h3>Printability</h3>
      {'building' in checked.solid ? <p className="study-empty" role="status">{broken || 'Checking the solid…'}</p>
        : 'problem' in checked.solid ? <p className="study-empty">{checked.solid.problem}</p>
          : <>
            {broken && <p className="study-problem">{broken}</p>}
            <ul className="study-records" aria-label="Printability checks">{checked.findings.map(finding =>
              <li key={finding.id} className={finding.state === 'warning' ? 'is-broken' : undefined}>
                <div className="study-record-head">
                  <h4>{finding.title}</h4>
                  <span className={`study-source print-state is-${finding.state}`}>{stateLabels[finding.state]}</span>
                </div>
                <p className="study-binding">{finding.detail}</p>
                {finding.faces.length > 0 && <div className="study-record-actions">
                  <button type="button" aria-label={`Show ${finding.title.toLowerCase()} on the model`} onClick={() => show(finding)}>
                    {finding.faces.length > 1 ? `Show largest of ${finding.faces.length} faces` : 'Show on model'}
                  </button>
                </div>}
              </li>)}
            </ul>
            <p className="study-reason">Sampled from the display mesh against generic limits. A clean result does not promise a good print.</p>
          </>}

      {'mesh' in checked.solid && <section aria-label="Print estimate">
        <h3>Estimate, not a quote</h3>
        {!estimate ? <p className="study-empty">No estimate: it does not fit the printer this way up.</p> : <>
          <dl className="study-facts print-ranges">
            <div><dt>Print time</dt><dd>{hoursText(estimate.hours[0])} to {hoursText(estimate.hours[1])}</dd></div>
            <div><dt>Material and machine</dt><dd>{estimate.usd ? `${usdText(estimate.usd[0])} to ${usdText(estimate.usd[1])}` : 'Unknown'}</dd></div>
          </dl>
          <h4 className="print-assumptions-title">Assumes</h4>
          <ul className="print-assumptions">{estimate.assumptions.map(item => <li key={item}>{item}</li>)}</ul>
        </>}
      </section>}

      <h3>Strength by direction</h3>
      {material ? <PrintStrength material={material} />
        : <p className="study-empty">{printMaterialProblem(part) ?? `Assign a ${profile.shortName} material to see its strength along and across the layers.`}</p>}
    </div>
  </section>;
}
