// The workspace tests run without WebGL, so they replace SceneController with this stand-in.
// Every public SceneController method has a no-op default below, and a test overrides only the calls it checks.
// The defaults are typed against SceneController, so a method added there fails the typecheck here until it has a default.
import type { SceneController } from '../precision/SceneController';

type SceneMethod = {
  [K in keyof SceneController]: SceneController[K] extends (...args: never[]) => unknown ? K : never;
}[keyof SceneController];

const idle = () => {};

const defaults: Record<SceneMethod, (...args: never[]) => unknown> = {
  pin: () => idle,
  project: () => null,
  onPlane: () => null,
  setPoses: idle,
  setJoint: idle,
  setRelations: idle,
  setCenterOfMass: idle,
  setGraspPoint: idle,
  setWiring: idle,
  setFit: idle,
  setPinning: idle,
  setPin: idle,
  frameRegion: idle,
  setParts: idle,
  setGhosts: idle,
  setResult: idle,
  setStudyMarks: idle,
  setLayout: idle,
  setFloorPlacing: idle,
  floorAt: () => null,
  setPicking: idle,
  setFilter: idle,
  setSelected: idle,
  setDimensions: idle,
  setSketch: idle,
  setGlyphs: idle,
  setRevolve: idle,
  setSketchLabels: idle,
  setExploded: idle,
  setMeasure: idle,
  setHand: idle,
  setWorn: idle,
  lookAtWorn: idle,
  setSurroundings: idle,
  setHips: idle,
  fit: idle,
  showArea: idle,
  reveal: idle,
  uncover: idle,
  frameBox: idle,
  setView: idle,
  setMatePicking: idle,
  setPlacing: idle,
  aimClient: () => null,
  snapshot: () => undefined,
  dispose: idle,
};

// Each test passes its own spies as overrides and, when it needs them, a callback for the events the workspace hands the scene.
export function sceneStandIn(overrides: Partial<Record<SceneMethod, unknown>> = {}, onCreate: (events: unknown) => void = () => {}) {
  return class SceneStandIn {
    constructor(_canvas: unknown, events: unknown) {
      onCreate(events);
      Object.assign(this, defaults, overrides);
    }
  };
}
