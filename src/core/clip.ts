import { EFFECTS, PROPS, type EffectId, type PropId } from './effects.ts';
import type { Anchors } from './poco.ts';
import { mixPose, REST, type Pose } from './pose.ts';

export const GROUPS = ['touch', 'alone', 'god', 'helper'] as const;
export const ROAMS = ['dash', 'sniff', 'trot', 'drift', 'stick', 'peek', 'pounce', 'fetch'] as const;
export const SOUNDS = ['bark', 'howl', 'sneeze', 'squeak', 'thump'] as const;
export type Group = typeof GROUPS[number];
export type RoamId = typeof ROAMS[number];
export type SoundId = typeof SOUNDS[number];
export type Ease = 'linear' | 'smooth' | 'snap';

/** A moment in the animation. `at` runs from 0 (start) to 1 (end). Values not mentioned stay as they were. */
export interface Key { at: number; pose: Partial<Pose>; ease?: Ease }
/** A short movement repeated `times` times between `from` and `to`. It overrides the values it mentions. */
export interface Cycle { from: number; to: number; times: number; keys: Key[] }
export interface Cue { kind: EffectId | PropId; from: number; to: number; anchor: keyof Anchors }
export interface Clip {
  id: string;
  name: string;
  group: Group;
  seconds: number;
  loop: boolean;
  keys: Key[];
  cycles?: Cycle[];
  cues: Cue[];
  roam?: RoamId;
  sound?: { id: SoundId; at: number };
}

const ANCHORS: (keyof Anchors)[] = ['head', 'nose', 'belly', 'paws', 'mouth', 'crown', 'floor'];
const VIEWS = ['front', 'side', 'curl', 'belly', 'back', 'round'];

class Bad extends Error {}
const need = (ok: boolean, why: string): void => { if (!ok) throw new Bad(why); };
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const inRange = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;

function record(v: unknown, what: string, allowed: string[]): Record<string, unknown> {
  if (!isRecord(v)) throw new Bad(`${what} must be an object`);
  for (const k of Object.keys(v)) need(allowed.includes(k), `${what} has an unknown field "${k}"`);
  return v;
}

function checkKeys(raw: unknown, what: string): void {
  if (!Array.isArray(raw)) throw new Bad(`${what} must be a list`);
  need(raw.length >= 1 && raw.length <= 64, `${what} needs 1 to 64 entries`);
  let last = -1;
  for (const item of raw) {
    const key = record(item, what, ['at', 'pose', 'ease']);
    need(inRange(key['at'], 0, 1) && key['at'] > last, `${what}: "at" must rise from 0 to 1`);
    last = key['at'] as number;
    need(key['ease'] === undefined || ['linear', 'smooth', 'snap'].includes(key['ease'] as string), `${what}: unknown ease`);
    for (const [name, v] of Object.entries(record(key['pose'], `${what} pose`, Object.keys(REST)))) {
      if (name === 'view') need(VIEWS.includes(v as string), `unknown view "${String(v)}"`);
      else if (name === 'facing') need(v === 1 || v === -1, 'facing must be 1 or -1');
      else need(inRange(v, -40, 40), `"${name}" must be a number from -40 to 40`);
    }
  }
}

function checkWindow(o: Record<string, unknown>, what: string): void {
  need(inRange(o['from'], 0, 1) && inRange(o['to'], 0, 1) && o['from'] < o['to'], `${what}: "from" must come before "to"`);
}

function check(raw: unknown): Clip {
  const c = record(raw, 'clip', ['id', 'name', 'group', 'seconds', 'loop', 'keys', 'cycles', 'cues', 'roam', 'sound']);
  need(typeof c['id'] === 'string' && /^[a-z][a-z-]{1,30}$/.test(c['id']), 'id must be lowercase letters and dashes');
  need(typeof c['name'] === 'string' && c['name'].length >= 1 && c['name'].length <= 40, 'name must be 1 to 40 characters');
  need(GROUPS.includes(c['group'] as Group), 'unknown group');
  need(inRange(c['seconds'], 0.2, 30), 'seconds must be 0.2 to 30');
  need(typeof c['loop'] === 'boolean', 'loop must be true or false');
  checkKeys(c['keys'], 'keys');
  const cycles = c['cycles'] ?? [];
  if (!Array.isArray(cycles)) throw new Bad('cycles must be a list');
  need(cycles.length <= 8, 'at most 8 cycles');
  for (const item of cycles) {
    const cycle = record(item, 'cycle', ['from', 'to', 'times', 'keys']);
    checkWindow(cycle, 'cycle');
    need(inRange(cycle['times'], 1, 60), 'times must be 1 to 60');
    checkKeys(cycle['keys'], 'cycle keys');
  }
  if (!Array.isArray(c['cues'])) throw new Bad('cues must be a list');
  need(c['cues'].length <= 12, 'at most 12 cues');
  for (const item of c['cues']) {
    const cue = record(item, 'cue', ['kind', 'from', 'to', 'anchor']);
    checkWindow(cue, 'cue');
    need(([...EFFECTS, ...PROPS] as string[]).includes(cue['kind'] as string), `unknown cue "${String(cue['kind'])}"`);
    need(ANCHORS.includes(cue['anchor'] as keyof Anchors), `unknown anchor "${String(cue['anchor'])}"`);
  }
  need(c['roam'] === undefined || ROAMS.includes(c['roam'] as RoamId), 'unknown roam');
  if (c['sound'] !== undefined) {
    const s = record(c['sound'], 'sound', ['id', 'at']);
    need(SOUNDS.includes(s['id'] as SoundId) && inRange(s['at'], 0, 1), 'unknown sound');
  }
  return raw as Clip;
}

/** Checks untrusted animation data. Clips are data only, so a bad one can be skipped but never run code. */
export function parseClip(raw: unknown): { ok: true; clip: Clip } | { ok: false; reason: string } {
  try {
    return { ok: true, clip: check(raw) };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, reason: e.message };
    throw e;
  }
}

const filled = new WeakMap<Key[], Pose[]>();

/** Fills in the values each key leaves out with those of the key before it. */
function fullPoses(keys: Key[], base: Pose): Pose[] {
  const known = filled.get(keys);
  if (known) return known;
  let pose = base;
  const out = keys.map(k => (pose = { ...pose, ...k.pose }));
  filled.set(keys, out);
  return out;
}

function sampleKeys(keys: Key[], k: number, base: Pose): Pose {
  const poses = fullPoses(keys, base);
  let i = keys.length - 1;
  while (i > 0 && keys[i]!.at > k) i--;
  const next = keys[i + 1];
  if (!next || k < keys[i]!.at) return poses[i]!;
  let part = (k - keys[i]!.at) / (next.at - keys[i]!.at);
  const ease = keys[i]!.ease ?? 'smooth';
  if (ease === 'snap') part = 0;
  if (ease === 'smooth') part = part * part * (3 - 2 * part);
  return mixPose(poses[i]!, poses[i + 1]!, part);
}

/** How far through the clip we are, from 0 to 1. */
export function progressAt(clip: Clip, seconds: number): number {
  const k = Math.max(0, seconds) / clip.seconds;
  return clip.loop ? k % 1 : Math.min(1, k);
}

/** How long a repeated movement takes to start and to end, in seconds. */
const EDGE = 0.1;

export function samplePose(clip: Clip, seconds: number): Pose {
  const k = progressAt(clip, seconds), edge = EDGE / clip.seconds;
  const pose = { ...sampleKeys(clip.keys, k, REST) };
  for (const c of clip.cycles ?? []) {
    if (k < c.from || k >= c.to) continue;
    const turn = (((k - c.from) / (c.to - c.from)) * c.times) % 1;
    const now = sampleKeys(c.keys, turn, REST);
    // Grows out of the pose around it and fades back into it, or the paws would jump.
    const part = Math.min(1, c.from > 0 ? (k - c.from) / edge : 1, c.to < 1 ? (c.to - k) / edge : 1), mixed = mixPose(pose, now, part);
    for (const name of new Set(c.keys.flatMap(key => Object.keys(key.pose)))) Object.assign(pose, { [name]: (name === 'view' || name === 'facing' ? now : mixed)[name as keyof Pose] });
  }
  return pose;
}
