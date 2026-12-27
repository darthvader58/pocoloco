export type View = 'front' | 'side' | 'curl' | 'belly' | 'back';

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
}

export const REST: Pose = {
  view: 'front', facing: 1,
  bodyY: 0, lean: 0, squash: 0, sit: 1, lie: 0,
  headX: 0, headY: 0, headTilt: 0, earL: 0, earR: 0,
  eyeOpen: 1, eyeSize: 1, lookX: 0, lookY: 0,
  mouth: 0, tongue: 0, pawL: 0, pawR: 0, stepL: 0, stepR: 0, apart: 0, hindL: 0, hindR: 0,
  wag: 1, haloX: 0, haloY: 0, haloTilt: 0,
  cloud: 0, heat: 0, blush: 0,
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
