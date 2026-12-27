import { Menu, powerMonitor, screen, systemPreferences, type MenuItemConstructorOptions } from 'electron';
import { Brain, RUN, type Level } from '../core/brain.ts';
import { GROUPS, type Clip, type Group } from '../core/clip.ts';
import { Motion } from '../core/motion.ts';
import { PixelBuffer, type Point } from '../core/pixels.ts';
import { drawPoco, GRID, type Anchors } from '../core/poco.ts';
import { REST } from '../core/pose.ts';
import { Reminders, type Due, type Kind } from '../core/reminders.ts';
import { drawScene } from '../core/scene.ts';
import { Senses, type Sense } from '../core/senses.ts';
import type { Settings } from '../core/settings.ts';
import { accelerator, SHORTCUTS, type Shortcut } from '../core/shortcuts.ts';
import { pace, Stage, type Busy } from '../core/stage.ts';
import { Wander } from '../core/wander.ts';
import { BubbleWindow } from './bubbleWindow.ts';
import { Keys } from './keys.ts';
import { PetWindow } from './petWindow.ts';
import type { Store } from './store.ts';
import { Toy } from './toy.ts';

const MAC = process.platform === 'darwin';
const HEARTS_MS = 1600;
/** One of these is picked each time you start to type. */
const TYPING = ['paw-typing', 'key-stomp'];
/** How long a reminder waits for you before Poco gives up and goes home, in seconds. */
const PATIENCE = 60;
const GROUP_NAMES: Record<Group, string> = { touch: 'With you', alone: 'On their own', god: 'Small miracles', helper: 'Helping out' };
const VOLUMES = [['Off', 0], ['Quiet', 0.25], ['Normal', 0.6], ['Loud', 1]] as const;
const SIZES = [['Small', 1], ['Medium', 2], ['Large', 3]] as const;

/** What to play for each thing Poco notices. Loops run until the sense in `ENDS` arrives. */
const REACTIONS: Partial<Record<Sense, { id: string; level: Level }>> = {
  near: { id: 'head-tilt', level: 2 }, hunt: { id: 'pounce', level: 2 }, pat: { id: 'head-pats', level: 4 },
  thump: { id: 'leg-thump', level: 4 }, belly: { id: 'belly-rub', level: 4 }, boop: { id: 'boop', level: 4 },
  grab: { id: 'scruff-carry', level: 4 }, throw: { id: 'ear-glide', level: 4 },
  overheat: { id: 'overheat', level: 2 }, scroll: { id: 'tug-of-war', level: 2 }, back: { id: 'welcome-home', level: 2 },
  ignored: { id: 'puppy-eyes', level: 2 },
  'on-halo': { id: 'halo-slip', level: 2 }, 'on-head': { id: 'puppy-eyes', level: 2 }, 'on-belly': { id: 'roll-over', level: 2 },
  'on-paws': { id: 'high-five', level: 2 }, 'on-tail': { id: 'tail-chase', level: 2 },
};
const ENDS: Partial<Record<Sense, string[]>> = {
  'pat-end': ['head-pats', 'leg-thump', 'belly-rub'], 'type-end': [...TYPING, 'overheat'], 'scroll-end': ['tug-of-war'],
  type: ['overheat'], drop: ['scruff-carry'], throw: ['scruff-carry'],
};
const REMINDER_CLIPS: Record<Kind, string> = { relax: 'sign-holder', stretch: 'downward-dog', water: 'raincloud', message: 'sign-holder' };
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
  readonly keys: Keys;
  private readonly wander: Wander;
  private readonly store: Store;
  private readonly clips: Map<string, Clip>;
  private readonly stage = new Stage();
  private readonly picture = new PixelBuffer(GRID, GRID);
  private readonly quit: () => void;
  private readonly login: (on: boolean) => void;
  private readonly openSettings: () => void;
  /** Called after every change, so that the settings window can follow. */
  private readonly changed: () => void;
  private readonly readCursor: () => Point;
  private readonly readIdle: () => number;
  private anchors: Anchors;
  private last = Date.now();
  private cursor = { x: 0, y: 0, movedAt: 0 };
  private idleSeconds = 0;
  private idleAt = 0;
  private lessMotion = false;
  /** Whether the mouse button is down on Poco. */
  pressed = false;
  private playingKey = '';
  private roamKey = '';
  private dizzyNext = false;
  private peeking = false;
  private leaving = false;
  private heartsAt = -Infinity;
  private timer: NodeJS.Timeout | undefined;
  /** Where Poco is on a visit, what for, and how important it is. */
  private trip: { phase: Motion['visiting']; level: Level; arrive: () => void } = { phase: null, level: 1, arrive: () => {} };
  private speech: { text: string; until: number } | null = null;
  private reminder: Due | null = null;
  private waiting: Due[] = [];
  private relaxing = false;

  /** `readCursor` and `readIdle` let the start-up test pretend to be a person. */
  constructor(o: { store: Store; clips: Map<string, Clip>; quit: () => void; login: (on: boolean) => void; openSettings: () => void; changed: () => void; readCursor?: () => Point; readIdle?: () => number }) {
    this.readCursor = o.readCursor ?? (() => screen.getCursorScreenPoint());
    this.readIdle = o.readIdle ?? (() => powerMonitor.getSystemIdleTime());
    this.store = o.store;
    this.clips = o.clips;
    this.quit = o.quit;
    this.login = o.login;
    this.openSettings = o.openSettings;
    this.changed = o.changed;
    const s = this.settings(), settings = () => this.settings(), now = Date.now();
    this.pet = new PetWindow({ grid: GRID, scale: s.scale, overFullscreen: s.overFullscreen });
    this.bubble = new BubbleWindow({ overFullscreen: s.overFullscreen, onClick: () => this.answer() });
    this.brain = new Brain({ clips: o.clips, settings, random: Math.random });
    this.motion = new Motion({ areas: screens(), home: s.home, size: GRID * s.scale });
    this.reminders = new Reminders({ settings, now });
    this.wander = new Wander({ settings, random: Math.random, now });
    this.toy = new Toy({ settings, screens, cursor: this.readCursor, velocity: () => this.senses.velocity(Date.now()), motion: this.motion, brain: this.brain });
    this.keys = new Keys({
      settings, run: shortcut => this.act(shortcut),
      key: () => this.sense(this.senses.key(Date.now())),
      wheel: () => this.sense(this.senses.wheel(Date.now())),
      click: () => this.sense(this.senses.clicked(this.readCursor(), Date.now())),
      changed: listening => { this.senses.seesClicks = listening; this.changed(); },
    });
    this.anchors = drawPoco(this.picture, REST, s.look, 0);
    this.pet.on('press', () => { this.pressed = true; this.sense(this.senses.press(this.readCursor(), Date.now())); });
    this.pet.on('release', () => this.letGo());
    this.pet.on('menu', () => this.menu().popup());
    for (const change of ['display-added', 'display-removed', 'display-metrics-changed'] as const) {
      screen.on(change as 'display-added', () => { this.motion.setAreas(screens()); this.toy.putAway(); });
    }
  }

  /** The user's settings, plus calm mode when the system asks for less motion. */
  settings(): Settings {
    const s = this.store.get();
    return this.lessMotion && !s.calm ? { ...s, calm: true } : s;
  }

  start(): void {
    const loop = (): void => {
      const busy = this.tick();
      this.timer = setTimeout(loop, pace(busy, Date.now() - this.cursor.movedAt));
    };
    loop();
    void this.keys.update();
  }

  stop(): void {
    clearTimeout(this.timer);
    this.keys.stop();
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
      this.pet.setScale(after.scale);
      this.motion.resize(GRID * after.scale);
    }
    if (after.startAtLogin !== before.startAtLogin) this.login(after.startAtLogin);
    // Turning this on is the only thing that makes the system ask for permission.
    if (after.typing && !before.typing) this.keys.askPermission();
    void this.keys.update();
    this.changed();
  }

  // What you do to Poco

  private letGo(): void {
    if (!this.pressed) return;
    this.pressed = false;
    const now = Date.now(), v = this.senses.velocity(now), what = this.senses.release(now);
    if (what.includes('throw')) this.motion.toss(v);
    if (what.includes('drop')) this.motion.drop();
    this.sense(what);
  }

  /** Reacts to what Poco noticed. */
  sense(what: Sense[]): void {
    const now = Date.now();
    for (const s of what) {
      for (const id of ENDS[s] ?? []) this.brain.stop(id);
      if (ENDS[s]) this.brain.tick(now, this.surroundings());
      if (s === 'grab') { this.setPeek(false); this.motion.grab(this.senses.grip ?? this.readCursor()); }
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

  /** A click on Poco or on the bubble. Returns whether it answered something Poco asked. */
  private answer(): boolean {
    const now = Date.now();
    if (this.peeking) { this.setPeek(false); return true; }
    if (this.brain.current === 'high-five') { this.brain.stop('high-five'); this.heartsAt = now; return true; }
    if (this.relaxing) { this.endRelax(false); return true; }
    if (this.reminder) {
      const { kind } = this.reminder;
      this.endReminder();
      if (kind === 'relax') this.relax();
      else { this.heartsAt = now; this.motion.endVisit(); }
      return true;
    }
    if (this.speech) { this.speech = null; this.heartsAt = now; return true; }
    return false;
  }

  act(shortcut: Shortcut): void {
    this.setPeek(false);
    if (shortcut.trick) this.trick(shortcut.trick);
    else if (shortcut.action === 'come') this.come();
    else if (shortcut.action === 'ball') this.toy.throw();
    else if (shortcut.action === 'relax') { if (this.relaxing) this.endRelax(false); else this.relax(); }
    else {
      this.say(this.wander.line(new Date().getHours()), 7);
      this.brain.play('head-tilt', 2, Date.now());
    }
  }

  /** Shows one trick. Fetching needs a real ball. */
  trick(id: string): void {
    this.setPeek(false);
    const lucky = id === 'dig' && Math.random() < 1 / 3 && this.settings().animations['treasure']?.on !== false;
    if (id === 'fetch') this.toy.throw();
    else this.brain.preview(lucky ? 'treasure' : id, Date.now());
  }

  // Going places

  /** Runs to a point, waits there, and comes back home. */
  private go(to: Point, seconds: number, level: Level, arrive: () => void): void {
    this.setPeek(false);
    this.motion.visit(to, seconds);
    this.trip = { phase: this.trip.phase === 'go' ? 'go' : null, level, arrive };
  }

  /** Comes to where the cursor is, for 5 to 10 seconds. */
  private come(): void {
    this.senses.stopListening();
    this.go(this.readCursor(), 5 + Math.random() * 5, 4, () => this.brain.play(oneOf(GREETINGS), 2, Date.now()));
  }

  /** Keeps the running animation in step with the trip. */
  private followTrip(now: number): void {
    const phase = this.motion.visiting;
    if (phase === this.trip.phase) return;
    this.trip.phase = phase;
    if (phase === 'go' || phase === 'back') { this.brain.perform(RUN, this.trip.level, now); return; }
    this.brain.stop('run');
    this.brain.tick(now, this.surroundings());
    if (phase === 'stay') this.trip.arrive();
  }

  /** Goes for a little walk and says something on arrival. */
  stroll(where: 'you' | 'anywhere', text: string): void {
    const c = this.readCursor(), { x, y, width, height } = screen.getDisplayNearestPoint(c).workArea;
    const to = where === 'you' ? c : { x: x + width * (0.1 + Math.random() * 0.8), y: y + height * (0.25 + Math.random() * 0.7) };
    this.go(to, 6 + Math.random() * 4, 3, () => { this.say(text, 6); this.brain.play(oneOf(GREETINGS), 1, Date.now()); });
  }

  // Talking

  say(text: string, seconds: number): void { this.speech = { text, until: Date.now() + seconds * 1000 }; }

  /** Comes over to tell you something, and waits a minute for a click. */
  remind(due: Due): void {
    const now = Date.now(), clip = REMINDER_CLIPS[due.kind];
    this.reminder = due;
    this.say(due.text, PATIENCE);
    if (this.settings().calm || this.motion.held || this.motion.gliding) { this.brain.play(clip, 5, now); return; }
    this.go(this.readCursor(), PATIENCE, 5, () => this.brain.play(clip, 5, Date.now()));
  }

  private endReminder(): void {
    if (this.reminder) this.brain.stop(REMINDER_CLIPS[this.reminder.kind]);
    this.reminder = null;
    this.speech = null;
  }

  /** Breathes with you for the chosen time. */
  relax(): void {
    const begin = (): void => {
      const now = Date.now();
      this.relaxing = true;
      this.speech = null;
      this.reminders.startRelax(now);
      this.motion.linger(this.reminders.relaxLeft(now) / 1000 + 5);
      this.brain.play('breathe', 5, now);
    };
    if (this.settings().calm || this.motion.visiting === 'stay') begin();
    else this.go(this.readCursor(), PATIENCE, 5, begin);
  }

  private endRelax(finished: boolean): void {
    this.relaxing = false;
    this.reminders.stopRelax();
    this.brain.stop('breathe');
    if (finished) { this.say('That was lovely. Ready when you are.', 6); this.heartsAt = Date.now(); this.motion.linger(6); } else this.motion.endVisit();
  }

  words(now = Date.now()): string | null {
    if (this.relaxing) return `${this.reminders.inhaling(now) ? 'Breathe in…' : 'Breathe out…'}  ${clock(this.reminders.relaxLeft(now))}`;
    if (this.speech) return this.speech.text;
    const focus = this.reminders.focus(now);
    if (focus) return `${focus.phase === 'work' ? 'Focus' : 'Break'}  ${clock(focus.left)}`;
    return this.settings().note || null;
  }

  /** Everything that happens by the clock. Runs about once a second. */
  private everySecond(now: number): void {
    this.idleSeconds = this.readIdle();
    this.lessMotion = systemPreferences.getAnimationSettings().prefersReducedMotion;
    this.sense(this.senses.idle(this.idleSeconds, now));
    if (this.idleSeconds > 300) this.reminders.away(now);
    this.waiting.push(...this.reminders.tick(now));
    const spent = this.reminders.spent(), { messages } = this.store.get();
    if (messages.some(m => spent.includes(m.id))) this.change({ messages: messages.filter(m => !spent.includes(m.id)) });
    if (this.relaxing && this.reminders.breath(now) === null) this.endRelax(true);
    if (!this.reminder && !this.relaxing && this.waiting.length) this.remind(this.waiting.shift()!);

    const focusing = this.reminders.focus(now)?.phase === 'work';
    if (focusing && !this.brain.current) this.brain.play('guard-dog', 1, now);
    if (!focusing) this.brain.stop('guard-dog');
    const hour = new Date(now).getHours();
    const busy = this.brain.current !== '' || this.motion.away || this.motion.held || this.motion.gliding || this.toy.out || this.peeking
      || this.speech !== null || this.relaxing || focusing || this.senses.over || this.senses.listening(now);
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
    const s = this.settings(), cursor = this.readCursor(), size = GRID * s.scale;
    if (cursor.x !== this.cursor.x || cursor.y !== this.cursor.y) this.cursor = { ...cursor, movedAt: now };
    if (now - this.idleAt >= 1000) { this.idleAt = now; this.everySecond(now); }
    if (this.speech && now >= this.speech.until) { if (this.reminder) this.endReminder(); else this.speech = null; }

    let origin = this.motion.step(0);
    const still = !this.brain.current && this.motion.heading === 0;
    this.sense(this.senses.cursor(cursor, now, { origin, scale: s.scale, anchors: this.anchors, still }));
    if (this.motion.held) this.motion.drag(cursor);

    this.followTrip(now);
    const playing = this.brain.tick(now, this.surroundings());
    this.startRoaming(playing.clip, playing.startedAt, cursor);
    const wasGliding = this.motion.gliding, home = { ...this.motion.home };
    origin = this.motion.step(dt);
    if (wasGliding && !this.motion.gliding) {
      this.brain.stop('ear-glide');
      if (this.dizzyNext) this.brain.play('dizzy', 4, now);
      this.dizzyNext = false;
    }
    const saved = this.store.get().home;
    if (!this.motion.away && !this.motion.gliding && !this.motion.held && (home.x !== this.motion.home.x || saved?.x !== home.x || saved?.y !== home.y)) {
      this.store.patch({ home: this.motion.home });
    }
    this.toy.tick(now, dt, cursor);

    const head = inPicture(cursor, origin, s.scale);
    const { pose, cues, seconds } = this.stage.frame({
      now, playing, onCloud: this.motion.onCloud, breath: this.reminders.breath(now), eyeFollow: s.animations['eye-follow']?.on !== false,
      keen: this.senses.over || this.senses.listening(now),
      pointer: { x: head.x - this.anchors.head.x, y: head.y - this.anchors.head.y },
    });
    if (this.motion.heading) pose.facing = this.motion.heading;
    const sinceHearts = (now - this.heartsAt) / HEARTS_MS;
    if (sinceHearts < 1) cues.push({ cue: { kind: 'hearts', from: 0, to: 1, anchor: 'crown' }, progress: sinceHearts });
    this.picture.clear();
    this.anchors = drawScene(this.picture, pose, cues, s.look, seconds, playing.seed);
    const key = playing.clip ? `${playing.clip.id}@${playing.startedAt}` : '';
    const sound = playing.clip?.sound && now >= playing.startedAt + playing.clip.sound.at * playing.clip.seconds * 1000 && this.playingKey !== key
      ? { id: playing.clip.sound.id, volume: s.volume } : null;
    if (sound) this.playingKey = key;
    this.pet.moveTo(origin);
    this.pet.show({ pixels: this.picture.data, sound: sound && s.volume > 0 ? sound : null });
    this.pet.setClickable(this.pressed || this.picture.alphaAt(head.x, head.y) > 0);
    this.bubble.say(this.words(now), { ...origin, size }, screen.getDisplayNearestPoint({ x: Math.round(origin.x + size / 2), y: Math.round(origin.y + size / 2) }).workArea);

    if (this.brain.asleep) return 'asleep';
    const moving = this.motion.gliding || this.motion.held || this.motion.heading !== 0 || this.toy.busy || sinceHearts < 1;
    return moving || (playing.clip && playing.clip.id !== 'guard-dog') ? 'active' : 'resting';
  }

  /** The nose's place on screen, for the start-up test. */
  nose(): Point { return this.onScreen(this.anchors.nose); }

  /** Where a point of the picture is on the screen. */
  onScreen(p: Point): Point {
    const at = this.motion.step(0), { scale } = this.settings();
    return { x: at.x + (p.x + 0.5) * scale, y: at.y + (p.y + 0.5) * scale };
  }

  /** Starts the trip that belongs to an animation, once, and calls it off if the animation is cut short. */
  private startRoaming(clip: Clip | null, startedAt: number, cursor: Point): void {
    const key = clip?.roam ? `${clip.id}@${startedAt}` : '';
    if (key === this.roamKey) return;
    if (this.roamKey && !this.peeking) this.motion.cancelRoam();
    this.roamKey = key;
    if (!clip?.roam || this.peeking || (clip.roam === 'pounce' && this.motion.visiting)) return;
    this.motion.roam(clip.roam, clip.seconds, clip.roam === 'fetch' ? this.toy.at ?? cursor : cursor);
  }

  // The menu

  setPeek(on: boolean): void {
    if (on === this.peeking) return;
    this.peeking = on;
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
      { ...action('relax'), label: this.relaxing ? 'Stop relaxing' : 'Relax with me' },
      action('ball'),
      ...(this.toy.out ? [{ label: 'Put the ball away', click: () => this.toy.putAway() }] : []),
      { label: 'Do a trick', submenu: GROUPS.map(group => ({ label: GROUP_NAMES[group], submenu: [...this.clips.values()].filter(c => c.group === group).map(trick) })) },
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
      { label: focusing ? 'Stop the focus timer' : 'Start a focus timer', click: () => { if (focusing) this.reminders.stopFocus(); else this.reminders.startFocus(Date.now()); } },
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
