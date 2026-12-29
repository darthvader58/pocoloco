import { Menu, powerMonitor, screen, systemPreferences, type MenuItemConstructorOptions } from 'electron';
import { AGENT_IDS } from '../core/agents.ts';
import { Brain, type Level } from '../core/brain.ts';
import { GROUPS, type Clip, type Group } from '../core/clip.ts';
import { Motion } from '../core/motion.ts';
import type { Mood } from '../core/news.ts';
import { PixelBuffer, type Point } from '../core/pixels.ts';
import { lineOf } from '../core/ink.ts';
import { drawPoco, GRID, type Anchors } from '../core/poco.ts';
import { REST } from '../core/pose.ts';
import { Reminders, type Due, type Kind } from '../core/reminders.ts';
import { runOf } from '../core/running.ts';
import { drawScene } from '../core/scene.ts';
import { Senses, type Sense } from '../core/senses.ts';
import { zoom, type Settings } from '../core/settings.ts';
import { accelerator, SHORTCUTS, type Shortcut } from '../core/shortcuts.ts';
import { pace, PICTURE, Stage, type Busy } from '../core/stage.ts';
import { Wander } from '../core/wander.ts';
import { BubbleWindow } from './bubbleWindow.ts';
import { Keys } from './keys.ts';
import { PetWindow } from './petWindow.ts';
import type { Store } from './store.ts';
import { Toy } from './toy.ts';
import type { Watching } from './watching.ts';

const MAC = process.platform === 'darwin';
const HEARTS_MS = 1600;
/** Quiet poses that can go on for hours. They get by with few pictures. */
const QUIET = new Set(['guard-dog', 'thinking-tilt']);
/** One of these is picked each time you start to type. */
const TYPING = ['paw-typing', 'key-stomp'];
/** After how long without a sign of you Poco takes it that you are away, and how long Poco waits beside you to breathe, in seconds. */
const PATIENCE = 60;
const GROUP_NAMES: Record<Group, string> = { touch: 'With you', alone: 'On their own', god: 'Small miracles', helper: 'Helping out' };
const VOLUMES = [['Off', 0], ['Quiet', 0.25], ['Normal', 0.6], ['Loud', 1]] as const;
const SIZES = [['Small', 1], ['Medium', 2], ['Large', 3]] as const;

/** What to play for each thing Poco notices. Loops run until the sense in `ENDS` arrives. */
const REACTIONS: Partial<Record<Sense, { id: string; level: Level }>> = {
  near: { id: 'head-tilt', level: 2 }, hunt: { id: 'pounce', level: 2 }, pat: { id: 'head-pats', level: 4 },
  thump: { id: 'leg-thump', level: 4 }, belly: { id: 'belly-rub', level: 4 }, boop: { id: 'boop', level: 4 },
  grab: { id: 'scruff-carry', level: 4 }, throw: { id: 'ear-glide', level: 4 },
  overheat: { id: 'overheat', level: 2 }, back: { id: 'welcome-home', level: 2 },
  ignored: { id: 'puppy-eyes', level: 2 },
  'on-halo': { id: 'halo-slip', level: 2 }, 'on-head': { id: 'puppy-eyes', level: 2 }, 'on-belly': { id: 'roll-over', level: 2 },
  'on-paws': { id: 'high-five', level: 2 }, 'on-tail': { id: 'tail-chase', level: 2 },
};
const ENDS: Partial<Record<Sense, string[]>> = {
  'pat-end': ['head-pats', 'leg-thump', 'belly-rub'], 'type-end': [...TYPING, 'overheat'],
  type: ['overheat'], drop: ['scruff-carry'], throw: ['scruff-carry'],
};
const REMINDER_CLIPS: Record<Kind, string> = { relax: 'sign-holder', stretch: 'downward-dog', water: 'raincloud', message: 'sign-holder' };
const NEWS_CLIPS: Record<Mood, string> = { question: 'paw-on-glass', trouble: 'paw-on-glass', hot: 'overheat', calm: 'shake-off', done: 'done-dance' };
/** How long Poco calls you, in seconds. The words may stay for longer. */
const CALLING = 20;
const GREETINGS = ['head-tilt', 'play-bow', 'high-five', 'welcome-home'];

const screens = () => {
  const main = screen.getPrimaryDisplay();
  return [main, ...screen.getAllDisplays().filter(d => d.id !== main.id)].map(d => d.workArea);
};
/** The cursor is measured to its pixel's middle, so that a click lands on the pixel it appears to touch. */
const inPicture = (p: Point, origin: Point, scale: number): Point => ({ x: (p.x - origin.x) / scale - 0.5, y: (p.y - origin.y) / scale - 0.5 });
const clock = (ms: number): string => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const oneOf = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

/** Runs Poco: reads the cursor, decides, moves, draws and speaks. */
export class Companion {
  readonly pet: PetWindow;
  readonly bubble: BubbleWindow;
  readonly brain: Brain;
  readonly senses = new Senses(Date.now());
  readonly motion: Motion;
  readonly reminders: Reminders;
  readonly toy: Toy;
  /** The screens as Poco last saw them. */
  private known = JSON.stringify(screens());
  readonly keys: Keys;
  private readonly wander: Wander;
  private readonly store: Store;
  private readonly clips: Map<string, Clip>;
  private readonly stage = new Stage();
  private readonly picture = new PixelBuffer(GRID, GRID);
  private readonly quit: () => void;
  private readonly login: (on: boolean) => void;
  private readonly openSettings: () => void;
  readonly watching: Watching;
  /** Called after every change, so that the settings window can follow. */
  private readonly changed: () => void;
  private readonly report: (problem: string) => void;
  private readonly readCursor: () => Point;
  private readonly readIdle: () => number;
  private anchors: Anchors;
  private last = Date.now();
  private cursor = { x: 0, y: 0, movedAt: 0 };
  private idleSeconds = 0;
  private idleAt = 0;
  private lessMotion = false;
  private readonly pretend: boolean;
  /** Whether the mouse button is down on Poco. */
  pressed = false;
  private playingKey = '';
  private roamKey = '';
  private run: Clip;
  private dizzyNext = false;
  /** Whether Poco was thrown and has not landed yet, as far as Poco knows. */
  private flying = false;
  private peeking = false;
  private leaving = false;
  private heartsAt = -Infinity;
  private drawnAt = -Infinity;
  private locked = false;
  private drawnView = '';
  private timer: NodeJS.Timeout | undefined;
  /** Where Poco is on a visit, what for, and how important it is. */
  private trip: { phase: Motion['visiting']; level: Level; arrive: (() => void) | null } = { phase: null, level: 1, arrive: null };
  /** A trick that you asked for on the way, which has to wait until Poco gets there. */
  private wish = '';
  /** What Poco says, until when it stays, and until when nothing newer may take its place. */
  private speech: { text: string; until: number; least: number } | null = null;
  private reminder: Due | null = null;
  private waiting: Due[] = [];
  /** Your own messages that came while nobody was there. */
  private unseen: Due[] = [];
  private relaxing: 'no' | 'soon' | 'now' = 'no';
  private focusPhase: 'work' | 'rest' | null = null;
  private guarding = false;
  private thinking = false;
  /** The news in the bubble, and whether it stays there until you are back. */
  private told: { mood: Mood; text: string; at: number } | null = null;
  private holding = false;
  private notes = '';
  private connecting: Promise<void> = Promise.resolve();

  /** `readCursor` and `readIdle` let the start-up test pretend to be a person, and `pretend` leaves the real keyboard and the system's wishes alone. */
  constructor(o: { store: Store; clips: Map<string, Clip>; quit: () => void; login: (on: boolean) => void; openSettings: () => void; changed: () => void; report: (problem: string) => void; watching: Watching; pretend?: boolean; readCursor?: () => Point; readIdle?: () => number }) {
    this.readCursor = o.readCursor ?? (() => screen.getCursorScreenPoint());
    this.readIdle = o.readIdle ?? (() => powerMonitor.getSystemIdleTime());
    this.pretend = o.pretend ?? false;
    this.store = o.store;
    this.clips = o.clips;
    this.quit = o.quit;
    this.login = o.login;
    this.openSettings = o.openSettings;
    this.changed = o.changed;
    this.report = o.report;
    this.watching = o.watching;
    const s = this.settings(), settings = () => this.settings(), now = Date.now();
    this.pet = new PetWindow({ grid: GRID, scale: zoom(s.scale), overFullscreen: s.overFullscreen });
    this.bubble = new BubbleWindow({ overFullscreen: s.overFullscreen, onClick: () => this.acknowledge() });
    this.brain = new Brain({ clips: o.clips, settings, random: Math.random });
    this.motion = new Motion({ areas: screens(), home: s.home, size: GRID * zoom(s.scale) });
    this.motion.pace = s.running.speed;
    this.run = runOf(s.running);
    this.reminders = new Reminders({ settings, now, since: s.lastSeen });
    this.wander = new Wander({ settings, random: Math.random, now });
    this.toy = new Toy({ settings, screens, cursor: this.readCursor, velocity: () => this.senses.velocity(), motion: this.motion, brain: this.brain });
    this.keys = new Keys({
      settings, pretend: o.pretend ?? false, run: shortcut => this.act(shortcut),
      key: () => this.sense(this.senses.key(Date.now())),
      click: () => this.sense(this.senses.clicked(this.readCursor(), Date.now())),
      changed: listening => { this.senses.seesClicks = listening; this.changed(); },
    });
    this.anchors = drawPoco(this.picture, REST, s.look, 0);
    this.pet.on('press', () => this.take());
    this.pet.on('release', () => this.letGo());
    this.pet.on('menu', () => this.menu().popup());
    for (const change of ['display-added', 'display-removed', 'display-metrics-changed'] as const) {
      screen.on(change as 'display-added', () => this.lookAtScreens());
    }
  }

  /** Finds a new place when the screens have changed. The system often says so when nothing has, and then the game goes on. */
  lookAtScreens(areas = screens()): void {
    const found = JSON.stringify(areas);
    if (found === this.known) return;
    this.known = found;
    if (!this.motion.setAreas(areas)) this.setPeek(false);
    this.toy.setAreas(areas);
  }

  /** The user's settings, plus calm mode when the system asks for less motion. */
  settings(): Settings {
    const s = this.store.get();
    return this.lessMotion && !s.calm ? { ...s, calm: true } : s;
  }

  start(): void {
    const loop = (): void => {
      let wait = 1000;
      // Whatever goes wrong in one step, Poco carries on with the next.
      try { wait = pace(this.tick(), Date.now() - this.cursor.movedAt); } catch (e) { this.report(e instanceof Error ? e.stack ?? e.message : String(e)); }
      this.timer = setTimeout(loop, wait);
    };
    loop();
    void this.keys.update();
    this.connecting = this.watching.start(this.store.get());
    if (this.pretend) return;
    powerMonitor.on('lock-screen', () => this.lock(true));
    powerMonitor.on('unlock-screen', () => this.lock(false));
  }

  /** Behind a locked screen Poco lives on, but shows nothing: no pictures, sounds, words or ball. */
  lock(on: boolean): void {
    this.locked = on;
  }

  stop(): void {
    clearTimeout(this.timer);
    this.rememberSeen(Date.now(), 0);
    this.keys.stop();
    this.watching.stop();
    this.toy.putAway();
    this.bubble.close();
    this.pet.close();
  }

  /** Saves new settings and puts them to work at once. Anything that makes no sense is ignored. */
  change(patch: unknown): void {
    const before = this.store.get(), after = this.store.patch(patch);
    this.pet.setOverFullscreen(after.overFullscreen);
    this.bubble.setOverFullscreen(after.overFullscreen);
    if (after.scale !== before.scale) {
      this.setPeek(false);
      this.toy.putAway();
      this.pet.setScale(zoom(after.scale));
      this.motion.resize(GRID * zoom(after.scale));
    }
    this.motion.pace = after.running.speed;
    this.run = runOf(after.running);
    if (after.startAtLogin !== before.startAtLogin) this.login(after.startAtLogin);
    // Turning this on is the only thing that makes the system ask for permission.
    if (after.typing && !before.typing) this.keys.askPermission();
    void this.keys.update();
    if (AGENT_IDS.some(id => after.watch.agents[id] !== before.watch.agents[id])) this.connecting = this.connecting.then(() => this.connect(before, after));
    this.drawnAt = -Infinity;
    this.changed();
  }

  /** Connects agents or lets go of them. If that fails, the switch goes back. */
  private async connect(before: Settings, after: Settings): Promise<void> {
    const failed = await this.watching.change(before, after);
    if (failed.length) this.store.patch({ watch: { agents: Object.fromEntries(failed.map(id => [id, before.watch.agents[id]])) } });
    this.changed();
  }

  // What you do to Poco

  /** The mouse was pressed on Poco. */
  take(): void { this.pressed = true; this.sense(this.senses.press(this.readCursor(), Date.now())); }

  letGo(): void {
    if (!this.pressed) return;
    this.pressed = false;
    const now = Date.now(), v = this.senses.velocity(), what = this.senses.release(now);
    if (what.includes('throw')) { this.motion.toss(v); this.flying = true; }
    if (what.includes('drop')) this.motion.drop();
    this.sense(what);
  }

  /** Reacts to what Poco noticed. */
  sense(what: Sense[]): void {
    const now = Date.now();
    for (const s of what) {
      // Tricks that you asked for play to their end.
      if (this.brain.level > 1) for (const id of ENDS[s] ?? []) this.brain.stop(id);
      if (ENDS[s]) this.brain.tick(now, this.surroundings());
      if (s === 'grab') { this.wish = ''; this.setPeek(false); this.motion.grab(this.senses.grip ?? this.readCursor()); }
      if (s === 'shake') this.dizzyNext = true;
      if (s === 'drop' && this.dizzyNext) { this.dizzyNext = false; this.brain.play('dizzy', 4, now); }
      if (s === 'come') { this.come(); continue; }
      if ((s === 'click' || s === 'boop') && this.answer()) { this.senses.stopListening(); continue; }
      if (s === 'type') {
        const first = oneOf(TYPING);
        if (!this.brain.play(first, 2, now)) TYPING.find(id => id !== first && this.brain.play(id, 2, now));
        continue;
      }
      const reaction = REACTIONS[s];
      if (reaction) this.brain.play(reaction.id, reaction.level, now);
    }
  }

  /** A click on Poco. Returns whether it answered something Poco asked. */
  private answer(): boolean {
    const now = Date.now();
    if (this.peeking) { this.setPeek(false); return true; }
    if (this.brain.current === 'high-five') { this.brain.stop('high-five'); this.heartsAt = now; return true; }
    if (this.relaxing === 'soon') return true;
    if (this.reminder?.kind === 'relax') { this.relax(); return true; }
    return this.acknowledge();
  }

  /** You have read what Poco says, so it goes away. Returns whether there was something. */
  private acknowledge(): boolean {
    if (this.relaxing === 'now') { this.endRelax(false); return true; }
    if (!this.speech) return false;
    if (this.reminder) { this.endReminder(); this.motion.endVisit(); }
    else {
      // Whatever came in after that is still news.
      const { desk } = this.watching;
      if (desk.look()?.text === this.speech.text) desk.clear();
      this.stopCalling();
      this.speech = null;
    }
    this.heartsAt = Date.now();
    return true;
  }

  act(shortcut: Shortcut): void {
    this.setPeek(false);
    if (shortcut.trick) this.trick(shortcut.trick);
    else if (shortcut.action === 'come') this.come();
    else if (shortcut.action === 'ball') this.toy.throw();
    else if (shortcut.action === 'relax') { if (this.relaxing === 'no') this.relax(); else this.endRelax(false); }
    else if (!this.reminder && this.relaxing === 'no') {
      this.say(this.wander.line(new Date().getHours()), 7);
      this.brain.play('head-tilt', 2, Date.now());
    }
  }

  /** Shows one trick. Fetching needs a real ball. */
  trick(id: string): void {
    this.setPeek(false);
    const lucky = id === 'dig' && Math.random() < 1 / 3 && this.settings().animations['treasure']?.on !== false;
    if (id === 'fetch') this.toy.throw();
    else this.show(lucky ? 'treasure' : id);
  }

  private show(id: string): void {
    const { visiting } = this.motion;
    if (visiting === 'go' || visiting === 'back') { this.wish = id; return; }
    this.brain.preview(id, Date.now());
    this.motion.atLeast((this.clips.get(id)?.seconds ?? 0) + 1);
  }

  // Going places

  /** Runs to a point, waits there, and comes back home. */
  private go(to: Point, seconds: number, level: Level, arrive: () => void): void {
    this.setPeek(false);
    this.senses.coming(Date.now());
    this.motion.visit(to, seconds);
    this.trip = { phase: null, level, arrive };
  }

  /** Comes to where the cursor is, for 5 to 10 seconds. */
  private come(): void {
    this.senses.stopListening();
    if (this.relaxing !== 'no') this.endRelax(false);
    if (this.reminder) { this.bring(this.reminder); return; }
    this.go(this.readCursor(), 5 + Math.random() * 5, 4, () => this.brain.play(oneOf(GREETINGS), 2, Date.now()));
  }

  /** Keeps the running animation in step with the trip. */
  private followTrip(now: number): void {
    const phase = this.motion.visiting, { trip } = this;
    if (phase !== trip.phase) {
      trip.phase = phase;
      if (phase === 'go' || phase === 'back') { this.brain.perform(this.run, trip.level, now); return; }
      this.end('run');
      if (phase === 'stay') this.arrive();
      const { wish } = this;
      this.wish = '';
      if (wish) this.show(wish);
    }
    // Something came in between, such as a hand. What matters still happens, right where Poco is.
    if (phase === null && trip.arrive && !this.motion.held && !this.motion.gliding) { if (trip.level === 5) this.arrive(); else trip.arrive = null; }
  }

  private arrive(): void {
    const { arrive } = this.trip;
    this.trip.arrive = null;
    arrive?.();
  }

  /** Ends an animation at once, so that a less important one can follow. */
  private end(id: string): void {
    this.brain.stop(id);
    this.brain.tick(Date.now(), this.surroundings());
  }

  /** Notes until when all messages were dealt with, so that none gets lost when Poco is not running. */
  private rememberSeen(now: number, every: number): void {
    const { messages, lastSeen } = this.store.get(), open = [this.reminder, ...this.waiting, ...this.unseen].some(d => d?.id);
    if (messages.length && !open && Math.abs(now - (lastSeen ?? 0)) >= every) this.store.patch({ lastSeen: now });
  }

  /** Goes for a little walk and says something on arrival. */
  stroll(where: 'you' | 'anywhere', text: string): void {
    const c = this.readCursor(), { x, y, width, height } = screen.getDisplayNearestPoint(c).workArea;
    const to = where === 'you' ? c : { x: x + width * (0.1 + Math.random() * 0.8), y: y + height * (0.25 + Math.random() * 0.7) };
    this.go(to, 6 + Math.random() * 4, 3, () => { this.say(text, 6); this.brain.play(oneOf(GREETINGS), 1, Date.now()); });
  }

  // Talking

  /** Says something, for as long as you like words to stay. After `least` seconds something newer may take its place. */
  say(text: string, least: number): void {
    const now = Date.now();
    this.speech = { text, until: now + this.settings().wordsStay * 1000, least: now + least * 1000 };
  }

  /** Whether something new has to wait, because Poco has only just begun to say something. */
  private talking(now: number): boolean { return this.speech !== null && (this.holding || now < this.speech.least); }

  /** Comes over to tell you something, and waits for a click. */
  remind(due: Due): void {
    this.reminder = due;
    this.say(due.text, this.settings().wordsStay);
    this.bring(due);
  }

  private bring(due: Due): void {
    const { calm, wordsStay } = this.settings();
    const tell = (): void => {
      if (this.reminder !== due) return;
      // The time counts from when Poco is with you.
      this.say(due.text, wordsStay);
      this.brain.play(REMINDER_CLIPS[due.kind], 5, Date.now());
    };
    if (calm) tell();
    else this.go(this.readCursor(), wordsStay, 5, tell);
  }

  /** `seen` is false when nobody was there. Your own messages then come back later. */
  private endReminder(seen = true): void {
    const due = this.reminder;
    this.reminder = null;
    this.speech = null;
    if (!due) return;
    this.end(REMINDER_CLIPS[due.kind]);
    if (due.id && !seen) this.unseen.push(due);
    else if (due.id) {
      const { messages } = this.store.get(), left = messages.filter(m => m.daily || m.id !== due.id);
      if (left.length < messages.length) this.change({ messages: left });
    }
  }

  /** Breathes with you for the chosen time. */
  relax(): void {
    if (this.reminder) this.endReminder();
    this.speech = null;
    this.relaxing = 'soon';
    const begin = (): void => {
      if (this.relaxing !== 'soon') return;
      const now = Date.now();
      this.relaxing = 'now';
      this.reminders.startRelax(now);
      this.motion.linger(this.reminders.relaxLeft(now) / 1000 + 5);
      this.brain.play('breathe', 5, now);
    };
    if (this.settings().calm || this.motion.visiting === 'stay') begin();
    else this.go(this.readCursor(), PATIENCE, 5, begin);
  }

  private endRelax(finished: boolean): void {
    const now = Date.now();
    this.relaxing = 'no';
    this.reminders.stopRelax(now);
    this.end('breathe');
    if (finished) { this.say('That was lovely. Ready when you are.', 6); this.heartsAt = now; this.motion.linger(6); } else this.motion.endVisit();
  }

  private toggleFocus(): void {
    const now = Date.now();
    this.focusPhase = null;
    if (this.reminders.focus(now)) this.reminders.stopFocus(); else this.reminders.startFocus(now);
  }

  /** Stands guard while you focus, and tells you when a round or a break is over. Returns whether you are focusing. */
  private watchFocus(now: number): boolean {
    const phase = this.reminders.focus(now)?.phase ?? null, before = this.focusPhase;
    this.focusPhase = phase;
    if (before && phase !== before && !this.reminder && this.relaxing === 'no') {
      this.say(phase === 'rest' ? 'Break time! You earned it.' : phase === 'work' ? 'Back to it. I will keep watch.' : 'All done. You did it!', 7);
      if (phase !== 'work') { this.end('guard-dog'); this.brain.play('done-dance', 2, now); }
    }
    if (phase === 'work' && !this.brain.current) this.guarding = this.brain.play('guard-dog', 1, now);
    if (phase !== 'work' && this.guarding) { this.guarding = false; this.brain.stop('guard-dog'); }
    return phase === 'work';
  }

  private stopCalling(): void { if (this.told && this.clips.get(NEWS_CLIPS[this.told.mood])?.loop) this.brain.stop(NEWS_CLIPS[this.told.mood]); }

  /** Thinks along with your agents, and tells you what is new as soon as there is a moment for it. */
  private tellNews(now: number, focusing: boolean): void {
    const { watching } = this, away = this.idleSeconds >= PATIENCE;
    watching.look(now, this.store.get());
    const state = watching.state(now), news = watching.desk.look(), notes = JSON.stringify(watching.notes);
    if (notes !== this.notes) { this.notes = notes; this.changed(); }
    // It was there long enough, you clicked it away, or the question was answered.
    if (this.told && this.speech?.text === this.told.text && (this.holding ? !news : this.told.mood === 'question' && state !== 'needs-you')) this.speech = null;
    if (this.told && this.speech?.text !== this.told.text) { this.stopCalling(); this.told = null; this.holding = false; }
    if (news && (news.text !== this.told?.text || !this.talking(now)) && !this.reminder && this.relaxing === 'no' && !focusing && (!this.talking(now) || this.holding)) {
      this.stopCalling();
      this.told = { ...news, at: now };
      this.brain.tick(now, this.surroundings());
      this.brain.play(NEWS_CLIPS[news.mood], 3, now);
      this.say(news.text, news.mood === 'done' || news.mood === 'calm' ? 6 : CALLING);
    }
    if (this.told) {
      // While you are away the bubble stays, and more news joins it.
      if (away || this.holding) this.speech = { text: this.told.text, until: now + this.settings().wordsStay * 1000, least: Math.max(this.speech!.least, now + 8000) };
      if (!away) watching.desk.clear();
      this.holding = away;
      // Nobody sees it, so it would only cost processor time.
      if (now - this.told.at > CALLING * 1000) this.stopCalling();
    }
    if (state && !this.brain.current) this.thinking = this.brain.play('thinking-tilt', 1, now);
    if (!state && this.thinking) { this.thinking = false; this.brain.stop('thinking-tilt'); }
  }

  words(now = Date.now()): string | null {
    if (this.relaxing === 'now') return `${this.reminders.inhaling(now) ? 'Breathe in…' : 'Breathe out…'}  ${clock(this.reminders.relaxLeft(now))}`;
    if (this.speech) return this.speech.text;
    const focus = this.reminders.focus(now);
    if (focus) return `${focus.phase === 'work' ? 'Focus' : 'Break'}  ${clock(focus.left)}`;
    return this.settings().note.trim() || null;
  }

  /** Everything that happens by the clock. Runs about once a second. */
  private everySecond(now: number): void {
    this.idleSeconds = this.readIdle();
    this.lessMotion = !this.pretend && systemPreferences.getAnimationSettings().prefersReducedMotion;
    this.sense(this.senses.idle(this.idleSeconds, now));
    if (this.idleSeconds > 300) this.reminders.away(now);
    this.waiting.push(...this.reminders.tick(now));
    if (this.idleSeconds < 5) this.waiting.push(...this.unseen.splice(0));
    if (!this.reminder && !this.talking(now) && this.relaxing === 'no' && this.waiting.length) this.remind(this.waiting.shift()!);
    this.rememberSeen(now, 60_000);
    // A trick or a trip came in between, but you are still typing or breathing.
    if (this.relaxing === 'now' && !this.brain.current) this.brain.play('breathe', 5, now);
    const { typed } = this.senses;
    if (typed && !this.brain.current) this.sense([typed]);

    const focusing = this.watchFocus(now);
    this.tellNews(now, focusing);
    const hour = new Date(now).getHours();
    const busy = this.brain.current !== '' || this.motion.away || this.motion.held || this.motion.gliding || this.toy.out || this.peeking
      || this.speech !== null || this.relaxing !== 'no' || focusing || this.senses.over || this.senses.listening(now);
    const trip = this.wander.tick(now, { busy, idleSeconds: this.idleSeconds, hour });
    if (trip) this.stroll(trip.where, trip.text);
  }

  // The loop

  private surroundings() {
    return {
      hour: new Date().getHours(), idleSeconds: this.idleSeconds, attended: this.senses.over || this.speech !== null,
      canRoam: this.motion.roomy && !this.peeking && !this.motion.held && !this.motion.gliding && !this.motion.visiting,
    };
  }

  /** One step of Poco's life. Returns how busy Poco is, which sets how soon the next step comes. */
  tick(): Busy {
    const now = Date.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const s = this.settings(), cursor = this.readCursor(), scale = zoom(s.scale), size = GRID * scale;
    if (cursor.x !== this.cursor.x || cursor.y !== this.cursor.y) {
      this.cursor = { ...cursor, movedAt: now };
      // Somebody is there, even if the system never says that the screen is unlocked.
      this.locked = false;
    }
    if (now - this.idleAt >= 1000) { this.idleAt = now; this.everySecond(now); }
    // A reminder stays at least until Poco has brought it to you.
    if (this.speech && now >= this.speech.until && !(this.reminder && this.trip.arrive)) {
      // Nobody touched anything, or the computer was asleep, so nobody has seen it.
      if (this.reminder) { this.endReminder(this.idleSeconds < s.wordsStay * 0.9 && now - this.speech.until < 5000); this.motion.endVisit(); } else this.speech = null;
    }
    if (this.relaxing === 'now' && this.reminders.breath(now) === null) this.endRelax(true);

    let origin = this.motion.step(0);
    const still = !this.brain.current && this.motion.heading === 0;
    this.sense(this.senses.cursor(cursor, now, { origin, scale, anchors: this.anchors, still }));
    if (this.motion.held) this.motion.drag(cursor);

    this.followTrip(now);
    const playing = this.brain.tick(now, this.surroundings());
    this.startRoaming(playing.clip, playing.startedAt, cursor);
    // Nobody likes to leave in the middle of being petted.
    if (this.motion.visiting === 'stay' && (this.senses.petting || (this.senses.over && now - this.cursor.movedAt < 3000))) this.motion.atLeast(2);
    const home = { ...this.motion.home };
    origin = this.motion.step(dt);
    if (this.flying && !this.motion.gliding) {
      // Landed, caught, or called off. A flight can also end between two steps.
      this.flying = false;
      this.brain.stop('ear-glide');
      if (this.dizzyNext && !this.motion.held) { this.dizzyNext = false; this.brain.play('dizzy', 4, now); }
    }
    const saved = this.store.get().home;
    if (!this.motion.away && !this.motion.gliding && !this.motion.held && (home.x !== this.motion.home.x || saved?.x !== home.x || saved?.y !== home.y)) {
      this.store.patch({ home: this.motion.home });
    }

    const { clip } = playing, key = clip ? `${clip.id}@${playing.startedAt}` : '';
    const sound = clip?.sound && now >= playing.startedAt + clip.sound.at * clip.seconds * 1000 && this.playingKey !== key
      ? { id: clip.sound.id, volume: s.volume } : null;
    if (sound) this.playingKey = key;

    // Up to here Poco lives, and from here on Poco shows it. Behind a locked screen that is for nobody. A sound from that time does not come later.
    if (this.locked) { this.bubble.hide(); return 'unseen'; }

    this.toy.tick(now, dt, cursor);
    const head = inPicture(cursor, origin, scale), { heading } = this.motion, sinceHearts = (now - this.heartsAt) / HEARTS_MS;
    const moving = this.motion.gliding || this.motion.held || heading !== 0 || this.toy.busy;
    const keen = this.senses.over || this.senses.listening(now), dozing = this.brain.asleep && this.brain.level <= 1;
    const busy = moving ? 'moving'
      : sinceHearts < 1 || (keen && now - this.cursor.movedAt < 1500) || (clip && !QUIET.has(clip.id) && !dozing) ? 'active'
      : dozing ? 'asleep' : 'resting';

    const view = `${key} ${heading} ${this.motion.held}`;
    this.pet.moveTo(origin);
    // Something new shows at once. Apart from that a picture stays for a while, because each one costs processor time.
    if (sound || view !== this.drawnView || Math.abs(now - this.drawnAt) >= PICTURE[busy] - 10) {
      this.drawnAt = now;
      this.drawnView = view;
      const sliding = this.motion.sliding && heading !== 0 && !clip?.roam;
      const { pose, cues, seconds } = this.stage.frame({
        now, playing: sliding ? { ...playing, clip: this.run, startedAt: 0 } : playing, onCloud: this.motion.onCloud, breath: this.reminders.breath(now), eyeFollow: s.animations['eye-follow']?.on !== false,
        keen, pointer: { x: head.x - this.anchors.head.x, y: head.y - this.anchors.head.y },
      });
      if (heading) pose.facing = heading;
      if (sinceHearts < 1) cues.push({ cue: { kind: 'hearts', from: 0, to: 1, anchor: 'crown' }, progress: sinceHearts });
      this.picture.clear();
      this.anchors = drawScene(this.picture, pose, cues, s.look, seconds, playing.seed);
      this.pet.show({ pixels: this.picture.data, line: lineOf(s.look.ink), sound: sound && s.volume > 0 ? sound : null });
    }
    this.pet.setClickable(this.pressed || this.picture.alphaAt(head.x, head.y) > 0);
    this.bubble.say(this.words(now), this.speech !== null || this.relaxing === 'now', { ...origin, size }, screen.getDisplayNearestPoint({ x: Math.round(origin.x + size / 2), y: Math.round(origin.y + size / 2) }).workArea);
    return busy;
  }

  /** The nose's place on screen, for the start-up test. */
  nose(): Point { return this.onScreen(this.anchors.nose); }

  /** Where a point of the picture is on the screen. */
  onScreen(p: Point): Point {
    const at = this.motion.step(0), scale = zoom(this.settings().scale);
    return { x: at.x + (p.x + 0.5) * scale, y: at.y + (p.y + 0.5) * scale };
  }

  /** Starts the trip that belongs to an animation, once, and calls it off if the animation is cut short. */
  private startRoaming(clip: Clip | null, startedAt: number, cursor: Point): void {
    const key = clip?.roam ? `${clip.id}@${startedAt}` : '';
    if (key === this.roamKey) return;
    // Nothing gets Poco out of hiding like a ball.
    if (clip?.roam === 'fetch') this.setPeek(false);
    if (this.roamKey && !this.peeking) this.motion.cancelRoam();
    this.roamKey = key;
    if (!clip?.roam || this.peeking || (clip.roam === 'pounce' && this.motion.visiting)) return;
    this.motion.roam(clip.roam, clip.seconds, clip.roam === 'fetch' ? this.toy.at ?? cursor : cursor);
  }

  // The menu

  setPeek(on: boolean): void {
    if (on === this.peeking) return;
    this.peeking = on;
    if (on && this.clips.get(this.brain.current)?.roam) this.brain.stop(this.brain.current);
    this.motion.peek(on);
  }

  menuItems(): MenuItemConstructorOptions[] {
    const s = this.store.get(), focusing = this.reminders.focus(Date.now()) !== null;
    const hint = (letter: string) => ({ ...(s.shortcuts ? { accelerator: accelerator(letter, MAC) } : {}), registerAccelerator: false });
    const item = (x: Shortcut): MenuItemConstructorOptions => ({ label: x.name, ...hint(x.letter), click: () => this.act(x) });
    const action = (name: Shortcut['action']) => item(SHORTCUTS.find(x => x.action === name)!);
    const trick = (c: Clip): MenuItemConstructorOptions => {
      const letter = SHORTCUTS.find(x => x.trick === c.id)?.letter;
      return { label: c.name, ...(letter ? hint(letter) : {}), click: () => this.trick(c.id) };
    };
    return [
      action('come'),
      action('talk'),
      { ...action('relax'), label: this.relaxing === 'no' ? 'Relax with me' : 'Stop relaxing' },
      action('ball'),
      ...(this.toy.out ? [{ label: 'Put the ball away', click: () => this.toy.putAway() }] : []),
      { label: 'Do a trick', submenu: GROUPS.map(group => ({ label: GROUP_NAMES[group], submenu: [...this.clips.values()].filter(c => c.group === group).map(trick) })) },
      ...this.watching.recent(Date.now()).filter(name => !s.watch.ignored.includes(name)).slice(0, 3).map(name => (
        { label: `Don’t warn about ${name}`, click: () => this.change({ watch: { ignored: [...this.store.get().watch.ignored, name] } }) })),
      { type: 'separator' },
      {
        label: 'Keyboard shortcuts',
        submenu: [
          ...SHORTCUTS.map(item),
          { type: 'separator' },
          { label: 'Use shortcuts', type: 'checkbox', checked: s.shortcuts, click: () => this.change({ shortcuts: !s.shortcuts }) },
          { label: 'React to typing, and share keys with other apps', type: 'checkbox', checked: s.typing, click: () => this.change({ typing: !s.typing }) },
          ...(s.typing && !this.keys.listening ? [{ label: 'Waiting for permission in System Settings', enabled: false }] : []),
        ],
      },
      { label: focusing ? 'Stop the focus timer' : 'Start a focus timer', click: () => this.toggleFocus() },
      { label: this.peeking ? 'Come back out' : 'Peek from the edge', click: () => this.setPeek(!this.peeking) },
      { type: 'separator' },
      { label: 'Come by and talk', type: 'checkbox', checked: s.talk, click: () => this.change({ talk: !s.talk }) },
      { label: 'Calm mode', type: 'checkbox', checked: s.calm, click: () => this.change({ calm: !s.calm }) },
      {
        label: 'Sound',
        submenu: VOLUMES.map(([label, volume]) => ({
          label, type: 'radio', checked: VOLUMES.reduce((a, b) => (Math.abs(b[1] - s.volume) < Math.abs(a[1] - s.volume) ? b : a))[1] === volume,
          // A little bark shows how loud it is.
          click: () => { this.change({ volume }); if (volume) this.trick('play-bow'); },
        })),
      },
      { label: 'Size', submenu: SIZES.map(([label, scale]) => ({ label, type: 'radio', checked: s.scale === scale, click: () => this.change({ scale }) })) },
      { type: 'separator' },
      { label: 'Settings…', click: () => this.openSettings() },
      { label: 'Quit Pocoloco', click: () => this.sayGoodbye() },
    ];
  }

  menu(): Menu {
    return Menu.buildFromTemplate(this.menuItems());
  }

  /** One last look before quitting. Asking twice quits right away. */
  sayGoodbye(): void {
    if (this.leaving || this.settings().animations['puppy-eyes']?.on === false || !this.clips.has('puppy-eyes')) { this.quit(); return; }
    this.leaving = true;
    this.brain.preview('puppy-eyes', Date.now());
    setTimeout(() => this.quit(), 1500);
  }
}
