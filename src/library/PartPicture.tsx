/* A picture of a standard part, drawn from its own geometry: a thumbnail for browsing,
 * and a dimensioned outline of the side and the end for the detail. */
import { useId, type ReactNode } from 'react';
import type { LibraryItem } from './catalog';
import { useUnits } from '../units/UnitsContext';
import type { Units } from '../units/units';
import { diameterLabel, lengthNumber, lengthText, lengthUnitName } from './measure';
import { describeOutline, outlineOf, type Outline, type Slab } from './outline';

const INK = '#2b3a4d';
const HIDDEN = '#5d6b7c';
const hexagon = (cx: number, cy: number, flats: number): string => {
  const corner = flats / Math.sqrt(3);
  return [0, 1, 2, 3, 4, 5].map(index => {
    const angle = index * Math.PI / 3;
    return `${(cx + corner * Math.cos(angle)).toFixed(2)},${(cy + corner * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');
};

interface Box { x: number; y: number; w: number; h: number }
/** The scale that fits `widthMm` by `heightMm` in the box, and where its centre goes. */
function fit(box: Box, widthMm: number, heightMm: number) {
  const scale = Math.min(box.w / widthMm, box.h / heightMm);
  return { scale, cx: box.x + box.w / 2, cy: box.y + box.h / 2 };
}

/** The shaded look of a round or faceted prism seen from the side. */
function Shade({ id }: { id: string }) {
  return <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
    <stop offset="0" stopColor="#fff" stopOpacity="0.5" />
    <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
    <stop offset="1" stopColor="#000" stopOpacity="0.28" />
  </linearGradient>;
}

interface Frame { scale: number; cx: number; top: number; bottom: number }
/** Where the side view sits: the axis is vertical with the highest slab on top. */
function sideFrame(outline: Outline, box: Box): Frame {
  const bottom = Math.min(...outline.slabs.map(slab => slab.z0)), top = Math.max(...outline.slabs.map(slab => slab.z1));
  const { scale, cx, cy } = fit(box, Math.max(...outline.slabs.map(slab => slab.widthMm)), top - bottom);
  return { scale, cx, top: cy - (top - bottom) * scale / 2, bottom: cy + (top - bottom) * scale / 2 };
}

function SideView({ item, outline, frame, shade }: { item: LibraryItem; outline: Outline; frame: Frame; shade: string }) {
  const { scale, cx, bottom } = frame;
  const low = Math.min(...outline.slabs.map(slab => slab.z0));
  const y = (z: number) => bottom - (z - low) * scale;
  return <g stroke={INK} strokeWidth="1.2" strokeLinejoin="round">
    {outline.slabs.map((slab, index) => {
      const x = cx - slab.widthMm * scale / 2, w = slab.widthMm * scale, top = y(slab.z1), h = (slab.z1 - slab.z0) * scale;
      const round = slab.shape !== 'box' && slab.shape !== 'square';
      const narrow = (slab.fromMm ?? 0) * scale / 2;
      const cone = slab.fromMm === undefined ? null : `${x},${top} ${x + w},${top} ${cx + narrow},${top + h} ${cx - narrow},${top + h}`;
      return <g key={index}>
        {cone ? <><polygon points={cone} fill={item.color} /><polygon points={cone} fill={`url(#${shade})`} stroke="none" /></> : <>
          <rect x={x} y={top} width={w} height={h} fill={item.color} />
          {round && <rect x={x} y={top} width={w} height={h} fill={`url(#${shade})`} stroke="none" />}
        </>}
        {item.category === 'screw' && index === 0 && <g stroke={INK} strokeOpacity="0.4" strokeWidth="0.8">
          {Array.from({ length: Math.max(0, Math.floor(h / 3.2) - 1) }, (_, tick) => {
            const at = top + 3.2 * (tick + 1);
            return <line key={tick} x1={x + 0.6} x2={x + w - 0.6} y1={at + 1.2} y2={at - 1.2} />;
          })}
        </g>}
        {slab.boreMm !== null && <g stroke={HIDDEN} strokeDasharray="3 2" strokeWidth="0.9">
          <line x1={cx - slab.boreMm * scale / 2} x2={cx - slab.boreMm * scale / 2} y1={top} y2={top + h} />
          <line x1={cx + slab.boreMm * scale / 2} x2={cx + slab.boreMm * scale / 2} y1={top} y2={top + h} />
        </g>}
      </g>;
    })}
  </g>;
}

function EndView({ item, outline, cx, cy, scale }: { item: LibraryItem; outline: Outline; cx: number; cy: number; scale: number }) {
  const toward = [...outline.slabs].sort((a, b) => a.z1 - b.z1);
  return <g stroke={INK} strokeWidth="1.2" strokeLinejoin="round" fill={item.color}>
    {toward.map((slab, index) => {
      const bore = slab.boreMm === null ? 0 : slab.boreMm * scale;
      const across = slab.sizeMm * scale, wide = slab.widthMm * scale, deep = slab.depthMm * scale;
      const hole = bore ? <circle cx={cx} cy={cy} r={bore / 2} fill="#fff" /> : null;
      return <g key={index}>
        {slab.shape === 'circle' && <circle cx={cx} cy={cy} r={across / 2} />}
        {slab.shape === 'hexagon' && <polygon points={hexagon(cx, cy, across)} />}
        {slab.shape === 'square' && <rect x={cx - across / 2} y={cy - across / 2} width={across} height={across} />}
        {slab.shape === 'box' && <rect x={cx - wide / 2} y={cy - deep / 2} width={wide} height={deep} />}
        {hole}
        {item.category === 'bearing' && slab.boreMm !== null && [0.3, 0.72].map(share => <circle key={share} cx={cx} cy={cy} r={(bore + (across - bore) * share) / 2} fill="none" strokeWidth="0.8" strokeOpacity="0.6" />)}
        {outline.socketMm && index === toward.length - 1 && <polygon points={hexagon(cx, cy, outline.socketMm * scale)} fill={INK} fillOpacity="0.85" stroke="none" />}
      </g>;
    })}
  </g>;
}

function endExtent(outline: Outline) {
  return {
    width: Math.max(...outline.slabs.map(slab => slab.widthMm)),
    height: Math.max(...outline.slabs.map(slab => slab.shape === 'box' ? slab.depthMm : slab.shape === 'hexagon' ? slab.sizeMm : slab.widthMm)),
  };
}

/** A block seen from a corner, so a plain box reads as a solid and not as a flat tile. */
function Block({ item, slab, box }: { item: LibraryItem; slab: Slab; box: Box }) {
  const slant = 0.38;
  const height = slab.z1 - slab.z0;
  const { scale, cx, cy } = fit(box, slab.widthMm + slab.depthMm * slant, height + slab.depthMm * slant);
  const w = slab.widthMm * scale, h = height * scale, d = slab.depthMm * scale * slant;
  const left = cx - (w + d) / 2, bottom = cy + (h + d) / 2;
  const front = `${left},${bottom} ${left + w},${bottom} ${left + w},${bottom - h} ${left},${bottom - h}`;
  const top = `${left},${bottom - h} ${left + w},${bottom - h} ${left + w + d},${bottom - h - d} ${left + d},${bottom - h - d}`;
  const right = `${left + w},${bottom} ${left + w + d},${bottom - d} ${left + w + d},${bottom - h - d} ${left + w},${bottom - h}`;
  return <g stroke={INK} strokeWidth="1.2" strokeLinejoin="round">
    <polygon points={front} fill={item.color} />
    <polygon points={top} fill={item.color} /><polygon points={top} fill="#fff" fillOpacity="0.3" stroke="none" />
    <polygon points={right} fill={item.color} /><polygon points={right} fill="#000" fillOpacity="0.25" stroke="none" />
  </g>;
}

/** A small picture for choosing among many parts: the view that tells this kind apart. */
export function PartThumbnail({ item }: { item: LibraryItem }) {
  const shade = useId();
  const outline = outlineOf(item);
  const box: Box = { x: 6, y: 6, w: 52, h: 52 };
  const block = outline.slabs.length === 1 && (outline.slabs[0].shape === 'box' || outline.slabs[0].shape === 'square') ? outline.slabs[0] : null;
  return <svg className="part-picture" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    <defs><Shade id={shade} /></defs>
    {block ? <Block item={item} slab={block} box={box} /> : outline.primary === 'side'
      ? <SideView item={item} outline={outline} frame={sideFrame(outline, box)} shade={shade} />
      : (() => {
        const extent = endExtent(outline), { scale, cx, cy } = fit(box, extent.width, extent.height);
        return <EndView item={item} outline={outline} cx={cx} cy={cy} scale={scale} />;
      })()}
  </svg>;
}

/* Dimension lines: a line with an arrowhead at each end, and its figure beside it. */
const ARROW = 3.2;
const Arrows = ({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) => {
  const length = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / length, uy = (y2 - y1) / length;
  const head = (x: number, y: number, sign: number) => `${x},${y} ${x + sign * ux * ARROW * 1.6 - uy * ARROW * 0.5},${y + sign * uy * ARROW * 1.6 + ux * ARROW * 0.5} ${x + sign * ux * ARROW * 1.6 + uy * ARROW * 0.5},${y + sign * uy * ARROW * 1.6 - ux * ARROW * 0.5}`;
  return <>
    <line x1={x1} y1={y1} x2={x2} y2={y2} />
    {length > ARROW * 4 && <><polygon points={head(x1, y1, 1)} fill={INK} stroke="none" /><polygon points={head(x2, y2, -1)} fill={INK} stroke="none" /></>}
  </>;
};
/** A dimension across: its extension lines drop from `y0`, the line sits at `y`, and the figure goes above or below it. */
function Across({ x1, x2, y0, y, text, below }: { x1: number; x2: number; y0: number; y: number; text: ReactNode; below: boolean }) {
  return <g className="part-dimension">
    <line className="part-extension" x1={x1} x2={x1} y1={y0} y2={y + (below ? 3 : -3)} />
    <line className="part-extension" x1={x2} x2={x2} y1={y0} y2={y + (below ? 3 : -3)} />
    <Arrows x1={x1} y1={y} x2={x2} y2={y} />
    <text x={(x1 + x2) / 2} y={below ? y + 11 : y - 3.5} textAnchor="middle">{text}</text>
  </g>;
}
/** A dimension along: extension lines run right from `x0`, the line sits at `x`, and the figure goes beside it. */
function Along({ y1, y2, x0, x, text }: { y1: number; y2: number; x0: number; x: number; text: ReactNode }) {
  return <g className="part-dimension">
    <line className="part-extension" x1={x0} x2={x + 3} y1={y1} y2={y1} />
    <line className="part-extension" x1={x0} x2={x + 3} y1={y2} y2={y2} />
    <Arrows x1={x} y1={y1} x2={x} y2={y2} />
    <text x={x + 5} y={(y1 + y2) / 2 + 3.5} textAnchor="start">{text}</text>
  </g>;
}

const slabLabel = (slab: Slab, units: Units): string => slab.shape === 'circle' ? diameterLabel(slab.sizeMm, units) : lengthNumber(slab.sizeMm, units);

/** The side and the end of a part with the sizes that decide fit written on them. */
export function PartDrawing({ item }: { item: LibraryItem }) {
  const shade = useId();
  const units = useUnits();
  const outline = outlineOf(item);
  const { slabs } = outline;
  const side = sideFrame(outline, { x: 10, y: 38, w: 96, h: 124 });
  const low = Math.min(...slabs.map(slab => slab.z0));
  const y = (z: number) => side.bottom - (z - low) * side.scale;
  const sideRight = side.cx + Math.max(...slabs.map(slab => slab.widthMm)) * side.scale / 2;
  const widthsShown = slabs.filter(slab => slab.shape !== 'hexagon');
  const lowest = widthsShown[0], highest = widthsShown[widthsShown.length - 1];

  const extent = endExtent(outline);
  const end = fit({ x: 214, y: 46, w: 100, h: 96 }, extent.width, extent.height);
  // Looking down the axis, a slab behind a wider one is hidden; its size is on the side view.
  const seen = slabs.filter(slab => !slabs.some(over => over.z1 > slab.z1 && over.widthMm >= slab.widthMm && over.depthMm >= slab.depthMm));
  const sizes = [...new Map(seen.map(slab => [`${slab.shape}${slab.sizeMm}`, slab])).values()].sort((a, b) => b.sizeMm - a.sizeMm);
  const bores = [...new Set(seen.flatMap(slab => slab.boreMm === null ? [] : [slab.boreMm]))].sort((a, b) => b - a);
  const endBottom = end.cy + extent.height * end.scale / 2, endRight = end.cx + extent.width * end.scale / 2;
  const rows = [
    ...sizes.filter(slab => slab.shape !== 'hexagon').map(slab => ({ from: slab.widthMm, text: slabLabel(slab, units) })),
    ...bores.map(bore => ({ from: bore, text: diameterLabel(bore, units) })),
  ];
  const flats = sizes.find(slab => slab.shape === 'hexagon');

  return <svg className="part-picture part-drawing" viewBox="0 0 360 208" role="img" aria-label={describeOutline(item, mm => lengthText(mm, units))} focusable="false">
    <defs><Shade id={shade} /></defs>
    <SideView item={item} outline={outline} frame={side} shade={shade} />
    <EndView item={item} outline={outline} cx={end.cx} cy={end.cy} scale={end.scale} />
    <g stroke={INK} strokeWidth="0.9" fill={INK} fontSize="11">
      {slabs.length > 1 && lowest && lowest !== highest && <Across x1={side.cx - lowest.widthMm * side.scale / 2} x2={side.cx + lowest.widthMm * side.scale / 2}
        y0={y(lowest.z0)} y={side.bottom + 13} text={slabLabel(lowest, units)} below />}
      {highest && <Across x1={side.cx - highest.widthMm * side.scale / 2} x2={side.cx + highest.widthMm * side.scale / 2}
        y0={y(highest.z1)} y={side.top - 13} text={slabLabel(highest, units)} below={false} />}
      {/* A cable is drawn as a short piece, so no length is written on it. */}
      {!item.cable && slabs.map((slab, index) => <Along key={index} y1={y(slab.z1)} y2={y(slab.z0)} x0={sideRight} x={sideRight + 14} text={lengthNumber(slab.z1 - slab.z0, units)} />)}
      {slabs.length > 1 && <Along y1={y(Math.max(...slabs.map(slab => slab.z1)))} y2={side.bottom} x0={sideRight} x={sideRight + 46}
        text={<>{lengthNumber(Math.max(...slabs.map(slab => slab.z1)) - low, units)}<tspan className="part-total"> overall</tspan></>} />}
      {rows.map((row, index) => <Across key={index} x1={end.cx - row.from * end.scale / 2} x2={end.cx + row.from * end.scale / 2}
        y0={index === 0 ? endBottom : end.cy} y={endBottom + 13 + index * 16} text={row.text} below />)}
      {flats && <Along y1={end.cy - flats.sizeMm * end.scale / 2} y2={end.cy + flats.sizeMm * end.scale / 2} x0={endRight} x={endRight + 12} text={<>{lengthNumber(flats.sizeMm, units)}<tspan className="part-total"> AF</tspan></>} />}
    </g>
    <text className="part-caption" x="10" y="202">Side</text>
    <text className="part-caption" x="214" y="202">{flats ? 'End · AF = across flats' : 'End'}</text>
  </svg>;
}

/** The caption under a drawing, in the unit the drawing is in. */
export const drawingNote = (units: Units): string => `Simplified outline from the part's envelope, in ${lengthUnitName(units)}. Not the maker's model.`;
