import { progressAt, samplePose, type Clip, type Cue } from './clip.ts';
import { drawCue } from './effects.ts';
import type { Look } from './look.ts';
import { PixelBuffer } from './pixels.ts';
import { drawPoco, GRID, type Anchors } from './poco.ts';
import type { Pose } from './pose.ts';

export interface ActiveCue { cue: Cue; progress: number }

const BEHIND = new Set<string>(['moon', 'dust', 'sparkle', 'hole', 'dirt', 'bigkeys', 'keyboard', 'trail']);
const poco = new PixelBuffer(GRID, GRID);

export function cuesAt(clip: Clip, seconds: number): ActiveCue[] {
  const k = progressAt(clip, seconds);
  return clip.cues.filter(c => k >= c.from && k <= c.to).map(cue => ({ cue, progress: (k - cue.from) / (cue.to - cue.from) }));
}

/** Draws Poco with effects behind and in front. `seconds` keeps the tail and effects moving. */
export function drawScene(buf: PixelBuffer, pose: Pose, cues: ActiveCue[], look: Look, seconds: number, seed: number): Anchors {
  poco.clear();
  const anchors = drawPoco(poco, pose, look, seconds);
  const context = { seed, facing: pose.facing, ink: look.ink, seconds, steps: [pose.stepL + Math.max(0, pose.pawL), pose.stepR + Math.max(0, pose.pawR)] as const };
  const draw = (behind: boolean) => {
    for (const { cue, progress } of cues) if (BEHIND.has(cue.kind) === behind) drawCue(buf, cue, progress, anchors, context);
  };
  draw(true);
  buf.draw(poco);
  draw(false);
  return anchors;
}

export function drawClip(buf: PixelBuffer, clip: Clip, seconds: number, look: Look, seed: number): Anchors {
  return drawScene(buf, samplePose(clip, seconds), cuesAt(clip, seconds), look, seconds, seed);
}
