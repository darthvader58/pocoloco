import type { Settings } from './settings.ts';

export const LINES: readonly string[] = [
  'Just checking on you.', 'You are doing great.', 'Remember to blink.', 'One thing at a time.', 'Long day? I am right here.',
  'I looked everywhere. No squirrels.', 'Is it snack time?', 'I guarded the corner. It is safe now.', 'Sit up straight! I am sitting too.',
  'Look at something far away for a moment.', 'How is it going?', 'I like it here with you.', 'Drop your shoulders. There you go.',
  'I buried something in your files. Just kidding.', 'Breathe in. Breathe out. Good human.', 'Did you see that? No? Me neither.',
  'You can always click me, you know.', 'I came all this way to say hi.', 'Small steps count too.', 'I blessed your keyboard.',
];
const NIGHT: readonly string[] = ['It is late. Bed soon?', 'The moon is up. Sleep is nice too.', 'Even gods need sleep.', 'Shall we call it a day? It is late.'];

/** Decides when Poco strolls over by itself to say something. Times are in milliseconds. */
export class Wander {
  private readonly settings: () => Settings;
  private readonly random: () => number;
  private nextAt: number;
  private last = '';

  constructor(o: { settings: () => Settings; random: () => number; now: number }) {
    this.settings = o.settings;
    this.random = o.random;
    this.nextAt = o.now + (60 + o.random() * 29) * 1000;
  }

  tick(now: number, c: { busy: boolean; idleSeconds: number; hour: number }): { where: 'you' | 'anywhere'; text: string } | null {
    if (now < this.nextAt) return null;
    const { calm, talk } = this.settings();
    if (calm || !talk || c.busy || c.idleSeconds > 60) { this.nextAt = now + 15_000; return null; }
    this.nextAt = now + (180 + this.random() * 180) * 1000;
    return { where: this.random() < 0.5 ? 'you' : 'anywhere', text: this.line(c.hour) };
  }

  /** Something to say, never the same twice in a row. */
  line(hour: number): string {
    const night = (hour >= 23 || hour < 5) && this.random() < 0.4;
    const from = (night ? NIGHT : LINES).filter(l => l !== this.last);
    return this.last = from[Math.floor(this.random() * from.length)]!;
  }
}
