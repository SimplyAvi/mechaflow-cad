import { ORIGIN, type SketchConstraint, type SketchDimension } from './documents';
import { elementNames, refsOf } from './sketchGeometry';
import { dimensionText } from './sketchLabels';
import type { DefinitionState } from './sketchSolver';
import type { Modeling } from './useModeling';
import { useRovingTree } from './useRovingTree';

export const stateNames: Record<DefinitionState, string> = { under: 'under-defined', full: 'fully defined', over: 'over-defined' };

const constraintNames = {
  coincident: 'Coincident', horizontal: 'Horizontal', vertical: 'Vertical', parallel: 'Parallel',
  perpendicular: 'Perpendicular', equal: 'Equal', tangent: 'Tangent',
} as const;
const dimensionNames = { distance: 'Distance', 'point-line': 'Distance', 'line-line': 'Distance', diameter: 'Diameter', angle: 'Angle' } as const;

/** The sketch's geometry and what relates it: the keyboard path to everything the
 * viewport offers, with each element's definition state. */
export function SketchBrowser({ modeling }: { modeling: Modeling }) {
  const { draft, analysis, picked, units, target } = modeling;
  const roving = useRovingTree<HTMLElement>();
  const sketch = draft?.sketch;
  if (!sketch) return <nav className="feature-tree sketch-browser" aria-label="Sketch elements">
    <h2>Geometry</h2>
    <p className="tree-empty">{modeling.choosingFace ? 'Pick a plane or a flat face to start drawing.' : 'Pick a plane to start drawing.'}</p>
  </nav>;

  const names = elementNames(sketch);
  // Curves first, then the points they hang on.
  const elements = [...sketch.entities.map(entity => entity.id), ...sketch.points.map(point => point.id), ORIGIN];
  const relations: (SketchConstraint | SketchDimension)[] = [
    ...sketch.dimensions,
    ...sketch.constraints,
  ];
  const conflicting = new Set(analysis?.conflicting), redundant = new Set(analysis?.redundant);
  const nameOf = (item: SketchConstraint | SketchDimension) => {
    // A distance between the two ends of one line reads as that line's length.
    const line = 'valueMm' in item && item.kind === 'distance' && sketch.entities.find(entity =>
      entity.kind === 'line' && [entity.start, entity.end].every(end => end === item.start || end === item.end));
    const subjects = (line ? [line.id] : refsOf(item)).map(id => names.get(id)).join(', ');
    return 'valueMm' in item || 'valueDeg' in item
      // The word already says diameter, so the canvas symbol is left off.
      ? `${item.kind === 'distance' && item.axis ? (item.axis === 'u' ? 'Across' : 'Up') : dimensionNames[item.kind]} ${dimensionText(item, units).replace('Ø ', '')} · ${subjects}`
      : `${constraintNames[item.kind]} · ${subjects}`;
  };

  return <nav {...roving} className="feature-tree sketch-browser" aria-label="Sketch elements" aria-describedby="sketch-keys">
    <span id="sketch-keys" className="sr-only">Up and down arrows move between rows. Right arrow reaches Remove.</span>
    <h2 id="geometry-title">Geometry</h2>
    <ul aria-labelledby="geometry-title">
      {elements.map(id => {
        const state = analysis?.elements.get(id);
        return <li key={id}>
          <div className={`tree-row${picked.includes(id) ? ' is-picked' : ''}${state ? ` is-${state}` : ''}`}>
            <button type="button" className="tree-item" data-tree-item="" aria-pressed={picked.includes(id)} onClick={() => modeling.toggle(id)}>
              <span className="state-mark" aria-hidden="true" />
              <span className="tree-label">{names.get(id)}</span>
              {state && id !== ORIGIN && <><span className="sr-only">, </span><span className="tree-detail">{stateNames[state]}</span></>}
            </button>
          </div>
        </li>;
      })}
    </ul>

    <h2 id="relations-title">Constraints</h2>
    {!relations.length && <p className="tree-empty">None yet. Select geometry, then choose a constraint or Dimension.</p>}
    <ul aria-labelledby="relations-title">
      {relations.map(item => {
        const flag = conflicting.has(item.id) ? 'conflicting' : redundant.has(item.id) ? 'redundant' : '';
        const isDimension = 'valueMm' in item || 'valueDeg' in item;
        const name = nameOf(item);
        return <li key={item.id}>
          <div className={`tree-row is-relation${flag ? ' is-over' : ''}${target?.id === item.id ? ' is-picked' : ''}`}>
            <button type="button" className="tree-item" data-tree-item="" title={isDimension ? `Edit: ${name}` : name}
              // A dimension opens its editor; a constraint points out what it relates.
              onClick={() => { if (isDimension) modeling.openDimension(item.id); else refsOf(item).forEach(id => { if (!picked.includes(id)) modeling.toggle(id); }); }}>
              <span className="tree-label">{name}</span>
              {flag && <><span className="sr-only">, </span><span className="tree-detail">{flag}</span></>}
            </button>
            <button type="button" className="tree-toggle" aria-label={`Remove ${name}`} title={`Remove ${name}`}
              onClick={() => modeling.remove(item.id)}>×</button>
          </div>
        </li>;
      })}
    </ul>
  </nav>;
}
