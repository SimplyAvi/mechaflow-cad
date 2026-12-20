/* Measuring from photos, in four steps: print the marker sheet, add three photos of the arm on it
 * (taken live with the computer's camera, or chosen as files), correct the dots and outlines drawn
 * over them, and compare with the tape before the table is filled. The photos are held only while
 * this is open: closing it discards them. A sample arm's photos arrive drawn, or are taken by a
 * simulated phone, with the dots marked, and are compared with its true sizes. */
import { useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react';
import type { MeasuredReference } from '../../precision/documents';
import { saveFile } from '../../print/saveFile';
import type { Units } from '../../units/units';
import { disagreements, isFromPhoto, photoLines, RETAKE_MM, type Line, type PhotoValue } from '../photoValues';
import { project, type Camera, type Pixel, type V3 } from './camera';
import { createWorkerVision, decodePhoto, type Vision } from './client';
import { openFeed, type OpenFeed } from './feed';
import type { Shot } from './guide';
import { LiveCapture } from './LiveCapture';
import { DISAGREE_MM, type Dots, type LineFit } from './fit';
import { lineAcross, REACH_MM, type EdgeMark } from './outline';
import { agreedFits, filledValues, fitMarked, guessAll, photoProblems, placeArm, type EdgeAt } from './reading';
import { PhotoStage, type Crop, type Handle, type Stroke } from './PhotoStage';
import { BAR_LIMITS_MM, CHECK_BAR_MM, SHEET_MARKERS, type Paper } from './layout';
import { sheetPdf } from './sheet';
import { FEWEST_MARKERS, type FoundMarker, type Photo, type Solved } from './vision';
import { SIDE_ASKED } from './viewpoint';
import { PhotoPlaces } from './PhotoPlaces';
import type { SamplePhotos } from '../sample/camera';
import './photo.css';

const SHOTS = [
  { title: 'From above', short: 'Above', hint: 'Phone flat, straight over the arm.' },
  { title: 'From one side', short: 'Side 1', hint: `Straight across the forearm, about ${SIDE_ASKED}° up from the table.` },
  { title: 'From the other side', short: 'Side 2', hint: 'The same, from across the table.' },
] as const;
const STEPS = ['Print the sheet', 'Add photos', 'Mark the photos', 'Compare and fill'] as const;
const PAPERS: readonly { title: string; note: string; papers: readonly (readonly [Paper, string])[] }[] = [
  { title: 'Large sheet, white edges built in', note: 'Best if you can print this size, or have a print shop do it.', papers: [['a3', 'A3'], ['tabloid', 'Tabloid']] },
  { title: 'Small sheet, with more paper', note: 'Lay a sheet of white paper along each long side of it, edge to edge, without covering the squares.', papers: [['a4', 'A4'], ['letter', 'US Letter']] },
];

type Slot =
  | { state: 'empty' }
  | { state: 'reading' }
  | { state: 'bad'; reason: string }
  | { state: 'ready'; photo: Photo; markers: FoundMarker[]; /** The camera that took it here, none for a file. */ cameraId?: string };
type Pair = [Pixel | null, Pixel | null];
const NO_DOTS = (): Pair[] => SHOTS.map(() => [null, null]);

interface Props {
  reference: MeasuredReference;
  units: Units;
  onFill: (values: PhotoValue[]) => void;
  onClose: () => void;
  /** How photos are read and worked through; a test gives its own. */
  vision?: () => Vision;
  decode?: (file: Blob) => Promise<Photo>;
  camera?: OpenFeed;
  /** A sample arm's photos, added as the dialog opens, and the simulated phone over it. No others are taken. */
  sample?: SamplePhotos;
}

export function PhotoDialog({ reference, units, onFill, onClose, vision = createWorkerVision, decode = decodePhoto, camera = openFeed, sample }: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(sample ? 1 : 0);
  const [bar, setBar] = useState(() => sample ? units.figure('length', CHECK_BAR_MM, { digits: 4 }) : '');
  const [slots, setSlots] = useState<Slot[]>(() => SHOTS.map((): Slot => ({ state: 'empty' })));
  const [solution, setSolution] = useState<{ of: string; solved?: Solved; problem?: string } | null>(null);
  const [active, setActive] = useState(0);
  const [dots, setDots] = useState<Pair[]>(NO_DOTS);
  /** Edges the user moved; the rest stay as guessed. */
  const [edited, setEdited] = useState<Readonly<Record<string, Pixel>>>({});
  const [leaving, setLeaving] = useState(false);
  const [sheetNote, setSheetNote] = useState('');
  /** The photos the camera is still to take, in the order it takes them; none while it is off. */
  const [queue, setQueue] = useState<Shot[]>([]);
  const [cameraId, setCameraId] = useState<string>();

  const worker = useRef<Vision | null>(null);
  const engine = () => worker.current ??= vision();
  /** Which choice of file each slot is on, so a slow one does not replace a later one. */
  const chosen = useRef(SHOTS.map(() => 0));
  useEffect(() => () => {
    // A photo still being read is let go: nothing of it is kept, and no new worker is started for it.
    chosen.current = chosen.current.map(choice => choice + 1);
    worker.current?.dispose();
    worker.current = null;
  }, []);
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

  const lines = useMemo(() => photoLines(reference), [reference]);
  const barRead = bar.trim() ? units.parse('length', bar) : null;
  const barMm = barRead?.ok && barRead.value >= BAR_LIMITS_MM[0] && barRead.value <= BAR_LIMITS_MM[1] ? barRead.value : null;
  const printed = (barMm ?? CHECK_BAR_MM) / CHECK_BAR_MM;

  const ready = slots.every(slot => slot.state === 'ready') ? slots as Extract<Slot, { state: 'ready' }>[] : null;
  const [version, setVersion] = useState(0);
  const wanted = ready && barMm !== null ? `${version}:${barMm}` : '';
  const solve = useEffectEvent(() => engine().solve(ready!.map(({ photo, markers }) => ({ width: photo.width, height: photo.height, markers })), barMm!));
  useEffect(() => {
    if (!wanted) return;
    solve().then(
      solved => setSolution({ of: wanted, solved }),
      (cause: unknown) => setSolution({ of: wanted, problem: cause instanceof Error ? cause.message : 'The photos could not be worked through.' }),
    );
  }, [wanted]);
  const current = solution && solution.of === wanted ? solution : null;
  const cameras = current?.solved?.cameras ?? null;

  const errorPx = current?.solved?.errorPx;
  /** What is wrong with where each photo was taken from. */
  const angles = cameras && errorPx && ready ? photoProblems(cameras, errorPx, ready.map(slot => slot.photo)) : null;
  const usable = cameras !== null && angles !== null && angles.every(problem => !problem);

  /** Empties a slot for another photo, and forgets what was marked on the last. A sample's dots are known. */
  const replace = (index: number) => {
    const choice = ++chosen.current[index]!;
    setDots(now => now.map((pair, i): Pair => i === index ? sample?.dots(index) ?? [null, null] : pair));
    setEdited(now => Object.fromEntries(Object.entries(now).filter(([key]) => !key.startsWith(`${index}:`))));
    return (slot: Slot) => { if (chosen.current[index] === choice) setSlots(now => now.map((item, i) => i === index ? slot : item)); };
  };

  const addPhoto = async (index: number, file: Blob) => {
    const set = replace(index), choice = chosen.current[index];
    set({ state: 'reading' });
    try {
      const photo = await decode(file);
      if (chosen.current[index] !== choice) return;
      const markers = await engine().find(photo);
      if (chosen.current[index] !== choice) return;
      set(markers.length >= FEWEST_MARKERS ? { state: 'ready', photo, markers }
        : { state: 'bad', reason: `Only ${markers.length} of the sheet’s squares can be read. Take it again with more of the sheet in view and no glare on it.` });
      setVersion(now => now + 1);
    } catch (cause) {
      set({ state: 'bad', reason: cause instanceof Error ? cause.message : 'This photo could not be read.' });
    }
  };

  /** Adds the sample's photos one after another, each through the same steps as one the user adds. */
  const addSample = useEffectEvent(async (wanted: () => boolean) => {
    for (const index of SHOTS.keys()) {
      if (!wanted()) return;
      try {
        const file = await sample!.file(index);
        if (!wanted()) return;
        await addPhoto(index, file);
      } catch (cause) {
        if (!wanted()) return;
        replace(index)({ state: 'bad', reason: cause instanceof Error ? cause.message : 'The sample photo could not be drawn.' });
      }
    }
  });
  useEffect(() => {
    if (!sample) return;
    let open = true;
    void Promise.resolve().then(() => addSample(() => open));
    return () => {
      open = false;
      sample.dispose();
    };
  }, [sample]);

  const allDots = dots.every(pair => pair[0] && pair[1]);
  const placing = useMemo(() => usable && allDots ? placeArm(cameras, dots) : null, [usable, allDots, cameras, dots]);
  const placed = placing?.dots ?? null;
  /** What is wrong with where each photo was taken from, now that the dots say which way the arm lies. */
  const armAngles = placing?.angles;
  const retake = armAngles?.flatMap((problem, i) => problem ? [`“${SHOTS[i]!.title}”: ${problem}`] : []) ?? [];
  const placeProblem = placed && 'problem' in placed ? placed.problem
    : retake.length ? `${retake.join(' ')} If the photos look right, check the dots.` : '';
  const arm: Dots | null = placed && !('problem' in placed) && !placeProblem ? placed : null;
  const guesses = useMemo(() => arm && ready && cameras ? guessAll(ready, cameras, arm, dots, lines, printed) : null,
    [arm, cameras, ready, lines, dots, printed]);
  const edge = useCallback((photo: number, line: number, side: number): EdgeMark | null => {
    const moved = edited[`${photo}:${lines[line]!.id}:${side}`];
    return moved ? { at: moved, found: true } : guesses?.[photo]![line]?.[side] ?? null;
  }, [edited, guesses, lines]);
  const fits = useMemo(() => arm && cameras && guesses ? fitMarked(cameras, arm, lines, edge) : [], [arm, cameras, guesses, lines, edge]);

  const addCapture = (shot: Shot, photo: Photo, markers: FoundMarker[], from: string) => {
    replace(shot)({ state: 'ready', photo, markers, cameraId: sample ? undefined : from });
    setQueue(queue.filter(item => item !== shot));
    setVersion(now => now + 1);
  };

  /** The photos are worked through with one focal length, so they should all come from one camera. */
  const mixed = new Set(slots.flatMap(slot => slot.state === 'ready' ? [slot.cameraId ?? null] : [])).size > 1;
  /** The photos not yet there or not usable. */
  const refused = slots.flatMap((slot, i) => slot.state !== 'ready' || angles?.[i] || armAngles?.[i] ? [i as Shot] : []);
  /** What the camera would take: those, or all three again when none is refused by itself or they come from different cameras. */
  const wantedShots: readonly Shot[] = refused.length && !(ready && mixed) ? refused : [0, 1, 2];
  const live = step === 1 && queue.length > 0;
  /** The other side photo, when the camera is about to take one of the two. */
  const otherSlot = live && queue[0] !== 0 && !queue.includes(queue[0] === 1 ? 2 : 1) ? slots[queue[0] === 1 ? 2 : 1] : undefined;

  const canFill = arm !== null && !arm.moved && agreedFits(fits).length > 0;
  const started = slots.some(slot => slot.state !== 'empty');
  const close = () => { if (started && !leaving) setLeaving(true); else onClose(); };

  const blocked = [
    barMm === null ? 'Type what the printed bar measures.' : '',
    !ready ? 'Add all three photos.' : !current ? 'Working out where the phone was…' : current.problem ?? (usable ? '' : 'Take the marked photo again.'),
    !allDots ? 'Mark both dots in all three photos.' : placeProblem,
  ][step] ?? '';

  const download = async (paper: Paper) => {
    try {
      const said = await saveFile(`mechaflow-marker-sheet-${paper}.pdf`, new TextEncoder().encode(sheetPdf(paper)), 'application/pdf');
      setSheetNote(said ?? '');
    } catch (cause) {
      setSheetNote(cause instanceof Error ? cause.message : 'The sheet could not be saved.');
    }
  };

  return <dialog ref={dialog} className="precision-dialog photo-dialog" aria-labelledby={`${id}-title`}
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      close();
    }} onClose={onClose}>
    <div className="photo-head">
      <h2 id={`${id}-title`}>Measure from photos</h2>
      <ol className="photo-steps" aria-label="Steps">
        {STEPS.map((name, i) => <li key={name} aria-current={i === step ? 'step' : undefined} data-done={i < step || undefined}><span aria-hidden="true">{i + 1}</span>{name}</li>)}
      </ol>
      <button type="button" className="panel-close" aria-label="Close photo measuring" onClick={close}>×</button>
    </div>

    {sample && <p className="photo-sample">A sample arm: its photos are drawn by computer, not taken of a person, and the two pen dots are marked already. On your own photos you click them.</p>}

    <div className="photo-body">
      {step === 0 && <div className="photo-setup">
        <div>
          <h3>1. Print the marker sheet</h3>
          <p>Print it at 100% (actual size), on plain white paper, and lay it flat on a table.</p>
          <p className="photo-quiet">A side photo sees the edge of the arm against what lies beyond it, and a coloured table there can pass for skin. So there should be white well out to both sides.</p>
          {PAPERS.map(({ title, note, papers }, i) => <div key={title} className="photo-paper" role="group" aria-labelledby={`${id}-paper-${i}`} aria-describedby={`${id}-paper-${i}-note`}>
            <h4 id={`${id}-paper-${i}`}>{title}</h4>
            <p className="photo-quiet" id={`${id}-paper-${i}-note`}>{note}</p>
            <div className="photo-row">
              {papers.map(([paper, name]) => <button key={paper} type="button" onClick={() => void download(paper)}>Marker sheet, {name}</button>)}
            </div>
          </div>)}
          <p role="status" className="photo-quiet">{sheetNote}</p>
          <label className="photo-bar">The sheet’s {CHECK_BAR_MM} mm bar, measured with a ruler ({units.unit('length')})
            <input type="text" inputMode="decimal" autoComplete="off" value={bar} placeholder={units.figure('length', CHECK_BAR_MM, { digits: 3 })}
              aria-invalid={(bar.trim() !== '' && barMm === null) || undefined} onChange={event => setBar(event.target.value)} />
          </label>
          {bar.trim() !== '' && barMm === null && <p className="photo-problem">The bar measures close to {units.text('length', CHECK_BAR_MM)} on a sheet printed at its true size. Print it again.</p>}
          {barMm !== null && Math.abs(barMm - CHECK_BAR_MM) > 1 && <p className="photo-quiet">The page printed a little off size. The measurements allow for it.</p>}
        </div>
        <div>
          <h3>2. Set up the arm</h3>
          <ul>
            <li>Bare arm, palm down, resting relaxed along the middle of the sheet, wrist toward the wrist end.</li>
            <li>Put a dot with a pen or a small sticker in the middle of the back of the wrist, on the crease.</li>
            <li>Put a second dot in the middle of the back of the forearm, a hand’s length or more toward the elbow.</li>
            <li>Take three photos with the same phone at the same zoom: one from straight above and one from each side, straight across the forearm, about {SIDE_ASKED}° up from the table. Keep the arm and the squares from the wrist end to the elbow end in view. <strong>The arm must not move between them.</strong></li>
          </ul>
          <PhotoPlaces />
          <p className="photo-quiet">To see how close this comes, try it first on a round bottle or can with two dots along its top, and compare with a tape round it.</p>
          <p className="photo-quiet">The photos stay on this computer, are never saved and are discarded when you close this. Only the numbers are kept; where and when they were taken is never read.</p>
        </div>
      </div>}

      {live && <LiveCapture queue={queue} titles={SHOTS.map(shot => shot.title)} names={SHOTS.map(shot => shot.short)} across={() => otherSlot?.state === 'ready' ? otherSlot.photo : null}
        barMm={barMm!} printed={printed} engine={engine} open={sample?.camera ?? camera} simulated={sample !== undefined} cameraId={cameraId} onCameraId={setCameraId} onCapture={addCapture}
        onUpload={() => setQueue([])} />}

      {step === 1 && !live && <>
        {mixed && <p className="photo-problem" role="alert">These photos come from different cameras, or from both files and the camera. Take all three with the same camera, or the sizes can come out wrong.</p>}
        {(sample ? ready && current : !ready || current) && slots.every(slot => slot.state !== 'reading') && <div className="live-offer">
          <div>
            <h3>{sample ? 'See the live camera guidance' : 'Take them with the camera'}</h3>
            <p>{sample ? 'A simulated phone is held over this same arm. The app watches the printed squares, says where to move the phone and takes each photo itself, as it would with your camera.'
              : 'The app watches the printed squares, says where to move the phone and takes each photo itself. Use an iPhone as this computer’s camera, or a webcam.'}</p>
          </div>
          <button type="button" className={refused.length ? 'primary' : undefined} onClick={() => setQueue([...wantedShots])}>{sample ? 'Start the simulated camera' : wantedShots.length < SHOTS.length ? 'Retake with the camera' : ready ? 'Retake all three with the camera' : 'Start the camera'}</button>
          <p className="photo-quiet">{sample ? 'Or go on with the photos drawn below.' : 'Or upload photos instead, below.'}</p>
        </div>}
        <div className="photo-slots">
          {SHOTS.map((shot, i) => {
            const slot = slots[i]!, problem = slot.state === 'bad' ? slot.reason : angles?.[i] || armAngles?.[i] || '';
            return <section key={shot.title} className="photo-slot" data-state={problem ? 'bad' : slot.state} aria-label={shot.title}>
              <h3>{shot.title}</h3>
              <p className="photo-quiet">{shot.hint}</p>
              {!sample && <label className="photo-file">
                <span>{slot.state === 'empty' ? 'Add photo' : 'Replace photo'}</span>
                <input type="file" accept="image/*" aria-label={`Photo ${shot.title.toLowerCase()}`}
                  onChange={event => {
                    const file = event.target.files?.[0];
                    if (file) void addPhoto(i, file);
                    event.target.value = '';
                  }} />
              </label>}
              {slot.state === 'ready' && <Thumbnail photo={slot.photo} label={shot.title} />}
              <p role="status">{slot.state === 'reading' ? 'Finding the sheet…' : slot.state === 'ready' && !problem ? `${slot.markers.length} of ${SHEET_MARKERS.length} squares read`
                : slot.state === 'empty' && sample ? 'Drawing this photo…' : ''}</p>
              {problem && <p className="photo-problem">{problem}</p>}
            </section>;
          })}
        </div>
      </>}

      {step === 2 && ready && cameras && <Marking
        photos={ready.map(slot => slot.photo)} cameras={cameras} active={active} setActive={setActive} dots={dots} setDots={setDots}
        lines={lines} arm={arm} problem={placeProblem} edge={edge} fits={fits} units={units}
        onEdge={(photo, line, side, at) => setEdited(now => ({ ...now, [`${photo}:${lines[line]!.id}:${side}`]: at }))}
        onReset={() => setEdited(now => Object.fromEntries(Object.entries(now).filter(([key]) => !key.startsWith(`${active}:`))))} />}

      {step === 3 && <Review reference={reference} lines={lines} fits={fits} arm={arm} edge={edge} units={units} truth={sample?.truth} />}
    </div>

    <div className="photo-foot">
      {leaving ? <div className="photo-leave" role="alertdialog" aria-label="Discard the photos?">
        <p>Close and discard the photos? Nothing has been put in the table yet.</p>
        <button type="button" autoFocus onClick={() => setLeaving(false)}>Keep working</button>
        <button type="button" onClick={onClose}>Discard and close</button>
      </div> : <>
        <p className="photo-quiet" id={`${id}-blocked`} role="status">{live ? '' : blocked}</p>
        <div className="dialog-actions">
          {step > 0 && <button type="button" onClick={() => { setQueue([]); setStep(step - 1); }}>Back</button>}
          {step < 3
            ? <button type="button" className="primary" disabled={live || blocked !== ''} aria-describedby={`${id}-blocked`} onClick={() => setStep(step + 1)}>Next</button>
            : <button type="button" className="primary" disabled={!canFill} onClick={() => {
              onFill(filledValues(arm!, fits));
              onClose();
            }}>Fill the table</button>}
        </div>
      </>}
    </div>
  </dialog>;
}

/** The photos, by their short names, in which either edge of a line is as asked. */
const photosWhere = (edge: EdgeAt, line: number, asked: (mark: EdgeMark | null) => boolean): string =>
  SHOTS.filter((_, i) => [0, 1].some(side => asked(edge(i, line, side)))).map(shot => shot.short).join(', ');
const outOf = (edge: EdgeAt, line: number) => photosWhere(edge, line, mark => mark === null);
const unfoundIn = (edge: EdgeAt, line: number) => photosWhere(edge, line, mark => mark?.found === false);

function Thumbnail({ photo, label }: { photo: Photo; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const full = document.createElement('canvas');
    full.width = photo.width;
    full.height = photo.height;
    const whole = full.getContext('2d'), small = canvas.current?.getContext('2d');
    if (!whole || !small) return;
    whole.putImageData(new ImageData(new Uint8ClampedArray(photo.data), photo.width, photo.height), 0, 0);
    small.drawImage(full, 0, 0, canvas.current!.width, canvas.current!.height);
  }, [photo]);
  return <canvas ref={canvas} className="photo-thumb" width={240} height={Math.round(240 * photo.height / photo.width)} role="img" aria-label={`The photo ${label.toLowerCase()}`} />;
}

interface MarkingProps {
  photos: Photo[]; cameras: Camera[]; active: number; setActive: (index: number) => void;
  dots: Pair[]; setDots: (dots: Pair[]) => void;
  lines: Line[]; arm: Dots | null; problem: string; units: Units; fits: LineFit[];
  edge: EdgeAt;
  onEdge: (photo: number, line: number, side: number, at: Pixel) => void;
  onReset: () => void;
}

const DOT_NAMES = ['Wrist dot', 'Elbow-end dot'] as const;

/** Room left round each mark to move it, as a share of the photo. */
const ROOM = 0.03;

/** The part of a photo with the sheet, what lies on it, the marks and wherever the given lines'
 * edges can be, so the arm is shown large. */
function aroundArm(camera: Camera, photo: Photo, arm: Dots, distances: readonly number[], marks: readonly Pixel[]): Crop {
  const room = ROOM * Math.max(photo.width, photo.height);
  const box = (from: number, to: number, side: number) => [from, to].flatMap(x => [-side, side].flatMap(y => [0, 100].map((z): V3 => [x, y, z])));
  const places = [...box(-10, 270, 105), ...distances.flatMap(at => box(at - 10, at + 10, REACH_MM)).map(arm.frame.onSheet)];
  const corners = [...marks.flatMap(([u, v]): Pixel[] => [[u - room, v - room], [u + room, v + room]]), ...places.map(place => project(camera, place)).filter((point): point is Pixel => point !== null)];
  const span = (axis: 0 | 1, limit: number): [number, number] => {
    const values = corners.map(point => point[axis]);
    const low = Math.max(0, Math.floor(Math.min(...values))), high = Math.min(limit, Math.ceil(Math.max(...values)) + 1);
    return high - low > limit / 4 ? [low, high - low] : [0, limit];
  };
  const [x, width] = span(0, photo.width), [y, height] = span(1, photo.height);
  return { x, y, width, height };
}

/** One photo at a time, with its two dots and, once every photo has them, the arm's edges. */
function Marking({ photos, cameras, active, setActive, dots, setDots, lines, arm, problem, units, fits, edge, onEdge, onReset }: MarkingProps) {
  const id = useId();
  const photo = photos[active]!, camera = cameras[active]!, pair = dots[active]!;
  const missing = !pair[0] ? 0 : !pair[1] ? 1 : null;
  const place = (dot: number, at: Pixel) => {
    const next = dots.map((item, i): Pair => i === active ? [dot === 0 ? at : item[0], dot === 1 ? at : item[1]] : item);
    setDots(next);
    // On to the next photo once this one has both.
    if (missing !== null && next[active]![0] && next[active]![1]) {
      const unmarked = next.findIndex(item => !item[0] || !item[1]);
      if (unmarked >= 0) setActive(unmarked);
    }
  };

  const handles: Handle[] = pair.flatMap((at, dot) => at ? [{ key: `dot-${dot}`, label: DOT_NAMES[dot]!, at, kind: 'dot' as const, move: (to: Pixel) => place(dot, to) }] : []);
  const strokes: Stroke[] = [];
  if (arm) {
    lines.forEach((line, k) => {
      const name = `Line at ${units.text('length', line.distanceMm)}`;
      strokes.push({ key: `line-${line.id}`, kind: 'guide', points: lineAcross(camera, arm, line.distanceMm) });
      for (const side of [0, 1]) {
        const mark = edge(active, k, side);
        if (mark) handles.push({ key: `edge-${line.id}-${side}`, label: `${name}, ${side ? 'second' : 'first'} edge${mark.found ? '' : ', not found'}`, at: mark.at, unfound: !mark.found, kind: 'edge', tone: k % 5, move: to => onEdge(active, k, side, to) });
      }
    });
    for (const fit of fits) {
      const points = Array.from({ length: 49 }, (_, i) => {
        const turn = i * Math.PI / 24;
        return project(camera, arm.frame.onSheet([fit.distanceMm, fit.oval.y + fit.oval.a * Math.cos(turn), fit.oval.z + fit.oval.b * Math.sin(turn)]));
      }).filter((point): point is Pixel => point !== null);
      strokes.push({ key: `oval-${fit.id}`, kind: fit.missMm > DISAGREE_MM ? 'doubt' : 'oval', points });
    }
  }
  const crop = arm ? aroundArm(camera, photo, arm, lines.filter((_, k) => edge(active, k, 0)).map(line => line.distanceMm), handles.map(handle => handle.at))
    : { x: 0, y: 0, width: photo.width, height: photo.height };
  const doubted = fits.filter(fit => fit.missMm > DISAGREE_MM);
  const unfound = lines.flatMap((line, k) => {
    const where = unfoundIn(edge, k);
    return where ? [`${units.text('length', line.distanceMm)} (${where})`] : [];
  });
  const out = arm ? lines.flatMap((line, k) => {
    const where = outOf(edge, k);
    return where ? [`${units.text('length', line.distanceMm)} (${where})`] : [];
  }) : [];

  return <div className="photo-marking">
    <div className="photo-tabs" role="group" aria-label="Photo shown">
      {SHOTS.map((shot, i) => <button key={shot.title} type="button" aria-pressed={i === active} onClick={() => setActive(i)}>
        {shot.short}{dots[i]![0] && dots[i]![1] ? <span aria-label=", both dots marked"> ✓</span> : null}
      </button>)}
    </div>
    <PhotoStage key={active} photo={photo} crop={crop} label={`${SHOTS[active]!.title}, with its marks`} handles={handles} strokes={strokes}
      onPick={missing !== null ? at => place(missing, at) : undefined} />
    {/* Below the photo, in a space of its own: these lines come and go while a mark is dragged, and must not move the photo under the pointer. */}
    <div className="photo-notes">
      <div className="photo-say">
        {missing !== null ? <>
          <p id={`${id}-say`} role="status">Click the {missing === 0 ? 'dot on the wrist crease' : 'second dot, toward the elbow'} in this photo.</p>
          <button type="button" onClick={() => place(missing, [crop.x + crop.width / 2, crop.y + crop.height / 2])}>Put it in the middle, to move with the arrow keys</button>
        </> : arm ? <>
          <p role="status">Drag each mark onto the edge of the arm, or select it and use the arrow keys. The ovals show what the app reads.</p>
          <button type="button" onClick={onReset}>Guess this photo’s edges again</button>
        </> : <p role="status">{problem || 'Now mark the dots in the other photos.'}</p>}
      </div>
      {arm?.moved && <p className="photo-problem" role="alert">The dots do not meet: the arm moved between photos, or a dot is marked in the wrong place. Check the dots, or take the three photos again.</p>}
      {!arm?.moved && doubted.length > 0 && <p className="photo-problem">The photos disagree at {doubted.map(fit => units.text('length', fit.distanceMm)).join(', ')}. Check the marks on that line in each photo.</p>}
      {unfound.length > 0 && <p className="photo-problem">Edges not found at {unfound.join(', ')}. Move each mark with a “?” onto the edge of the arm. A line is filled only with both edges marked in all three photos. If the table shows behind the arm there, lay white paper on it and take the three photos again.</p>}
      {out.length > 0 && <p className="photo-problem">Out of the photo at {out.join(', ')}, so not filled. Take that photo again with more of the arm in view, or give the reading another distance in the table.</p>}
    </div>
  </div>;
}

function Review({ reference, lines, fits, arm, edge, units, truth }: {
  reference: MeasuredReference; lines: Line[]; fits: LineFit[]; arm: Dots | null; edge: EdgeAt; units: Units;
  /** A sample arm's true sizes, to judge the photos by. */
  truth?: SamplePhotos['truth'];
}) {
  const length = (mm: number | null) => mm === null ? '–' : units.text('length', mm);
  const offs = truth && arm && !arm.moved ? agreedFits(fits).map(fit => Math.abs(fit.circumferenceMm - truth(fit.distanceMm).circumferenceMm)) : [];
  return <div className="photo-review">
    {arm && <p className={arm.moved ? 'photo-problem' : 'photo-good'} role="status">{arm.moved
      ? 'Movement check: the arm moved between photos, so nothing can be filled. Go back and check the dots, or take the photos again.'
      : 'Movement check passed: the arm stayed still between photos.'}</p>}
    {offs.length > 0 && <p className="photo-good">This sample arm’s true sizes are known: the way round read from the photos is within {units.text('length', Math.ceil(Math.max(...offs)))} of the truth on {offs.length === 1 ? 'the one line' : `all ${offs.length} lines`} read.</p>}
    <table>
      <caption>Photos against what is in the table{truth ? ' and the true sizes' : ''}, around and across</caption>
      <thead><tr><th scope="col">From wrist</th><th scope="col">Photos: around</th>{truth && <th scope="col">True: around</th>}<th scope="col">In table: around</th><th scope="col">Photos: width</th>{truth && <th scope="col">True: width</th>}<th scope="col">In table: width</th><th scope="col">Result</th></tr></thead>
      <tbody>
        {lines.map((line, k) => {
          const out = outOf(edge, k);
          const fit = fits.find(item => item.id === line.id), reading = reference.readings.find(item => item.id === line.id)!;
          const around = fit ? Math.round(fit.circumferenceMm) : null, width = fit ? Math.round(fit.widthMm) : null;
          const unsure = fit && fit.missMm > DISAGREE_MM;
          const retake = fit && !unsure ? disagreements({ ...reading, distanceMm: line.distanceMm, photo: { distanceMm: line.distanceMm, circumferenceMm: around!, widthMm: width!, used: reading.photo?.used ?? [] } }) : [];
          const taped = (reading.circumferenceMm !== null && !isFromPhoto(reading, 'around')) || (reading.widthMm !== null && !isFromPhoto(reading, 'width'));
          const result = out ? `Not filled: out of the photo (${out})` : !fit ? 'Not filled: not marked in all three photos' : unsure ? 'Not filled: the photos disagree' : retake.length ? 'Take this reading again'
            : taped ? 'Agrees with the tape' : truth ? 'Ready to fill' : 'No tape reading to check it';
          return <tr key={line.id} data-flag={retake.length || unsure ? true : undefined}>
            <th scope="row">{length(line.distanceMm)}</th>
            <td>{length(around)}</td>{truth && <td>{length(Math.round(truth(line.distanceMm).circumferenceMm))}</td>}<td>{length(reading.circumferenceMm)}</td>
            <td>{length(width)}</td>{truth && <td>{length(Math.round(truth(line.distanceMm).widthMm))}</td>}<td>{length(reading.widthMm)}</td>
            <td>{result}</td>
          </tr>;
        })}
      </tbody>
    </table>
    <p className="photo-quiet">A size you typed stays as it is; the photos fill the empty ones and replace earlier photo values. Where the two are more than {units.text('length', RETAKE_MM)} apart, take that reading again. A tape round a few lines is the check that the photos are right.</p>
  </div>;
}
