import type { Playing } from './brain.ts';
import { samplePose } from './clip.ts';
import type { Point } from './pixels.ts';
import { passPose, REST, unwind, type Pose } from './pose.ts';
import { cuesAt, type ActiveCue } from './scene.ts';

export interface StageInput {
  now: number;
  playing: Playing;
  /** The cursor, measured from Poco's head in picture pixels, or null if it cannot be read. */
  pointer: Point | null;
  eyeFollow: boolean;
  onCloud: boolean;
  /** You are hovering over Poco, or Poco is waiting for you to point somewhere. */
  keen?: boolean;
  /** How full Poco's belly is while breathing with you: 0 empty, 1 full. */
  breath: number | null;
}

/** `moving` is across the screen, `active` is on the spot, and `unseen` is behind a locked screen. */
export type Busy = 'moving' | 'active' | 'resting' | 'asleep' | 'unseen';

const STEP = { moving: 33, active: 50, resting: 125, asleep: 250, unseen: 1000 };
/** How long a picture stays, in milliseconds. Getting it onto the screen is what costs processor time. Behind a locked screen there are none. */
export const PICTURE = { moving: 66, active: 50, resting: 100, asleep: 500 } satisfies Record<Exclude<Busy, 'unseen'>, number>;

/** Milliseconds until Poco looks around again. Poco has to notice a hand quickly, and looking around is cheap. */
export function pace(busy: Busy, sinceCursorMoved: number): number {
  return sinceCursorMoved < 1500 ? Math.min(50, STEP[busy]) : STEP[busy];
}

const BLEND = 160;
const clamp = (v: number) => Math.min(1, Math.max(-1, v));

/** Turns "what is playing" into the pose to draw right now, with smooth changes in between. */
export class Stage {
  private look: Point = { x: 0, y: 0 };
  private cloud = 0;
  private keen = 0;
  private shown: Pose = REST;
  private from: Pose = REST;
  private key = '';
  private changedAt = -Infinity;
  private last = 0;

  frame(i: StageInput): { pose: Pose; cues: ActiveCue[]; seconds: number } {
    const { clip, startedAt } = i.playing, seconds = (i.now - startedAt) / 1000;
    const steps = Math.min(10, Math.max(0, (i.now - this.last) / 33));
    this.last = i.now;

    const key = clip ? `${clip.id}@${startedAt}` : '';
    const changed = key !== this.key;
    if (changed) {
      this.key = key;
      this.changedAt = i.now;
    }

    this.keen += ((i.keen ? 1 : 0) - this.keen) * (1 - 0.7 ** steps);
    let pose: Pose;
    if (clip) {
      pose = samplePose(clip, seconds);
      if (clip.id === 'breathe' && i.breath !== null) {
        pose.squash = 0.35 - 0.85 * i.breath;
        pose.headY = 1 - 3 * i.breath;
        pose.bodyY = -4 - 2 * i.breath;
        pose.earL = pose.earR = 0.3 * i.breath - 0.2;
      }
    } else {
      pose = this.resting(i, steps);
    }

    const goal = i.onCloud ? 1 : 0;
    this.cloud = Math.abs(goal - this.cloud) < 0.02 ? goal : this.cloud + (goal - this.cloud) * (1 - 0.8 ** steps);
    pose.cloud = Math.max(pose.cloud, this.cloud);

    // The way round is chosen once. The next trick may turn too while it blends in.
    if (changed) this.from = unwind(this.shown, pose);
    const k = (i.now - this.changedAt) / BLEND;
    if (k < 1) pose = passPose(this.from, pose, Math.max(0, k));
    this.shown = pose;
    return { pose, cues: clip ? cuesAt(clip, seconds) : [], seconds: i.now / 1000 };
  }

  private resting(i: StageInput, steps: number): Pose {
    const target = i.pointer && i.eyeFollow
      ? { x: clamp(i.pointer.x / 45), y: clamp(i.pointer.y / 45) }
      : { x: 0, y: 0 };
    const ease = 1 - 0.78 ** steps;
    this.look = { x: this.look.x + (target.x - this.look.x) * ease, y: this.look.y + (target.y - this.look.y) * ease };
    const { x, y } = Math.hypot(this.look.x, this.look.y) < 0.01 ? { x: 0, y: 0 } : this.look;
    // Blink about every 4 seconds, at slightly uneven times.
    const beat = Math.floor(i.now / 4000), inBeat = i.now % 4000, blinkAt = 500 + ((beat * 7919) % 2900);
    const blinking = inBeat >= blinkAt && inBeat < blinkAt + 130;
    return {
      ...REST, squash: Math.sin((i.now / 1000) * 2.1) * 0.13, eyeOpen: blinking ? 0 : 1,
      lookX: x, lookY: y, headX: x * 1.6, headY: y * 1.2 - this.keen,
      earL: this.keen * 0.35, earR: this.keen * 0.35, eyeSize: 1 + this.keen * 0.12, wag: 1 + this.keen,
    };
  }
}
