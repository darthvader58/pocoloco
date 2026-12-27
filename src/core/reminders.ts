import type { Message, Settings } from './settings.ts';

export type Kind = 'relax' | 'stretch' | 'water' | 'message';
/** `id` belongs to one of your own messages. */
export interface Due { kind: Kind; text: string; id?: string }

const MIN = 60_000;
/** Longer than this between two ticks means that the computer was asleep. */
const GAP = 90_000;
const WORDS: Record<Exclude<Kind, 'message'>, readonly string[]> = {
  relax: [
    'Time for a little break. Click me and we will breathe together.',
    'You have worked for a while. Rest with me? Click me to start.',
    'Shall we slow down for a moment? Click me and breathe with me.',
  ],
  stretch: ['Time to stretch. Do it like me!', 'Stand up and stretch with me.', 'Big stretch! Your back will thank you.'],
  water: ['Time for some water.', 'Go and drink something. This cloud will not stop until you do.', 'Thirsty? Have a glass of water.'],
};

/** Knows when Poco should tell you to rest, stretch or drink, and runs the breathing and focus timers. Times are in milliseconds. */
export class Reminders {
  private readonly settings: () => Settings;
  private at: number;
  private readonly timers: Record<keyof typeof WORDS, { every: number; last: number; said: number }>;
  private readonly done = new Set<string>();
  private relaxFrom: number | null = null;
  private focusFrom: number | null = null;

  /** `since` is when the messages were last looked after, if Poco ran before. */
  constructor(o: { settings: () => Settings; now: number; since?: number | null }) {
    this.settings = o.settings;
    this.at = Math.min(o.since ?? o.now, o.now);
    const timer = (kind: keyof typeof WORDS) => ({ every: this.every(kind), last: o.now, said: 0 });
    this.timers = { relax: timer('relax'), stretch: timer('stretch'), water: timer('water') };
  }

  private every(kind: keyof typeof WORDS): number {
    const s = this.settings();
    return kind === 'relax' ? s.relax.everyMinutes : kind === 'stretch' ? s.stretchEvery : s.waterEvery;
  }

  tick(now: number): Due[] {
    if (now - this.at > GAP) return this.wake(now);
    const due: Due[] = [], quiet = this.focus(now)?.phase === 'work' || this.breath(now) !== null;
    for (const kind of ['relax', 'stretch', 'water'] as const) {
      const t = this.timers[kind], every = this.every(kind);
      if (every !== t.every) { t.every = every; t.last = now; }
      if (!every || quiet || now - t.last < every * MIN) continue;
      t.last = now;
      due.push({ kind, text: this.named(WORDS[kind][t.said++ % WORDS[kind].length]!) });
    }
    for (const m of this.messages(now)) due.push({ kind: 'message', id: m.id, text: m.text });
    this.at = now;
    return due;
  }

  /** After sleep, the missed messages arrive one by one, and the other reminders start over. */
  wake(now: number): Due[] {
    const missed = this.messages(now);
    this.at = now;
    this.away(now);
    return missed.map(m => ({ kind: 'message', id: m.id, text: `While you were away: ${m.text}` }));
  }

  /** Nobody is at the computer, which is a break in itself. */
  away(now: number): void {
    for (const t of Object.values(this.timers)) t.last = now;
  }

  /** Messages whose time passed since the last tick. */
  private messages(now: number): Message[] {
    return this.settings().messages.filter(m => {
      if (this.done.has(m.id)) return false;
      const [h, min] = m.at.split(':').map(Number), d = new Date(now);
      let time = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, min).getTime();
      if (time > now) time = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, h, min).getTime();
      if (time <= this.at) return false;
      if (!m.daily) this.done.add(m.id);
      return true;
    });
  }

  private named(text: string): string {
    const name = this.settings().name.trim();
    return name ? `${name}, ${text[0]!.toLowerCase()}${text.slice(1)}` : text;
  }

  /** Relaxing is a break, so the next offer comes a full while after it. */
  startRelax(now: number): void {
    this.relaxFrom = now;
    this.timers.relax.last = now + this.relaxLeft(now);
  }

  stopRelax(now: number): void {
    if (this.relaxFrom !== null) this.timers.relax.last = now;
    this.relaxFrom = null;
  }

  /** How full Poco's belly is, from 0 to 1, or null when no breathing session is running. */
  breath(now: number): number | null {
    const { breatheIn, breatheOut } = this.settings().relax;
    if (this.relaxLeft(now) <= 0) return null;
    const t = ((now - this.relaxFrom!) / 1000) % (breatheIn + breatheOut);
    return t < breatheIn ? (1 - Math.cos((t / breatheIn) * Math.PI)) / 2 : (1 + Math.cos(((t - breatheIn) / breatheOut) * Math.PI)) / 2;
  }

  /** True while breathing in. */
  inhaling(now: number): boolean {
    const { breatheIn, breatheOut } = this.settings().relax;
    return this.relaxFrom !== null && ((now - this.relaxFrom) / 1000) % (breatheIn + breatheOut) < breatheIn;
  }

  relaxLeft(now: number): number {
    return this.relaxFrom === null ? 0 : Math.max(0, this.relaxFrom + this.settings().relax.minutes * MIN - now);
  }

  startFocus(now: number): void { this.focusFrom = now; }
  stopFocus(): void { this.focusFrom = null; }

  focus(now: number): { phase: 'work' | 'rest'; left: number; round: number } | null {
    if (this.focusFrom === null) return null;
    const { work, rest, rounds } = this.settings().focus, t = now - this.focusFrom, length = (work + rest) * MIN;
    const round = Math.floor(t / length) + 1, into = t % length;
    if (round > rounds) return null;
    return into < work * MIN ? { phase: 'work', left: work * MIN - into, round } : { phase: 'rest', left: length - into, round };
  }
}
