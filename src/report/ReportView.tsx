import { useEffect, useRef, useState } from 'react';
import { kernelPart, type KernelEvaluation, type KernelPart } from '../kernel/types';
import { isPrintSetup, resolvePart, type CadDocument, type PartDocument } from '../precision/documents';
import type { ProjectDirectory } from '../precision/projectDirectory';
import { useShops } from '../shops/useShops';
import { registryFor } from '../analysis/registry';
import { needsKernel } from '../precision/partSolid';
import { studiesOf, subjectOf } from '../precision/studies';
import { faceLabels } from '../precision/topologyLabels';
import { kernelKey } from '../precision/useKernel';
import { acceptedSuggestions, suggestionTitle, type Charter } from '../workspace/charter';
import { useLearning } from '../precision/learning';
import { buildReport, toMarkdown, type Cell, type ReportInput } from './rationale';
import './report.css';

/** What the accepted suggestions of a project's charter say, in words. */
export function acceptedFacts(charter: Charter | null | undefined): { accepted: string[]; standards: ReportInput['standards'] } {
  const taken = acceptedSuggestions(charter);
  return {
    accepted: taken.map(suggestionTitle),
    standards: taken.flatMap(item => item.field === 'standard' ? [item.value] : []),
  };
}

/** The parts whose faces a study names, which only the kernel can list. */
function studiedParts(documents: CadDocument[]): PartDocument[] {
  return documents.flatMap(document => studiesOf(document).flatMap(study => {
    const part = subjectOf(document, study.instanceId)?.part;
    return part?.features.some(feature => feature.kind === 'extrude') ? [part] : [];
  }));
}

const cell = (value: Cell) => typeof value === 'string' ? value : <a href={value.href} target="_blank" rel="noreferrer">{value.text}</a>;

/** Parts set up for printing, whose size only their solid tells. */
function printedParts(documents: CadDocument[]): PartDocument[] {
  return documents.flatMap(document => document.kind === 'part' ? [document] : document.parts)
    .filter(part => isPrintSetup(part.manufacturing) && part.features.some(feature => feature.kind === 'extrude'));
}

/** Placed parts of an analyzed design whose volume only the kernel knows. */
function weighedParts(documents: CadDocument[]): PartDocument[] {
  return documents.flatMap(document => document.kind === 'assembly' && registryFor(document.brief?.templateId)
    ? document.instances.map(instance => resolvePart(document, instance.reference)).filter(needsKernel) : []);
}

export function ReportView({ input, shared, evaluate, onClose }: {
  input: Omit<ReportInput, 'facesOf' | 'rebuilt' | 'shops'>;
  /** Where the workspace keeps its shop directory. */
  shared: (() => ProjectDirectory) | null;
  evaluate: (part: KernelPart) => Promise<KernelEvaluation>;
  onClose: () => void;
}) {
  const view = useRef<HTMLDivElement>(null);
  const [built, setBuilt] = useState<ReadonlyMap<string, KernelEvaluation | string> | null>(null);
  useEffect(() => { view.current?.focus({ preventScroll: true }); }, []);
  const parts = [...studiedParts(input.documents), ...weighedParts(input.documents), ...printedParts(input.documents)];
  const wanted = JSON.stringify(parts.map(part => kernelKey(kernelPart(part))));
  useEffect(() => {
    let live = true;
    void (async () => {
      const results = new Map<string, KernelEvaluation | string>();
      for (const part of parts) {
        const key = kernelKey(kernelPart(part));
        try {
          if (!results.has(key)) results.set(key, await evaluate(kernelPart(part)));
        } catch (cause) {
          results.set(key, cause instanceof Error ? cause.message : String(cause));
        }
      }
      if (live) setBuilt(results);
    })();
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the features of the studied parts.
  }, [wanted]);

  const shops = useShops(shared);
  const [learning] = useLearning();
  const report = !built || shops.status === 'loading' ? null : buildReport({
    ...input,
    learning,
    shops: shops.status === 'ready' ? shops.shops : null,
    rebuilt: part => {
      const revision = kernelKey(kernelPart(part)), result = built.get(revision);
      return result && typeof result !== 'string' && result.solid && !result.failure ? { solid: result.solid, revision } : null;
    },
    facesOf: part => {
      const result = built.get(kernelKey(kernelPart(part)));
      // A part that was not extruded has no named faces to lose.
      if (!result) return { faces: [], known: { keys: new Set() } };
      if (typeof result === 'string') return { faces: [], known: { problem: 'Faces cannot be read because the geometry kernel is not running.' } };
      if (!result.solid || result.failure) return { faces: [], known: { problem: `${part.name} does not rebuild, so its faces cannot be checked.` } };
      const faces = faceLabels(result.solid, part);
      return { faces, known: { keys: new Set(faces.map(face => face.key)) }, solid: result.solid };
    },
  });

  const download = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([toMarkdown(report!)], { type: 'text/markdown' }));
    link.download = `design-rationale-${input.project.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'project'}.md`;
    link.click();
    // Revoke after the browser has taken the URL for the download.
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
  };

  return <div ref={view} className="report-view" role="dialog" aria-modal="true" aria-label="Rationale report" tabIndex={-1}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}>
    <div className="report-bar">
      <button type="button" disabled={!report} onClick={download}>Download Markdown</button>
      <button type="button" disabled={!report} onClick={() => window.print()}>Print or save as PDF</button>
      <button type="button" className="report-close" onClick={onClose}>Close report</button>
    </div>
    {!report ? <p className="report-loading" role="status">Preparing the report…</p>
      : <article className="report-page" aria-label={report.title}>
        <h1>{report.title}</h1>
        {report.blocks.map((block, index) => {
          if (block.kind === 'heading') {
            const Heading = `h${block.level}` as const;
            return <Heading key={index}>{block.text}</Heading>;
          }
          if (block.kind === 'paragraph') return <p key={index}>{block.text}</p>;
          if (block.kind === 'list') return <ul key={index}>{block.items.map((item, i) => <li key={i}>{cell(item)}</li>)}</ul>;
          return <div key={index} className="report-table" role="region" aria-label={block.caption} tabIndex={0}>
            <table className={block.head.length > 6 ? 'is-wide' : undefined}>
              <caption>{block.caption}</caption>
              <thead><tr>{block.head.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
              <tbody>{block.rows.map((cells, i) => <tr key={i}>{cells.map((value, j) => <td key={j} className={j === block.whole ? 'is-whole' : undefined}>{cell(value)}</td>)}</tr>)}</tbody>
            </table>
          </div>;
        })}
      </article>}
  </div>;
}
