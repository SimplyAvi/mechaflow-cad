/* Working on a layout: which tool is in hand, what is selected, a point being dragged, and what the
 * view draws of it. Changes to the drawing are ordinary Undo steps of the assembly. */
import type { Vector3 } from 'three';
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import type { StatedNeed } from '../checks/types';
import { insertItem } from '../library/part';
import type { LibraryView } from '../library/view';
import { type AssemblyDocument, type CadDocument, type PartDocument } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import type { Rebuilt } from '../precision/partSolid';
import type { Documents } from '../precision/useDocuments';
import type { Units } from '../units/units';
import { addBox, addCable, addLink, movePoint, removeCable, removePoint, removeStandIn, type End } from './edit';
import { boxFrame, isBox, isLink, layoutOf, linkLengthMm, pointOf, positionOf, standInOf } from './geometry';
import { cablePath, routeCable } from './cables';
import { jointLoads, setGearRatio, woundLayout, type JointLoad, type LoadContext } from './loads';
import { hasMassToBudget, massBudget } from './massBudget';
import type { LayoutView, LayoutViewLabel } from './LayoutScene';
import { mountOn } from './mounts';
import { followParts, turnIntoPart } from './parts';
import { addStarter, freeSpot, starterLayouts } from './starter';
import { sideAdvice } from './windAdvice';

const NO_POINTS: string[] = [];

export type LayoutTool = 'select' | 'link' | 'box' | 'cable';
export const toolHints: Record<LayoutTool, string> = {
  select: 'Drag a point to reshape. Drag a motor from Standard parts onto a joint to mount it, or a part already here to move it there.',
  link: 'Click where a link starts and where it ends. Keep clicking to carry the chain on. Esc ends it.',
  box: 'Click a point, or an empty spot, to stand an envelope there.',
  cable: 'Click the points the cable runs through, in the view or below. Enter finishes it, Esc drops it.',
};

interface Host {
  documents: Documents;
  /** The assembly on screen, with any change being previewed. */
  shown: AssemblyDocument | undefined;
  preview: (next: AssemblyDocument | null) => void;
  attempt: (step: () => void) => void;
  needs: ReadonlyMap<string, StatedNeed>;
  rebuilt: Rebuilt;
  library: LibraryView;
  safetyFactor: number;
  units: Units;
  /** The Layout panel is open, so the drawing can be worked on. */
  open: boolean;
  /** Another command has the pointer, or what is drawn is out of sight, so a starter in hand is put away. */
  interrupted: boolean;
  /** Something of the layout was picked, so whatever else is selected lets go: there is one selection. */
  onSelect: () => void;
  /** A tool was picked up, so any other command in progress in the view is over. */
  onTool: () => void;
}

/** A starter layout on its way into the drawing: `drag` ends when the button is let go, `add` with a click or Enter. */
export interface Carried { templateId: string; name: string; atMm: Vec3; via: 'drag' | 'add'; on: AssemblyDocument }

/** A torque as a label says it. */
export const torqueLabel = (units: Units, nm: number): string =>
  nm > 0 && nm < 0.01 ? `under ${units.fixed('torque', 0.01, { digits: 2 })}` : units.fixed('torque', nm, { digits: 3 });
export const jointFigure = (load: JointLoad, units: Units): string =>
  load.need ? torqueLabel(units, load.need.totalNm) : load.forceN !== null ? units.fixed('force', load.forceN, { digits: 3 }) : 'not worked out';

export function useLayout({ documents, shown, preview, attempt, needs, rebuilt, library, safetyFactor, units, open, interrupted, onSelect, onTool }: Host) {
  const document = documents.active?.file.document;
  const assembly = document?.kind === 'assembly' ? document : undefined;
  const id = assembly?.id ?? null;
  const [tool, setTool] = useState<LayoutTool>('select');
  /** The point the link being drawn goes on from, or a new one not yet drawn. */
  const [lastFrom, setFrom] = useState<End | null>(null);
  const [lastVia, setVia] = useState<string[]>([]);
  const [lastSelected, setSelection] = useState<string | null>(null);
  const setSelected = (next: string | null) => {
    setSelection(next);
    if (next) onSelect();
  };
  const [hover, setHover] = useState<{ pointId: string | null; atMm: Vec3 } | null>(null);
  const [hidden, setHidden] = useState(false);
  const [carried, setCarried] = useState<Carried | null>(null);
  // A starter in hand is shown over one state of the drawing, so an edit under it puts it away.
  const carrying = carried && carried.on === assembly ? carried : null;
  if (carried && !carrying) setCarried(null);
  // What is half drawn belongs to the document it was drawn in, and to the open panel.
  const [owner, setOwner] = useState(id);
  if (owner !== id || (!open && tool !== 'select')) {
    setOwner(id);
    setTool('select');
    setFrom(null);
    setVia([]);
    setHover(null);
    if (owner !== id) setSelection(null);
  }

  const layout = shown ? layoutOf(shown) : null;
  const drawn = Boolean(shown?.layout);
  // Undo or Delete can take away what the drawing goes on from or what is selected.
  const hasPoint = (pointId: string) => Boolean(layout && pointOf(layout, pointId));
  const from = lastFrom && 'pointId' in lastFrom && !hasPoint(lastFrom.pointId) ? null : lastFrom;
  const via = lastVia.every(hasPoint) ? lastVia : NO_POINTS;
  const selected = lastSelected && layout && (hasPoint(lastSelected) || standInOf(layout, lastSelected) || layout.cables.some(cable => cable.id === lastSelected)) ? lastSelected : null;
  const loadContext = useMemo((): LoadContext => ({ needs, rebuilt, library, safetyFactor }), [needs, rebuilt, library, safetyFactor]);
  const loads = useMemo(() => shown?.layout ? jointLoads(shown, loadContext) : [], [shown, loadContext]);
  const budget = useMemo(() => shown && hasMassToBudget(shown) ? massBudget(shown, loadContext) : null, [shown, loadContext]);
  /** The layout with each wound cable at the most its motor pulls, which is what its strength is judged at. */
  const tensioned = useMemo(() => layout ? woundLayout(layout, loads) : null, [layout, loads]);
  /** Where a wound cable passes the wrong side of a pulley, and what the other side would change. */
  const advice = useMemo(() => shown?.layout?.cables.some(cable => cable.drive) ? sideAdvice(shown, loadContext, loads) : [], [shown, loads, loadContext]);

  const view = useMemo((): LayoutView | null => {
    if (!shown || !layout || hidden || (!drawn && !open)) return null;
    const at = (pointId: string) => pointOf(layout, pointId)!.atMm;
    const labels: LayoutViewLabel[] = [];
    for (const item of layout.standIns) {
      if (isLink(item)) {
        const middle = positionOf(layout, item.shape.from).add(positionOf(layout, item.shape.to)).multiplyScalar(0.5);
        labels.push({ id: item.id, at: middle.toArray() as unknown as Vec3, text: `${item.name} · ${units.text('length', Math.round(linkLengthMm(layout, item) * 10) / 10)}`, tone: 'name', along: [at(item.shape.from), at(item.shape.to)] });
      } else if (isBox(item)) {
        const middle = boxFrame(layout, item).elements;
        labels.push({ id: item.id, at: [middle[12]!, middle[13]!, middle[14]! + item.shape.sizeMm[2] / 2], text: item.name, tone: 'name', above: true });
      }
    }
    for (const load of loads) {
      const point = pointOf(layout, load.pointId);
      if (!point) continue;
      labels.push({
        id: load.pointId, at: point.atMm, text: load.why ? `${load.name}: not worked out` : `${load.name} · ${jointFigure(load, units)}`,
        tone: load.state === 'pass' || load.state === 'fail' ? load.state : 'name',
      });
    }
    // The shape the pointer is about to draw.
    const start = tool === 'link' && from ? 'pointId' in from ? pointOf(layout, from.pointId)?.atMm : from.atMm : undefined;
    const run = tool === 'cable' ? via.flatMap(pointId => pointOf(layout, pointId) ? [at(pointId)] : []) : [];
    const rubber = start ? [start, hover?.atMm ?? start] : run.length ? [...run, ...hover ? [hover.atMm] : []] : null;
    return {
      points: [
        ...layout.points.map(point => ({ id: point.id, at: point.atMm, axis: point.joint?.axis ?? null, slides: point.joint?.kind === 'slides', fixed: Boolean(point.fixed) })),
        // The first end of a link, before the link is there to show it.
        ...tool === 'link' && from && !('pointId' in from) ? [{ id: 'drawing', at: from.atMm, axis: null, slides: false, fixed: false }] : [],
      ],
      links: layout.standIns.filter(isLink).map(item => ({ id: item.id, from: at(item.shape.from), to: at(item.shape.to) })),
      boxes: layout.standIns.filter(isBox).map(item => ({ id: item.id, center: at(item.shape.atId), size: item.shape.sizeMm })),
      cables: layout.cables.map(cable => {
        const route = routeCable(layout, cable);
        const tuple = (vector: Vector3) => vector.toArray() as unknown as Vec3;
        return {
          id: cable.id, path: cablePath(route).map(tuple),
          wheels: route.bends.filter(bend => bend.radiusMm > 0).map(bend => ({ center: tuple(bend.center), axis: tuple(bend.axis), radiusMm: bend.radiusMm })),
        };
      }),
      labels, selected, preview: rubber,
    };
  }, [shown, layout, hidden, drawn, open, loads, units, tool, from, via, hover, selected]);

  const change = (make: (current: AssemblyDocument) => AssemblyDocument, label: string, message: string) => attempt(() => {
    if (assembly) documents.apply(make(assembly), label, message);
  });
  const stopDrawing = () => { setFrom(null); setVia([]); setHover(null); };
  const chooseTool = (next: LayoutTool) => {
    cancelStarter();
    stopDrawing();
    onTool();
    setTool(next);
    setHidden(false);
  };

  const finishCable = (points = via) => {
    if (points.length < 2) return;
    change(current => {
      const made = addCable(current, points);
      setSelected(made.cableId);
      return made.assembly;
    }, 'Add cable', 'Added a cable. Set its tension in the Layout panel.');
    stopDrawing();
  };

  const click = (hit: { pointId: string | null; lineId: string | null; atMm: Vec3 }) => {
    const pointId = hit.pointId === 'drawing' ? null : hit.pointId;
    if (tool === 'link') {
      const end: End = pointId ? { pointId } : { atMm: hit.atMm };
      if (!from) { setFrom(end); return; }
      if (hit.pointId === 'drawing' || ('pointId' in from && from.pointId === pointId)) { stopDrawing(); return; }
      change(current => {
        const made = addLink(current, from, end);
        setSelected(made.standInId);
        setFrom({ pointId: made.toId });
        return made.assembly;
      }, 'Draw link', 'Drew a link.');
    } else if (tool === 'box') {
      change(current => {
        const made = addBox(current, pointId ? { pointId } : { atMm: hit.atMm });
        setSelected(made.standInId);
        return made.assembly;
      }, 'Add envelope', 'Added an envelope. Set its size in the Layout panel.');
      setTool('select');
    } else if (tool === 'cable') {
      if (!pointId) return;
      // Clicking the last point again ends the cable there.
      if (pointId === via.at(-1)) finishCable();
      else setVia([...via, pointId]);
    } else setSelected(pointId ?? hit.lineId);
  };

  const drag = (pointId: string, atMm: Vec3) => {
    if (!assembly) return;
    setSelected(pointId);
    try {
      preview(movePoint(assembly, pointId, atMm));
    } catch {
      // A position the drawing cannot take leaves the last one showing.
    }
  };
  const dragEnd = (commit: boolean) => {
    if (commit && shown && assembly && shown !== assembly) documents.apply(shown, 'Move point', `Moved ${pointOf(layoutOf(shown), selected ?? '')?.name ?? 'a point'}.`);
    preview(null);
  };

  /** Take out whatever is selected. */
  const remove = () => {
    if (!layout || !selected) return;
    if (pointOf(layout, selected)) change(current => removePoint(current, selected), 'Delete point', 'Deleted the point and what hung on it.');
    else if (standInOf(layout, selected)) change(current => removeStandIn(current, selected), 'Delete stand-in', `Deleted ${standInOf(layout, selected)!.name}.`);
    else change(current => removeCable(current, selected), 'Delete cable', 'Deleted the cable.');
    setSelected(null);
  };

  /* A starter is shown where it would land, with its torques, and recorded only when it is put down. */
  const show = (next: Carried) => {
    if (!assembly) return;
    setCarried(next);
    try {
      preview(addStarter(assembly, next.templateId, next.atMm).assembly);
    } catch {
      // A spot the drawing cannot take leaves the last one showing.
    }
  };
  function cancelStarter() {
    if (!carrying) return;
    setCarried(null);
    preview(null);
  }
  const carryStarter = (templateId: string, via: Carried['via']) => {
    const starter = starterLayouts.find(item => item.templateId === templateId);
    if (!assembly || !starter) return;
    stopDrawing();
    onTool();
    setTool('select');
    setSelected(null);
    setHidden(false);
    show({ templateId, name: starter.name, atMm: freeSpot(assembly, starter), via, on: assembly });
  };
  const putStarter = (atMm?: Vec3) => {
    if (!carrying || !assembly) return;
    const at = atMm ?? carrying.atMm;
    setCarried(null);
    preview(null);
    change(current => addStarter(current, carrying.templateId, at).assembly, 'Add starter layout',
      `Added the ${carrying.name.toLowerCase()} starter. Drag its points to reshape it; add, rename or delete anything.`);
  };

  /** Mount a library motor on a joint, in place of the one there. */
  const mountMotor = (pointId: string, itemId: string, name: string, gearRatio = 1) => change(current => {
    const added = insertItem(current, itemId);
    const { id: motorId } = added.instances.at(-1)!;
    const mounted = mountOn(added, motorId, pointId, true);
    return gearRatio > 1 ? setGearRatio(mounted, motorId, gearRatio) : mounted;
  }, 'Mount motor', `Mounted ${name}${gearRatio > 1 ? ` with a ${gearRatio}:1 reduction` : ''}.`);

  const turnInto = (standInId: string) => attempt(() => {
    if (!assembly) return;
    const made = turnIntoPart(assembly, standInId);
    documents.spawn(made.assembly, 'Turn into part', `${made.part.name} is a part now, started from its outline. Switch back to the assembly to keep laying out.`, made.part);
  });

  /* Parts made from stand-ins follow their links, and where they are placed follows them. */
  const latest = useEffectEvent((partId: string): PartDocument | null => {
    const open_ = documents.tabs.find(tab => tab.file.document.id === partId)?.file.document
      ?? documents.savedDocuments.find(item => item.file.document.id === partId)?.file.document;
    return open_?.kind === 'part' ? open_ : null;
  });
  const followNow = useEffectEvent(() => {
    if (!assembly?.layout?.standIns.some(item => item.partId)) return;
    const followed = followParts(assembly, latest);
    const changes: CadDocument[] = [...followed.parts, ...followed.assembly === assembly ? [] : [followed.assembly]];
    if (changes.length) documents.sync(changes);
  });
  useEffect(() => {
    try { followNow(); } catch { /* A part that cannot be followed keeps the copy it is placed as. */ }
  }, [assembly]);
  const leaveStarter = useEffectEvent(() => { if (!open || interrupted) cancelStarter(); });
  useEffect(() => {
    leaveStarter();
  }, [open, interrupted]);

  return {
    layout, tensioned, loads, loadContext, advice, budget, safetyFactor, view, tool, selected, hidden, from, via,
    drawing: tool !== 'select' && !carrying,
    /** The point a new one takes its depth from. */
    through: ((): Vec3 | null => {
      if (!layout) return null;
      const last = from ? 'pointId' in from ? pointOf(layout, from.pointId)?.atMm : from.atMm : via.length ? pointOf(layout, via.at(-1)!)?.atMm : undefined;
      return last ?? layout.points[0]?.atMm ?? null;
    })(),
    chooseTool,
    select: setSelected,
    setHidden,
    change,
    click,
    hover: setHover,
    drag,
    dragEnd,
    finishCable,
    remove,
    mountMotor,
    turnInto,
    carried: carrying,
    carryStarter,
    aimStarter: (atMm: Vec3) => { if (carrying && atMm.some((value, i) => value !== carrying.atMm[i])) show({ ...carrying, atMm }); },
    putStarter,
    cancelStarter,
    /** Escape ends what is being drawn, then puts the tool down, then clears the selection. Returns whether it did anything. */
    escape(): boolean {
      if (from || via.length) stopDrawing();
      else if (tool !== 'select') chooseTool('select');
      else if (selected) setSelected(null);
      else return false;
      return true;
    },
  };
}
export type LayoutSession = ReturnType<typeof useLayout>;
