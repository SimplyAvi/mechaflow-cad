// @vitest-environment node
/// <reference types="node" />
/* The hand assist's pieces on the lifelike skin, on the small, median and large simulated hands (and one right hand):
 * that the device fits the body without a piece passing into the skin. The skin is posed exactly as the
 * view poses it, by linear-blend skinning, through the cup grab's wrist and finger poses, and each piece's inner face is
 * held against the vertices that land under it. */
import { readFileSync } from 'node:fs';
import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AXIS_HEIGHT_MM } from '../armShape';
import './assist';
import { PIECE, poseAt } from './device';
import { boneSkinDepthMm, outsideOval, skinSpan } from './fit';
import { poseHand, toRadians } from './handShape';
import { fitBody, groupFrames, manifest, parseHandAssets, poseSkin } from './lifelike';
import { handScene, simAt } from './sim';
import { skinClearance } from './skin';
import { arm, assemblyFor } from './standardTestSupport';
import { inputsOf, standardDesign } from './standard';
import { forearmSections } from './view';

const file = (name: string) => { const bytes = readFileSync(new URL(`../../../public/hand/${name}`, import.meta.url)); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); };
const assets = parseHandAssets(file('skin.bin'), file('bones.bin'));

/** The skin may press into a lining by this much: the lining is soft TPU, and this is the cable check's own tolerance. */
const SOFT_MM = 0.5;
/** A vertex is under a ring when its bone is the one that moves it most. Where the finger bends, only a vertex its bone moves by at least this share counts:
 * nearer the joint the skin is blended with the next bone's and gathers when the joint bends, which no rigid ring spans. */
const FOLLOWS = 0.9;
/** The closure at which the finger is straight, the only one where every vertex its bone mostly moves counts: from a quarter closed
 * the skin beside a ring's knuckle end is shared with the next bone (up to 48% its weight) and gathers, so only the 90% rule holds there. */
const STRAIGHT = 0;
/** The cup grab's wrist angles and finger closures: the wrist's lowest in use, level, and raised as far as the wearer's figure. */
const WRISTS_DEG = [-28, 0, 20, 35] as const, CLOSURES = [0, 0.25, 0.5, 0.75, 1] as const;

const HANDS = [{ id: 'arm-01', size: 'small' }, { id: 'arm-12', size: 'median' }, { id: 'arm-24', size: 'large' }, { id: 'arm-14', size: 'right' }] as const;
/** Printed rings on neighbouring fingers must stay this far apart so one does not catch the next. */
const RING_APART_MM = 0.2;
const GROUP_OF = (digit: string, segment: number) => manifest.groups.indexOf(`${digit}${segment}`);

describe.each(HANDS)('the pieces on the $size simulated hand ($id)', ({ id }) => {
  const design = standardDesign(inputsOf(assemblyFor(arm(id)))!);
  const { layout } = design, { model } = layout;
  const reference = design.inputs.reference;
  const fitted = fitBody(assets, model, forearmSections(model, reference));

  it('keeps every ring’s lining and the back-of-hand lining outside the skin, posed through the whole cup grab', () => {
    const worst = { ring: Infinity, hand: Infinity }, seen = new Map<string, number>();
    for (const wristDeg of WRISTS_DEG) for (const closure of CLOSURES) {
      const posed = poseHand(model, poseAt(model, toRadians(wristDeg), closure));
      const frames = groupFrames(posed), skin = new Float32Array(fitted.vertexCount * 3);
      poseSkin(fitted, frames, skin);
      const own = (i: number, group: number) => { let sum = 0; for (let k = 0; k < 4; k++) if (fitted.group[i * 4 + k] === group) sum += fitted.weight[i * 4 + k]!; return sum; };
      const dominant = (i: number, group: number) => { let best = 0; for (let k = 1; k < 4; k++) if (fitted.weight[i * 4 + k]! > fitted.weight[i * 4 + best]!) best = k; return fitted.group[i * 4 + best] === group; };

      for (const ring of layout.rings) {
        const group = GROUP_OF(ring.digit, ring.segment);
        const back = frames[group]!.clone().invert();
        for (let i = 0; i < fitted.vertexCount; i++) {
          if (closure === STRAIGHT ? !dominant(i, group) : own(i, group) < FOLLOWS) continue;
          const p = new Vector3(skin[i * 3], skin[i * 3 + 1], skin[i * 3 + 2]).applyMatrix4(back);
          if (-p.x < ring.fromMm || -p.x > ring.fromMm + ring.lengthMm) continue;
          const c = ring.skinMm / 2 - Math.hypot(p.y, p.z), name = `${ring.digit} ${ring.role}`;
          worst.ring = Math.min(worst.ring, c);
          seen.set(name, (seen.get(name) ?? 0) + 1);
        }
      }

      const { handPiece, ulnar } = layout;
      const toHand = frames[1]!.clone().invert(), toPiece = new Matrix4().makeRotationZ(handPiece.turnRad).setPosition(handPiece.originX, 0, AXIS_HEIGHT_MM).invert();
      for (let i = 0; i < fitted.vertexCount; i++) {
        if (own(i, 1) < FOLLOWS) continue;
        const p = new Vector3(skin[i * 3], skin[i * 3 + 1], skin[i * 3 + 2]).applyMatrix4(toHand).applyMatrix4(toPiece);
        const u = ulnar * p.y, v = p.z;
        if (p.x < 0 || p.x > handPiece.lengthMm || (u < 0 && v < 0)) continue;
        const c = -outsideOval(handPiece.oval, u, v);
        worst.hand = Math.min(worst.hand, c);
      }
    }
    expect(worst.ring, 'a ring’s lining is passed by skin').toBeGreaterThan(-SOFT_MM);
    expect(worst.hand, 'the back-of-hand lining is passed by skin').toBeGreaterThan(-SOFT_MM);
    // Every ring was reached by skin vertices, so the test saw the skin it guards.
    for (const ring of layout.rings) expect(seen.get(`${ring.digit} ${ring.role}`) ?? 0, `skin vertices under the ${ring.digit} ${ring.role} ring`).toBeGreaterThan(0);
    expect(Number.isFinite(worst.hand)).toBe(true);
  });

  it('keeps each first ring apart from the first ring on the next finger through the cup grab', () => {
    const NEXT = [['index', 'middle'], ['middle', 'ring'], ['ring', 'little']] as const;
    const first = (digit: string) => layout.rings.find(ring => ring.digit === digit && ring.role === 'guide')!;
    const scene = handScene(model, layout, design.tables, design.figures, design.inputs.settings);
    let least = Infinity, where = '';
    for (let i = 0; i <= 40; i++) {
      const at = scene.durationS * i / 40, { posed } = simAt(scene, at);
      for (const [a, b] of NEXT) {
        const one = first(a), two = first(b);
        const frames = groupFrames(posed), toOne = frames[GROUP_OF(a, one.segment)]!, toTwo = frames[GROUP_OF(b, two.segment)]!.clone().invert();
        for (let along = 0; along <= 8; along++) for (let k = 0; k < 72; k++) {
          const angle = 2 * Math.PI * k / 72;
          const p = new Vector3(-(one.fromMm + one.lengthMm * along / 8), one.outerMm / 2 * Math.cos(angle), one.outerMm / 2 * Math.sin(angle)).applyMatrix4(toOne).applyMatrix4(toTwo);
          // The distance from this point of one ring's outer face to the other ring's solid, a short cylinder along -x.
          const past = Math.max(two.fromMm + p.x, -p.x - (two.fromMm + two.lengthMm), 0), out = Math.hypot(p.y, p.z) - two.outerMm / 2;
          const gap = past === 0 ? out : out > 0 ? Math.hypot(past, out) : past;
          if (gap < least) { least = gap; where = `${a} and ${b} ${at.toFixed(1)} s into the grab`; }
        }
      }
    }
    expect(least, `first rings closest, ${where}, mm`).toBeGreaterThan(RING_APART_MM);
  });

  it('reads the same pass in plain words from the fit, which the standard’s check reports', () => {
    expect(skinClearance(layout, toRadians(35)).clearMm).toBeGreaterThan(-0.5);
    const check = design.figures.checks.find(item => item.id === 'nothing-through-skin')!;
    expect(check.pass).toBe(true);
    expect(check.text).toMatch(/made to lie on the skin of the straight finger/);
  });
});

describe('a ring’s size comes from the skin’s cross-section', () => {
  it('is the circle round the bone that holds the skin under the ring, which a middle finger’s wider-than-round section sets', () => {
    const { layout } = standardDesign(inputsOf(assemblyFor(arm('arm-12')))!);
    const ring = layout.rings.find(item => item.digit === 'middle' && item.role === 'guide')!;
    const span = skinSpan(layout.model, 'middle', 0, ring.fromMm, ring.lengthMm);
    expect(ring.boreMm - 2 * (PIECE.linerMm + PIECE.easeMm)).toBeCloseTo(20.9, 1);
    // The first rings sit past the web between fingers, so the index finger's first ring is round the finger; a ring over the web would measure the web's width, about 26 mm.
    const index = layout.rings.find(item => item.digit === 'index' && item.role === 'guide')!;
    expect(index.skinMm).toBeCloseTo(21.7, 1);
    // The old size, the mean of the finger's width and depth, is smaller than the skin where it is widest.
    const bone = layout.model.fingers.middle.segments[0];
    expect(ring.skinMm).toBeGreaterThan((bone.widthMm + bone.depthMm) / 2);
    // A point of the skin's own edge is on the skin; one a millimetre out is outside it.
    expect(boneSkinDepthMm(layout.model, 'middle', 0, { x: -ring.fromMm - ring.lengthMm / 2, y: 0, z: span.halfDepthMm + 1 })).toBeLessThan(0);
    expect(boneSkinDepthMm(layout.model, 'middle', 0, { x: -ring.fromMm - ring.lengthMm / 2, y: 0, z: 0 })).toBeGreaterThan(4);
  });
});
