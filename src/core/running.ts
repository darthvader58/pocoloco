import type { Clip, Key } from './clip.ts';
import type { Pose } from './pose.ts';

export const RUN_STYLES = ['trot', 'gallop', 'prance', 'classic'] as const;
export type RunStyle = typeof RUN_STYLES[number];
/** `speed` is 1 for the usual pace, and 2 for twice as fast. */
export interface Running { style: RunStyle; speed: number }

/** One round of steps. It ends the way it began, so that it can go on and on. */
const round = (...steps: [at: number, pose: Partial<Pose>][]): Key[] => [...steps, [1, steps[0]![1]] as const].map(([at, pose]) => ({ at, pose }));
/** Two rounds, because effects such as dust need a little longer than one. `seconds` is for both. */
const run = (name: string, seconds: number, always: Partial<Pose>, keys: Key[], cues: Clip['cues'] = []): Clip => ({
  id: 'run', name, group: 'alone', seconds, loop: true,
  keys: [{ at: 0, pose: { view: 'side', sit: 0, ...always } }],
  cycles: [{ from: 0, to: 1, times: 2, keys }],
  cues,
});

/** How Poco gets from one place to another, at the usual pace. These are not tricks, so they are not in the animation picker. */
export const RUNS: Record<RunStyle, Clip> = {
  // Opposite legs move together. The ears are half a beat late, which makes them look soft.
  trot: run('Happy trot', 1, { wag: 2.2, mouth: 0.55, tongue: 0.45, eyeSize: 1.12 }, round(
    [0, { pawL: 0.75, pawR: -0.65, hindL: -0.7, hindR: 0.7, bodyY: 0, squash: 0.22, lean: 0.12, headX: 0, headY: 1.5, headTilt: 0.05, earL: 0.55, earR: 0.55, haloY: -2 }],
    [0.25, { pawL: 0.35, pawR: 0.3, hindL: 0.3, hindR: 0.1, bodyY: -5, squash: -0.12, lean: -0.08, headX: 0.6, headY: -1, headTilt: -0.05, earL: -0.1, earR: -0.1, haloY: 1 }],
    [0.5, { pawL: -0.65, pawR: 0.75, hindL: 0.7, hindR: -0.7, bodyY: 0, squash: 0.22, lean: 0.12, headX: 0, headY: 1.5, headTilt: 0.05, earL: 0.55, earR: 0.55, haloY: -2 }],
    [0.75, { pawL: 0.3, pawR: 0.35, hindL: 0.1, hindR: 0.3, bodyY: -5, squash: -0.12, lean: -0.08, headX: 0.6, headY: -1, headTilt: -0.05, earL: -0.1, earR: -0.1, haloY: 1 }],
  )),
  // Like a rocking horse: push off, fly, land on the front paws, gather the hind legs.
  gallop: run('Puppy gallop', 1.24, { wag: 2.4, mouth: 0.7, eyeSize: 1.16 }, round(
    [0, { pawL: 0.5, pawR: 0.3, hindL: -1, hindR: -0.75, bodyY: -2, lean: -0.75, squash: -0.1, headX: 0, headY: 0, headTilt: -0.22, earL: 0, earR: 0, tongue: 0.4, haloY: 0, haloTilt: -0.2 }],
    [0.25, { pawL: 1.15, pawR: 0.9, hindL: -1.2, hindR: -0.95, bodyY: -9, lean: -0.1, squash: -0.3, headX: 2, headY: -1, headTilt: -0.05, earL: 0.5, earR: 0.5, tongue: 0.8, haloY: 2, haloTilt: 0 }],
    [0.5, { pawL: 0.1, pawR: -0.35, hindL: -0.3, hindR: 0.1, bodyY: -3, lean: 0.75, squash: 0.05, headX: 1, headY: 2, headTilt: 0.2, earL: 1, earR: 1, tongue: 0.9, haloY: -3, haloTilt: 0.3 }],
    [0.76, { pawL: -0.9, pawR: -0.7, hindL: 1, hindR: 0.75, bodyY: 0, lean: 0.1, squash: 0.4, headX: -1, headY: 2, headTilt: 0.05, earL: 0.4, earR: 0.4, tongue: 0.5, haloY: -1, haloTilt: 0.1 }],
  ), [{ kind: 'dust', from: 0, to: 1, anchor: 'floor' }]),
  // Nose up, eyes closed, and one high paw after the other.
  prance: run('Proud prance', 1.72, { wag: 1.6, eyeOpen: -1, blush: 0.5, headTilt: -0.32, headX: -2 }, round(
    [0, { pawL: 0.55, pawR: -0.3, stepL: 0.35, stepR: 0, hindL: -0.45, hindR: 0.45, bodyY: -1, lean: -0.4, squash: 0, headY: -2, earL: 0.1, earR: 0.1, haloX: -1, haloTilt: -0.2 }],
    [0.25, { pawL: 0.15, pawR: 0.1, stepL: 0, stepR: 0.1, hindL: 0, hindR: 0, bodyY: 0, lean: -0.3, squash: 0.15, headY: 0, earL: 0.3, earR: 0.3, haloX: 0, haloTilt: 0 }],
    [0.5, { pawL: -0.3, pawR: 0.55, stepL: 0, stepR: 0.35, hindL: 0.45, hindR: -0.45, bodyY: -1, lean: -0.4, squash: 0, headY: -2, earL: 0.1, earR: 0.1, haloX: 1, haloTilt: 0.2 }],
    [0.75, { pawL: 0.1, pawR: 0.15, stepL: 0.1, stepR: 0, hindL: 0, hindR: 0, bodyY: 0, lean: -0.3, squash: 0.15, headY: 0, earL: 0.3, earR: 0.3, haloX: 0, haloTilt: 0 }],
  )),
  // The run of the first versions. At the fastest speed it is just as it was then.
  classic: run('Classic run', 1.08, { wag: 2, mouth: 0.5, tongue: 0.5, eyeSize: 1.1 }, round(
    [0, { pawL: 1, pawR: 0.7, hindL: -1, hindR: -0.7, bodyY: -4, earL: 0.6, earR: 0.6 }],
    [0.5, { pawL: -0.8, pawR: -0.5, hindL: 0.8, hindR: 0.5, bodyY: 0, earL: 0.2, earR: 0.2 }],
  )),
};

/** The chosen run. A faster Poco takes quicker steps, and longer ones too, so the steps speed up less than Poco does. */
export function runOf({ style, speed }: Running): Clip {
  const clip = RUNS[style];
  return { ...clip, seconds: clip.seconds / Math.sqrt(speed) };
}
