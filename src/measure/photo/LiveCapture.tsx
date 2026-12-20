/* Taking the three photos with the computer's camera. Each frame is read for the printed squares, one
 * instruction says which way to move the phone, and the photo takes itself once the angle is right
 * and the picture is still. */
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { project, type Camera, type Pixel, type V3 } from './camera';
import type { Seen, Vision } from './client';
import type { Feed, OpenFeed } from './feed';
import { advise, glance, HOLD_MS, shrink, stillness, type Advice, type Shot, type Stillness } from './guide';
import { SHEET_LENGTH_MM, SHEET_MARKERS, SHEET_WIDTH_MM } from './layout';
import { stanceOf } from './viewpoint';
import { FEWEST_MARKERS, type FoundMarker, type Photo } from './vision';

/** The longer side of the frames read while aiming: quick to read, and plenty to find the squares. */
const LOOK_PX = 1280;
/** The pause between one frame's reading and the next. */
const BETWEEN_MS = 40;
/** After the camera starts and after each photo, time to read what is asked before the next is taken. */
export const SETTLE_MS = 1500;
/** How long the picture says that a photo was taken. */
const TOLD_MS = 2500;

interface Props {
  /** The photos still to take, the next one first. */
  queue: readonly Shot[];
  titles: readonly string[];
  /** The same, in a word or two. */
  names: readonly string[];
  /** Gives the other side photo, if there is one, so the next is asked for from across the arm. A function,
   * because React's development build reads through every pixel of a photo passed as a changed prop. */
  across: () => Photo | null;
  barMm: number;
  printed: number;
  engine: () => Vision;
  open: OpenFeed;
  /** A sample arm's phone, which is drawn and moves itself. */
  simulated: boolean;
  cameraId: string | undefined;
  onCameraId: (id: string | undefined) => void;
  onCapture: (shot: Shot, photo: Photo, markers: FoundMarker[], cameraId: string) => void;
  onUpload: () => void;
}

export function LiveCapture({ queue, titles, names, across, barMm, printed, engine, open, simulated, cameraId, onCameraId, onCapture, onUpload }: Props) {
  const id = useId();
  const shot = queue[0]!;
  const video = useRef<HTMLVideoElement>(null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<{ shot: Shot; width: number; height: number; seen: Seen; advice: Advice; holding: number | null } | null>(null);
  /** The photo just taken, named while the next is set up. */
  const [taken, setTaken] = useState<Shot | null>(null);

  useEffect(() => {
    if (taken === null) return;
    const timer = window.setTimeout(() => setTaken(null), TOLD_MS);
    return () => window.clearTimeout(timer);
  }, [taken]);

  useEffect(() => {
    let gone = false, opened: Feed | null = null;
    open(cameraId).then(next => {
      if (gone) { next.stop(); return; }
      opened = next;
      next.attach(video.current!);
      setFeed(next);
    }, (cause: unknown) => { if (!gone) setProblem(cause instanceof Error ? cause.message : 'The camera could not be started.'); });
    return () => {
      gone = true;
      opened?.stop();
      setFeed(null);
      setView(null);
    };
  }, [open, cameraId, attempt]);

  const look = useEffectEvent((photo: Photo) => engine().look(photo, barMm));
  const find = useEffectEvent((photo: Photo) => engine().find(photo));
  const capture = useEffectEvent((photo: Photo, markers: FoundMarker[], camera: string) => {
    setTaken(shot);
    onCapture(shot, photo, markers, camera);
  });
  const otherPhoto = useEffectEvent(() => shot === 0 ? null : across());
  const sheetScale = useEffectEvent(() => printed);

  useEffect(() => {
    if (!feed) return;
    let stopped = false, timer = 0;
    let held: Stillness | null = null;
    let shown: Advice | null = null, pending = '';
    let otherSide = 0;
    /** When the first frame was read, which the first time includes loading OpenCV. */
    let started = Infinity;
    const turn = async () => {
      const full = held && performance.now() - held.since >= HOLD_MS ? feed.frame() : null;
      const frame = full && held ? shrink(full, held.first.width, held.first.height) : feed.frame(LOOK_PX);
      if (!feed.live()) throw Error('The camera stopped. Check it, then try again.');
      if (!frame) return;
      const at = performance.now();
      const seen = await look(frame);
      if (stopped) return;
      started = Math.min(started, performance.now());
      const next = advise(shot, { width: frame.width, height: frame.height, ...seen }, otherSide, sheetScale());
      // An instruction is changed once two frames running ask for it, so it can be read.
      if (!shown || next.move === shown.move || next.move === 'still' || shown.move === 'still' || pending === next.move) shown = next;
      pending = next.move;
      held = next.move === 'still' && at - started >= SETTLE_MS ? stillness(held, glance(frame, seen.markers), at) : null;
      setView({ shot, width: frame.width, height: frame.height, seen, advice: shown, holding: held?.since ?? null });
      feed.follow?.(shot);
      if (!full || !held || at - held.since < HOLD_MS) return;
      const markers = await find(full);
      if (stopped || markers.length < FEWEST_MARKERS) return;
      stopped = true;
      capture(full, markers, feed.cameraId);
    };
    const run = async () => {
      const other = otherPhoto();
      if (other) {
        const { camera } = await look(other);
        otherSide = camera ? stanceOf(camera).side : 0;
      }
      while (!stopped) {
        await turn();
        await new Promise(resolve => { timer = window.setTimeout(resolve, BETWEEN_MS); });
      }
    };
    run().catch((cause: unknown) => { if (!stopped) setProblem(cause instanceof Error ? cause.message : 'The camera’s picture could not be read.'); });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [feed, shot]);

  const current = view && view.shot === shot ? view : null;
  const say = problem ? null : current ? current.advice : null;

  return <section className="live" aria-labelledby={`${id}-title`}>
    <div className="live-view">
      <div className="live-frame" data-ready={say?.move === 'still' || undefined} style={current ? { aspectRatio: `${current.width} / ${current.height}`, width: `min(100%, calc(var(--live-height) * ${current.width / current.height}))` } : undefined}>
        <video ref={video} muted playsInline aria-label="Camera picture" />
        {current && !problem && <Overlay width={current.width} height={current.height} seen={current.seen} printed={printed} />}
        {taken !== null && <p key={taken} className="live-taken" role="status">Photo “{titles[taken]}” taken</p>}
      </div>
    </div>
    <div className="live-side">
      <ol className="live-shots" aria-label="Photos to take">
        {names.map((name, i) => <li key={name} data-state={i === shot ? 'now' : queue.includes(i as Shot) ? 'next' : 'done'} aria-current={i === shot ? 'step' : undefined}>
          <span aria-hidden="true">{queue.includes(i as Shot) ? i + 1 : '✓'}</span>{name}
        </li>)}
      </ol>
      <h3 id={`${id}-title`}>Photo {shot + 1} of {titles.length}: {titles[shot]}</h3>
      {problem ? <>
        <p className="photo-problem" role="alert">{problem}</p>
        {/* Back to the usual camera, in case the chosen one has gone. */}
        <button type="button" onClick={() => { setProblem(''); onCameraId(undefined); setAttempt(now => now + 1); }}>Try the camera again</button>
      </> : <>
        <div className="live-instruction" data-ready={say?.move === 'still' || undefined}>
          <p className="live-say" role="status">{say?.say ?? (feed ? 'Reading the picture…' : 'Starting the camera…')}</p>
          <p className="live-why">{say?.why ?? (simulated ? 'The phone is simulated, so no camera is used.' : 'Allow the camera if you are asked.')}</p>
          <div className="live-hold" aria-hidden="true">{current && current.holding !== null && <span key={current.holding} style={{ animationDuration: `${HOLD_MS}ms` }} />}</div>
        </div>
        <p className="photo-quiet">{current ? `${current.seen.markers.length} of ${SHEET_MARKERS.length} squares read` : ''}</p>
      </>}
      {feed && feed.cameras.length > 1 && <label className="live-camera">Camera
        <select value={feed.cameraId} onChange={event => { setProblem(''); onCameraId(event.target.value); }}>
          {feed.cameras.map(camera => <option key={camera.id} value={camera.id}>{camera.label}</option>)}
        </select>
      </label>}
      <p className="photo-quiet">{simulated ? 'This phone is simulated and follows the instructions by itself. With your own camera, you move the phone.'
        : 'An iPhone near a Mac can be picked here as its camera. Turn off Center Stage and other video effects, and keep one zoom for all three. The picture stays on this computer and is never saved.'}</p>
      <button type="button" onClick={onUpload}>{simulated ? 'Back to the drawn photos' : 'Upload photos instead'}</button>
    </div>
  </section>;
}

/** The sheet's outline and the squares that were read, drawn over the picture. */
function Overlay({ width, height, seen, printed }: { width: number; height: number; seen: Seen; printed: number }) {
  const points = (list: readonly Pixel[]) => list.map(([u, v]) => `${u.toFixed(1)},${v.toFixed(1)}`).join(' ');
  return <svg viewBox={`-0.5 -0.5 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
    {seen.camera && <polygon className="live-sheet" data-testid="sheet-outline" points={points(sheetOutline(seen.camera, printed))} />}
    {seen.markers.map(marker => <polygon key={marker.id} className="live-square" points={points(marker.corners)} />)}
  </svg>;
}

/** The sheet's edge as the camera sees it, in short steps so that it bends with the lens. */
function sheetOutline(camera: Camera, printed: number): Pixel[] {
  const x = SHEET_LENGTH_MM * printed, y = SHEET_WIDTH_MM / 2 * printed;
  const corners: V3[] = [[0, -y, 0], [x, -y, 0], [x, y, 0], [0, y, 0]];
  return corners.flatMap((from, i) => {
    const to = corners[(i + 1) % 4]!;
    return Array.from({ length: 12 }, (_, k) => project(camera, [from[0] + (to[0] - from[0]) * k / 12, from[1] + (to[1] - from[1]) * k / 12, 0]));
  }).filter((point): point is Pixel => point !== null);
}
