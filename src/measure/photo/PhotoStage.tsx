/* A photo with marks to drag over it. Each mark is a button, so it is reached with Tab and moved
 * with the arrow keys, and the one in hand is magnified in a corner. */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Pixel } from './camera';
import type { Photo } from './vision';

export interface Handle { key: string; label: string; at: Pixel; kind: 'dot' | 'edge'; tone?: number; /** Only a place to start from: no edge was seen there. */ unfound?: boolean; move: (to: Pixel) => void }
export interface Stroke { key: string; kind: 'guide' | 'oval' | 'doubt'; points: Pixel[] }
/** The part of the photo shown, in its pixels. */
export interface Crop { x: number; y: number; width: number; height: number }

/** How many photo pixels the magnifier shows across. */
const LOUPE_PX = 64, LOUPE_SIZE = 168;

export function PhotoStage({ photo, crop: wanted, label, handles, strokes, onPick }: {
  photo: Photo; crop: Crop; label: string; handles: Handle[]; strokes: Stroke[];
  /** A click on the photo itself, while a dot is wanted. */
  onPick?: (at: Pixel) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<string | null>(null);
  /** The part shown when a mark was taken hold of, kept until it is let go so the photo stays still under the pointer. */
  const [still, setStill] = useState<Crop | null>(null);
  const crop = still ?? wanted;
  const holding = handles.find(handle => handle.key === held) ?? null;

  useEffect(() => {
    canvas.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(photo.data), photo.width, photo.height), -crop.x, -crop.y);
  }, [photo, crop.x, crop.y, crop.width, crop.height]);
  const [heldU, heldV] = holding?.at ?? [null, null];
  useEffect(() => {
    const context = loupe.current?.getContext('2d');
    if (!context || heldU === null || heldV === null || !canvas.current) return;
    const half = LOUPE_SIZE / 2;
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, LOUPE_SIZE, LOUPE_SIZE);
    context.drawImage(canvas.current, heldU - crop.x + 0.5 - LOUPE_PX / 2, heldV - crop.y + 0.5 - LOUPE_PX / 2, LOUPE_PX, LOUPE_PX, 0, 0, LOUPE_SIZE, LOUPE_SIZE);
    context.strokeStyle = '#ffd400';
    context.beginPath();
    context.moveTo(half, 0); context.lineTo(half, half - 6); context.moveTo(half, half + 6); context.lineTo(half, LOUPE_SIZE);
    context.moveTo(0, half); context.lineTo(half - 6, half); context.moveTo(half + 6, half); context.lineTo(LOUPE_SIZE, half);
    context.stroke();
  }, [heldU, heldV, photo, crop.x, crop.y]);

  const within = ([u, v]: Pixel): Pixel => [Math.max(crop.x, Math.min(crop.x + crop.width - 1, u)), Math.max(crop.y, Math.min(crop.y + crop.height - 1, v))];
  const pixelOf = (event: { clientX: number; clientY: number }): Pixel => {
    const box = frame.current!.getBoundingClientRect();
    return within([crop.x + (event.clientX - box.left) / (box.width || 1) * crop.width - 0.5, crop.y + (event.clientY - box.top) / (box.height || 1) * crop.height - 0.5]);
  };
  /** An arrow moves a mark by a step no finer than the photo can be aimed at. */
  const step = Math.max(1, Math.round(Math.max(photo.width, photo.height) / 2000));
  const keys = (handle: Handle) => (event: KeyboardEvent) => {
    const by = step * (event.shiftKey ? 10 : 1);
    const [du, dv] = event.key === 'ArrowLeft' ? [-by, 0] : event.key === 'ArrowRight' ? [by, 0] : event.key === 'ArrowUp' ? [0, -by] : event.key === 'ArrowDown' ? [0, by] : [0, 0];
    if (!du && !dv) return;
    event.preventDefault();
    handle.move(within([handle.at[0] + du, handle.at[1] + dv]));
  };
  const drag = (handle: Handle) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.currentTarget.focus();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setStill(crop);
    },
    onLostPointerCapture: () => setStill(null),
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => { if (event.currentTarget.hasPointerCapture?.(event.pointerId)) handle.move(pixelOf(event)); },
  });
  const percent = ([u, v]: Pixel) => ({ left: `${(u - crop.x + 0.5) / crop.width * 100}%`, top: `${(v - crop.y + 0.5) / crop.height * 100}%` });

  return <div className="photo-stage">
    <div ref={frame} className="photo-frame" data-picking={onPick ? true : undefined} role="group" aria-label={label}
      style={{ aspectRatio: `${crop.width} / ${crop.height}`, width: `min(100%, calc(var(--photo-height) * ${crop.width / crop.height}))` }}
      onPointerDown={event => { if (onPick && event.target === canvas.current) onPick(pixelOf(event)); }}>
      <canvas ref={canvas} width={crop.width} height={crop.height} aria-hidden="true" />
      <svg viewBox={`${crop.x - 0.5} ${crop.y - 0.5} ${crop.width} ${crop.height}`} preserveAspectRatio="none" aria-hidden="true">
        {strokes.map(stroke => <polyline key={stroke.key} className={`photo-${stroke.kind}`} points={stroke.points.map(point => point.map(value => value.toFixed(1)).join(',')).join(' ')} />)}
      </svg>
      {handles.map(handle => <button key={handle.key} type="button" className={`photo-handle is-${handle.kind}`} data-tone={handle.tone} data-unfound={handle.unfound || undefined}
        aria-label={handle.label} data-u={Math.round(handle.at[0])} data-v={Math.round(handle.at[1])} style={percent(handle.at)}
        onFocus={() => setHeld(handle.key)} onKeyDown={keys(handle)} {...drag(handle)} />)}
    </div>
    <div className="photo-loupe" hidden={!holding} data-side={holding && holding.at[0] > crop.x + crop.width / 2 ? 'left' : 'right'} aria-hidden="true">
      <canvas ref={loupe} width={LOUPE_SIZE} height={LOUPE_SIZE} />
      <span>{holding?.label}</span>
    </div>
  </div>;
}
