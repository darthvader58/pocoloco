import type { Clip } from './clip.ts';
import type { Often, Settings } from './settings.ts';

/** 1 Poco's own ideas, 2 cursor and typing, 3 news from your agents and commands, 4 touch, 5 reminders. Higher interrupts lower. */
export type Level = 1 | 2 | 3 | 4 | 5;
export interface Playing { clip: Clip | null; startedAt: number; level: Level | 0; seed: number }
export interface Surroundings {
  hour: number;
  idleSeconds: number;
  canRoam: boolean;
  /** You are hovering over Poco, so this is not the moment for Poco's own ideas. */
  attended?: boolean;
}

/** What a sleeping Poco looks like. Not a trick, so it is not in the animation picker. */
export const SLEEP: Clip = {
  id: 'sleep', name: 'Sleep', group: 'alone', seconds: 4, loop: true,
  keys: [
    { at: 0, pose: { view: 'curl', eyeOpen: 0, wag: 0, squash: 0 } },
    { at: 0.5, pose: { squash: -0.5, headY: -0.6 } },
    { at: 1, pose: { squash: 0, headY: 0 } },
  ],
  cues: [{ kind: 'zzz', from: 0, to: 1, anchor: 'head' }],
};

/** How Poco gets from one place to another. Not in the animation picker either. */
export const RUN: Clip = {
  id: 'run', name: 'Run', group: 'alone', seconds: 0.7, loop: true,
  keys: [{ at: 0, pose: { view: 'side', sit: 0, wag: 2, mouth: 0.5, tongue: 0.5, eyeSize: 1.1 } }],
  cycles: [{ from: 0, to: 1, times: 2, keys: [
    { at: 0, pose: { pawL: 1, pawR: 0.7, hindL: -1, hindR: -0.7, bodyY: -4, earL: 0.6, earR: 0.6 } },
    { at: 0.5, pose: { pawL: -0.8, pawR: -0.5, hindL: 0.8, hindR: 0.5, bodyY: 0, earL: 0.2, earR: 0.2 } },
    { at: 1, pose: { pawL: 1, pawR: 0.7, hindL: -1, hindR: -0.7, bodyY: -4, earL: 0.6, earR: 0.6 } },
  ] }],
  cues: [],
};

const NOT_IDEAS = new Set(['treasure', 'dream-run', 'nap-circles']);
const GOD_IDEAS = new Set(['halo-slip', 'cloud-ride', 'golden-blessing']);
const WEIGHT: Record<Often, number> = { rare: 0.3, normal: 1, often: 3 };
const NAP_AFTER = 300;
const AWAKE = 5;

/** Whether Poco may do this without being asked. Only these can be made rare or frequent. */
export const isIdea = (clip: Clip): boolean => !clip.loop && (clip.group === 'alone' ? !NOT_IDEAS.has(clip.id) : GOD_IDEAS.has(clip.id));

/** Decides what Poco does. Times are in milliseconds. */
export class Brain {
  private readonly clips: Map<string, Clip>;
  private readonly settings: () => Settings;
  private readonly random: () => number;
  private now: Playing = { clip: null, startedAt: 0, level: 0, seed: 1 };
  private endsAt = Infinity;
  private nextIdea: number | null = null;
  private nextDream = 0;
  private lastIdea = '';
  private napping = false;
  asleep = false;

  constructor(o: { clips: Map<string, Clip>; settings: () => Settings; random: () => number }) {
    this.clips = o.clips;
    this.settings = o.settings;
    this.random = o.random;
  }

  private allowed(id: string): Clip | null {
    const clip = this.clips.get(id);
    return clip && this.settings().animations[id]?.on !== false ? clip : null;
  }

  private start(clip: Clip, level: Level, now: number): void {
    this.now = { clip, startedAt: now, level, seed: Math.floor(this.random() * 1000) + 1 };
    this.endsAt = clip.loop ? Infinity : now + clip.seconds * 1000;
  }

  private rest(now: number): void {
    this.now = { clip: null, startedAt: now, level: 0, seed: this.now.seed };
    this.endsAt = Infinity;
    this.planIdea(now);
  }

  private between(lo: number, hi: number): number {
    return (lo + this.random() * (hi - lo)) * 1000;
  }

  private planIdea(now: number): void {
    this.nextIdea = now + (this.settings().calm ? this.between(120, 240) : this.between(20, 60));
  }

  /** Returns false if the animation is off, unknown, or something more important is playing. */
  play(id: string, level: Level, now: number): boolean {
    const clip = this.allowed(id);
    return clip !== null && this.perform(clip, level, now);
  }

  /** Like `play`, for movements that are not tricks. */
  perform(clip: Clip, level: Level, now: number): boolean {
    if (this.now.level > level) return false;
    if (this.now.clip === clip && now < this.endsAt) { this.now.level = level; return true; }
    if (level === 4) this.asleep = this.napping = false;
    this.start(clip, level, now);
    return true;
  }

  /** Plays an animation right away, whatever its settings. Loops stop after a few seconds. */
  preview(id: string, now: number): void {
    const clip = this.clips.get(id);
    if (!clip) return;
    this.asleep = this.napping = false;
    this.start(clip, 1, now);
    if (clip.loop) this.endsAt = now + Math.max(4, clip.seconds * 2) * 1000;
  }

  /** The animation playing now, or an empty string at rest. */
  get current(): string { return this.now.clip?.id ?? ''; }

  /** How important the running animation is. Tricks that were asked for are at 1, and 0 means rest. */
  get level(): Level | 0 { return this.now.level; }

  /** Ends the animation if it is the one playing. */
  stop(id: string): void {
    if (this.now.clip?.id === id) this.endsAt = -Infinity;
  }

  tick(now: number, c: Surroundings): Playing {
    this.nextIdea ??= now + (this.settings().calm ? this.between(120, 240) : this.between(20, 60));
    if (now >= this.endsAt) this.finish(now);
    if (c.attended && this.nextIdea < now + 4000) this.nextIdea = now + this.between(4, 12);
    if ((this.asleep || this.napping) && c.idleSeconds < AWAKE) {
      this.asleep = this.napping = false;
      if (this.now.level <= 1) this.rest(now);
    }
    if (this.now.clip === SLEEP && now >= this.nextDream) {
      this.nextDream = now + this.between(40, 120);
      const dream = this.allowed('dream-run');
      if (dream) this.start(dream, 1, now);
    }
    if (this.now.clip) return this.now;

    if (this.asleep) this.start(SLEEP, 1, now);
    else if (c.idleSeconds >= NAP_AFTER && this.allowed('nap-circles')) {
      this.napping = true;
      this.start(this.allowed('nap-circles')!, 1, now);
    } else if (now >= this.nextIdea) {
      const idea = this.think(c);
      if (idea) {
        this.lastIdea = idea.id;
        // A third of all digging finds something.
        this.start((idea.id === 'dig' && this.random() < 1 / 3 && this.allowed('treasure')) || idea, 1, now);
      } else this.planIdea(now);
    }
    return this.now;
  }

  private finish(now: number): void {
    const { clip, startedAt } = this.now;
    const completed = clip !== null && now >= startedAt + clip.seconds * 1000;
    this.rest(now);
    if (!clip || !completed) return;
    if (clip.id === 'nap-circles' && this.napping) {
      this.napping = false;
      this.asleep = true;
      this.nextDream = now + this.between(40, 120);
      return;
    }
    const follow = clip.id === 'raincloud' && this.allowed('shake-off');
    if (follow) this.start(follow, 1, now);
  }

  private think(c: Surroundings): Clip | null {
    const { animations, calm } = this.settings();
    const night = c.hour >= 21 || c.hour < 5;
    let ideas = [...this.clips.values()].filter(clip =>
      this.allowed(clip.id) && isIdea(clip)
      && (!clip.roam || (c.canRoam && !calm)));
    if (ideas.length > 1) ideas = ideas.filter(clip => clip.id !== this.lastIdea);
    const weights = ideas.map(clip => WEIGHT[animations[clip.id]?.often ?? 'normal'] * (clip.id === 'howl' && night ? 3 : 1));
    let left = this.random() * weights.reduce((a, b) => a + b, 0);
    return ideas.find((_clip, i) => (left -= weights[i]!) < 0) ?? ideas.at(-1) ?? null;
  }
}
