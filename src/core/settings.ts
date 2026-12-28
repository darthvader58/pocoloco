import { AGENT_IDS, type AgentId } from './agents.ts';
import { DEFAULT_LOOK, type Look, type TailSettings } from './look.ts';
import type { Point } from './pixels.ts';
import { FLOOR, GRID } from './poco.ts';
import { RUN_STYLES, type Running } from './running.ts';

export type Often = 'rare' | 'normal' | 'often';
export interface Message { id: string; text: string; at: string; daily: boolean }
export interface Settings {
  version: 2;
  look: Look;
  name: string;
  /** Small, medium or large. `zoom` tells how big that is. */
  scale: 1 | 2 | 3;
  volume: number;
  calm: boolean;
  startAtLogin: boolean;
  overFullscreen: boolean;
  /** Where Poco lives, or null for the bottom right corner of the main screen. */
  home: Point | null;
  /** Animations missing from this list are on, at the normal rate. */
  animations: Record<string, { on: boolean; often: Often }>;
  relax: { minutes: number; everyMinutes: number; breatheIn: number; breatheOut: number };
  /** Minutes between reminders. 0 means off. */
  stretchEvery: number;
  waterEvery: number;
  focus: { work: number; rest: number; rounds: number };
  messages: Message[];
  note: string;
  /** Listens alongside other apps, for typing, clicks and shared shortcuts. */
  typing: boolean;
  shortcuts: boolean;
  /** Whether Poco comes by now and then to say something. */
  talk: boolean;
  /** How long Poco's words stay if you don't click them away, in seconds. */
  wordsStay: number;
  /** What Poco keeps an eye on for you. Nothing, until you choose something. `loadPercent` is a share of all processor cores. */
  watch: { agents: Record<AgentId, boolean>; commands: boolean; commandMinutes: number; load: boolean; loadPercent: number; loadMinutes: number; ignored: string[]; docker: boolean; kubernetes: boolean };
  running: Running;
  /** Until when all of your messages have been dealt with. Later ones are still due, even after a restart. */
  lastSeen: number | null;
}

/** How many screen pixels each of Poco's pixels fills. The whole picture is 50, 100 or 150 screen pixels wide. */
export const zoom = (scale: Settings['scale']): number => (scale * 50) / GRID;

export const DEFAULTS: Settings = {
  version: 2,
  look: DEFAULT_LOOK,
  name: '',
  scale: 1,
  volume: 0,
  calm: false,
  startAtLogin: false,
  overFullscreen: true,
  home: null,
  animations: {},
  relax: { minutes: 2, everyMinutes: 90, breatheIn: 4, breatheOut: 6 },
  stretchEvery: 50,
  waterEvery: 45,
  focus: { work: 25, rest: 5, rounds: 4 },
  messages: [],
  note: '',
  typing: false,
  shortcuts: true,
  talk: true,
  wordsStay: 30,
  watch: { agents: Object.fromEntries(AGENT_IDS.map(id => [id, false])) as Record<AgentId, boolean>, commands: false, commandMinutes: 5, load: false, loadPercent: 50, loadMinutes: 10, ignored: [], docker: false, kubernetes: false },
  running: { style: 'trot', speed: 1 },
  lastSeen: null,
};

/** Shortcuts take their keys away from other apps. On a Mac those keys are rarely used, but elsewhere editors need them. */
export const defaultsFor = (platform: string): Settings => ({ ...DEFAULTS, shortcuts: platform === 'darwin' });

type Loose = Record<string, unknown>;
const loose = (v: unknown): Loose => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Loose : {});
const num = (v: unknown, lo: number, hi: number, or: number): number => (typeof v === 'number' && v >= lo && v <= hi ? v : or);
const whole = (v: unknown, lo: number, hi: number, or: number): number => Math.round(num(v, lo, hi, or));
const flag = (v: unknown, or: boolean): boolean => (typeof v === 'boolean' ? v : or);
const pick = <T>(v: unknown, from: readonly T[], or: T): T => (from.includes(v as T) ? v as T : or);
const color = (v: unknown, or: string): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : or);
/** Cuts by letters and not by halves of an emoji. A letter takes up to two places, so the rest is never looked at. */
const text = (v: unknown, max: number, or: string): string => (typeof v === 'string' ? [...v.slice(0, max * 2)].slice(0, max).join('') : or);
/** The first entries of a list. Nobody needs more, and a longer list would hold Poco up. */
const few = (list: unknown[]): unknown[] => list.slice(0, 500);

function repairTail(raw: unknown, or: TailSettings): TailSettings {
  const t = loose(raw);
  return {
    speed: num(t['speed'], 0, 2, or.speed),
    width: num(t['width'], 0, 2, or.width),
    shape: pick(t['shape'], ['stub', 'curl', 'long'] as const, or.shape),
    style: pick(t['style'], ['gentle', 'happy', 'helicopter'] as const, or.style),
    followMood: flag(t['followMood'], or.followMood),
  };
}

function repairLook(raw: unknown, or: Look): Look {
  const l = loose(raw);
  return {
    body: color(l['body'], or.body),
    ears: color(l['ears'], or.ears),
    belly: color(l['belly'], or.belly),
    collar: color(l['collar'], or.collar),
    marking: pick(l['marking'], ['none', 'patch', 'spots', 'socks'] as const, or.marking),
    halo: flag(l['halo'], or.halo),
    ink: pick(l['ink'], ['off', 'on', 'inverted'] as const, or.ink),
    tail: repairTail(l['tail'], or.tail),
  };
}

function repairAnimations(raw: unknown, or: Settings['animations']): Settings['animations'] {
  const out = { ...or };
  for (const [id, v] of Object.entries(loose(raw)).slice(0, 500)) {
    if (!/^[a-z][a-z-]{1,30}$/.test(id)) continue;
    const a = loose(v), was = out[id] ?? { on: true, often: 'normal' };
    out[id] = { on: flag(a['on'], was.on), often: pick(a['often'], ['rare', 'normal', 'often'] as const, was.often) };
  }
  return out;
}

function repairWatch(raw: unknown, or: Settings['watch']): Settings['watch'] {
  const w = loose(raw), agents = loose(w['agents']), names = Array.isArray(w['ignored']) ? few(w['ignored']).map(n => text(n, 100, '').trim()).filter(n => n) : or.ignored;
  return {
    agents: Object.fromEntries(AGENT_IDS.map(id => [id, flag(agents[id], or.agents[id])])) as Record<AgentId, boolean>,
    commands: flag(w['commands'], or.commands),
    commandMinutes: whole(w['commandMinutes'], 1, 120, or.commandMinutes),
    load: flag(w['load'], or.load),
    loadPercent: whole(w['loadPercent'], 5, 90, or.loadPercent),
    loadMinutes: whole(w['loadMinutes'], 1, 120, or.loadMinutes),
    ignored: [...new Set(names)].slice(0, 50),
    docker: flag(w['docker'], or.docker),
    kubernetes: flag(w['kubernetes'], or.kubernetes),
  };
}

function repairMessages(raw: unknown, or: Message[]): Message[] {
  if (!Array.isArray(raw)) return or.map(m => ({ ...m }));
  const out: Message[] = [];
  for (const item of few(raw)) {
    const m = loose(item), words = text(m['text'], 140, ''), at = m['at'], id = m['id'];
    if (out.length === 50) break;
    if (!words.trim() || typeof at !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) continue;
    if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id)) continue;
    out.push({ id, text: words, at, daily: flag(m['daily'], false) });
  }
  return out;
}

function repairHome(raw: unknown, or: Point | null): Point | null {
  if (raw === null) return null;
  const { x, y } = loose(raw);
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : or && { ...or };
}

/** Rebuilds settings one field at a time, using `or` wherever a value is missing or makes no sense. */
function repair(raw: unknown, or: Settings): Settings {
  const s = loose(raw), relax = loose(s['relax']), focus = loose(s['focus']), running = loose(s['running']);
  return {
    version: 2,
    look: repairLook(s['look'], or.look),
    name: text(s['name'], 40, or.name),
    scale: pick(s['scale'], [1, 2, 3] as const, or.scale),
    volume: num(s['volume'], 0, 1, or.volume),
    calm: flag(s['calm'], or.calm),
    startAtLogin: flag(s['startAtLogin'], or.startAtLogin),
    overFullscreen: flag(s['overFullscreen'], or.overFullscreen),
    home: repairHome(s['home'], or.home),
    animations: repairAnimations(s['animations'], or.animations),
    relax: {
      minutes: num(relax['minutes'], 1, 30, or.relax.minutes),
      everyMinutes: num(relax['everyMinutes'], 0, 480, or.relax.everyMinutes),
      breatheIn: num(relax['breatheIn'], 2, 10, or.relax.breatheIn),
      breatheOut: num(relax['breatheOut'], 2, 12, or.relax.breatheOut),
    },
    stretchEvery: num(s['stretchEvery'], 0, 480, or.stretchEvery),
    waterEvery: num(s['waterEvery'], 0, 480, or.waterEvery),
    focus: {
      work: num(focus['work'], 1, 180, or.focus.work),
      rest: num(focus['rest'], 1, 60, or.focus.rest),
      rounds: whole(focus['rounds'], 1, 12, or.focus.rounds),
    },
    messages: repairMessages(s['messages'], or.messages),
    note: text(s['note'], 140, or.note),
    typing: flag(s['typing'], or.typing),
    shortcuts: flag(s['shortcuts'], or.shortcuts),
    talk: flag(s['talk'], or.talk),
    wordsStay: whole(s['wordsStay'], 5, 120, or.wordsStay),
    watch: repairWatch(s['watch'], or.watch),
    running: { style: pick(running['style'], RUN_STYLES, or.running.style), speed: num(running['speed'], 0.4, 2.4, or.running.speed) },
    lastSeen: typeof s['lastSeen'] === 'number' && Number.isFinite(s['lastSeen']) ? s['lastSeen'] : or.lastSeen,
  };
}

/** Reads saved settings. Never throws: anything missing or broken becomes its default. */
export function parseSettings(raw: unknown, defaults = DEFAULTS): Settings {
  const s = repair(raw, defaults);
  // Poco 1.0 could only watch Claude Code.
  if (loose(raw)['claudeCode'] === true && loose(raw)['watch'] === undefined) s.watch.agents.claude = true;
  // Poco was almost twice as big in version 1. The picture shrinks towards the feet, so that Poco keeps standing in the same place.
  if (loose(raw)['version'] === 1 && s.home) {
    const less = GRID * (s.scale - zoom(s.scale));
    s.home = { x: s.home.x + less / 2, y: s.home.y + less * ((FLOOR + 1) / GRID) };
  }
  return s;
}

/** Applies a change from the settings window. Anything that makes no sense keeps its current value. */
export function cleanPatch(raw: unknown, current: Settings): Settings {
  return repair(raw, current);
}
