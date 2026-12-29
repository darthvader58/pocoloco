export type View = 'front' | 'side' | 'curl' | 'belly' | 'back' | 'round';

/**
 * Everything that can move. Offsets (X, Y) are in pixels, where negative Y is up.
 * Tilts, ears and paws run from -1 to 1. The rest runs from 0 to 1 unless noted.
 */
export interface Pose {
  view: View;
  facing: 1 | -1;
  bodyY: number;
  /** Side view: positive puts the chest down, negative lifts it. Front view: sways sideways. */
  lean: number;
  /** Positive is squashed, negative is stretched. */
  squash: number;
  sit: number;
  lie: number;
  headX: number;
  headY: number;
  headTilt: number;
  earL: number;
  earR: number;
  /** 1 open, 0 closed, -1 happy arches. */
  eyeOpen: number;
  eyeSize: number;
  lookX: number;
  lookY: number;
  mouth: number;
  tongue: number;
  pawL: number;
  pawR: number;
  /** How high a front paw stands, for standing on things. Side view only. */
  stepL: number;
  stepR: number;
  /** Side view: spreads the front paws. */
  apart: number;
  hindL: number;
  hindR: number;
  /** How hard the tail wags. 1 is content, 2 is thrilled, 0 is still. */
  wag: number;
  haloX: number;
  haloY: number;
  haloTilt: number;
  cloud: number;
  heat: number;
  blush: number;
  /** Round view: which way Poco stands, in full turns. 0 is to the right, 0.25 towards you, 0.5 to the left. */
  turn: number;
  /** Round view: how far the spine curls towards the side it turns to. */
  bend: number;
  /** Round view: how far Poco has rolled over, in full turns. The hips are behind by `twist`. */
  roll: number;
  twist: number;
  /** Round view: spins the face like a wheel, in full turns. */
  headRoll: number;
  /** Round view: rolls the head along with the body, in full turns. */
  headOver: number;
  /** Round view: 1 points the nose at the ground, -1 at the sky. */
  nod: number;
  /** Round view: 0 keeps the face towards you, 1 looks where the neck points. */
  ahead: number;
  /** Round view: 1 folds the front paws at the wrist. */
  fold: number;
  /** Round view: moves everything sideways, in pixels. */
  shiftX: number;
  /** Round view: 1 looks down on Poco from higher up, so that a curled body shows. */
  above: number;
  /** Round view: turns only the head, in full turns, towards the side Poco turns to. */
  headTurn: number;
}

export const REST: Pose = {
  view: 'front', facing: 1,
  bodyY: 0, lean: 0, squash: 0, sit: 1, lie: 0,
  headX: 0, headY: 0, headTilt: 0, earL: 0, earR: 0,
  eyeOpen: 1, eyeSize: 1, lookX: 0, lookY: 0,
  mouth: 0, tongue: 0, pawL: 0, pawR: 0, stepL: 0, stepR: 0, apart: 0, hindL: 0, hindR: 0,
  wag: 1, haloX: 0, haloY: 0, haloTilt: 0,
  cloud: 0, heat: 0, blush: 0,
  turn: 0, bend: 0, roll: 0, twist: 0, headRoll: 0, headOver: 0, nod: 0, ahead: 0, fold: 0, shiftX: 0, above: 0, headTurn: 0,
};

/** Blends two poses. The view and direction cannot blend, so they switch halfway. */
export function mixPose(a: Pose, b: Pose, k: number): Pose {
  const near = k >= 0.5 ? b : a;
  const out: Pose = { ...near };
  for (const key of Object.keys(REST) as (keyof Pose)[]) {
    if (key === 'view' || key === 'facing') continue;
    out[key] = a[key] + (b[key] - a[key]) * k;
  }
  return out;
}

/** What the round view counts in full turns. */
const SPINS = ['turn', 'roll', 'headRoll', 'headOver', 'headTurn'] as const;

/** Takes off the whole turns Poco has made, so that the way to `next` is the short one. */
export function unwind(pose: Pose, next: Pose): Pose {
  const out = { ...pose };
  for (const key of SPINS) out[key] -= Math.round(pose[key] - next[key]);
  return out;
}

/** From one trick to the next. The views that do not turn leave the turning to the other side. */
export function passPose(a: Pose, b: Pose, k: number): Pose {
  const out = mixPose(a, b, k);
  if ((a.view === 'round') !== (b.view === 'round')) for (const key of SPINS) out[key] = (a.view === 'round' ? a : b)[key];
  return out;
}
