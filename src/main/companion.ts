import { Menu, powerMonitor, screen, systemPreferences, type MenuItemConstructorOptions } from 'electron';
import { Brain, type Level } from '../core/brain.ts';
import { GROUPS, type Clip, type Group } from '../core/clip.ts';
import { BALL, drawBall } from '../core/effects.ts';
import { Ball, Motion } from '../core/motion.ts';
import { PixelBuffer, type Point } from '../core/pixels.ts';
import { drawPoco, GRID, type Anchors } from '../core/poco.ts';
import { REST } from '../core/pose.ts';
import { drawScene } from '../core/scene.ts';
import { Senses, type Sense } from '../core/senses.ts';
import type { Settings } from '../core/settings.ts';
import { pace, Stage, type Busy } from '../core/stage.ts';
import { BUBBLE, PetWindow } from './petWindow.ts';
import type { Store } from './store.ts';

const FETCH_SECONDS = 5;
const HEARTS_MS = 1600;
const GROUP_NAMES: Record<Group, string> = { touch: 'With you', alone: 'On their own', god: 'Small miracles', helper: 'Helping out' };
const SIZES = [['Small', 1], ['Medium', 2], ['Large', 3]] as const;

/** What to play for each thing Poco notices. Loops run until the sense in `until` arrives. */
const REACTIONS: Partial<Record<Sense, { id: string; level: Level }>> = {
  near: { id: 'head-tilt', level: 2 }, hunt: { id: 'pounce', level: 2 }, pat: { id: 'head-pats', level: 4 },
  thump: { id: 'leg-thump', level: 4 }, belly: { id: 'belly-rub', level: 4 }, boop: { id: 'boop', level: 4 },
  grab: { id: 'scruff-carry', level: 4 }, throw: { id: 'ear-glide', level: 4 }, type: { id: 'paw-typing', level: 2 },
  overheat: { id: 'overheat', level: 2 }, scroll: { id: 'tug-of-war', level: 2 }, back: { id: 'welcome-home', level: 2 },
  ignored: { id: 'puppy-eyes', level: 2 },
};
const ENDS: Partial<Record<Sense, string[]>> = {
  'pat-end': ['head-pats', 'leg-thump', 'belly-rub'], 'type-end': ['paw-typing', 'overheat'], 'scroll-end': ['tug-of-war'],
  type: ['overheat'], drop: ['scruff-carry'], throw: ['scruff-carry'],
};

const screens = () => {
  const main = screen.getPrimaryDisplay();
  return [main, ...screen.getAllDisplays().filter(d => d.id !== main.id)].map(d => d.workArea);
};
/** The cursor is measured to its pixel's middle, so that a click lands on the pixel it appears to touch. */
const inPicture = (p: Point, origin: Point, scale: number): Point => ({ x: (p.x - origin.x) / scale - 0.5, y: (p.y - origin.y) / scale - 0.5 });

/** Runs Poco: reads the cursor, decides, moves, draws. */
export class Companion {
  readonly pet: PetWindow;
  readonly brain: Brain;
  readonly senses = new Senses(Date.now());
  readonly motion: Motion;
  private readonly store: Store;
  private readonly clips: Map<string, Clip>;
  private readonly stage = new Stage();
  private readonly picture = new PixelBuffer(GRID, GRID);
  private readonly quit: () => void;
  private readonly readCursor: () => Point;
  private readonly readIdle: () => number;
  private heartsAt = -Infinity;
  private lessMotion = false;
  private anchors: Anchors;
  private last = Date.now();
  private cursor = { x: 0, y: 0, movedAt: 0 };
  private idleSeconds = 0;
  private idleAt = 0;
  private pressed = false;
  private playingKey = '';
  private dizzyNext = false;
  private peeking = false;
  private timer: NodeJS.Timeout | undefined;
  private ball: { window: PetWindow; ball: Ball; picture: PixelBuffer; pressed: boolean; waitingSince: number } | null = null;
  private fetching: { until: number; pickAt: number } | null = null;

  /** `readCursor` and `readIdle` let the start-up test pretend to be a person. */
  constructor(o: { store: Store; clips: Map<string, Clip>; quit: () => void; readCursor?: () => Point; readIdle?: () => number }) {
    this.readCursor = o.readCursor ?? (() => screen.getCursorScreenPoint());
    this.readIdle = o.readIdle ?? (() => powerMonitor.getSystemIdleTime());
    this.store = o.store;
    this.clips = o.clips;
    this.quit = o.quit;
    const s = this.settings();
    this.pet = new PetWindow({ grid: GRID, scale: s.scale, overFullscreen: s.overFullscreen, bubble: BUBBLE });
    this.brain = new Brain({ clips: o.clips, settings: () => this.settings(), random: Math.random });
    this.motion = new Motion({ areas: screens(), home: s.home, size: GRID * s.scale });
    this.anchors = drawPoco(this.picture, REST, s.look, 0);
    this.pet.on('press', () => { this.pressed = true; this.sense(this.senses.press(this.readCursor(), Date.now())); });
    this.pet.on('release', () => this.letGo());
    this.pet.on('menu', () => this.menu().popup());
    for (const change of ['display-added', 'display-removed', 'display-metrics-changed'] as const) {
      screen.on(change as 'display-added', () => { this.motion.setAreas(screens()); this.putBallAway(); });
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
  }

  stop(): void {
    clearTimeout(this.timer);
    this.putBallAway();
    this.pet.close();
  }

  settingsChanged(): void {
    const s = this.settings();
    this.pet.setScale(s.scale);
    this.pet.setOverFullscreen(s.overFullscreen);
    this.motion.resize(GRID * s.scale);
  }

  private letGo(): void {
    if (!this.pressed) return;
    this.pressed = false;
    const now = Date.now(), v = this.senses.velocity(now), what = this.senses.release(now);
    if (what.includes('throw')) this.motion.toss(v);
    if (what.includes('drop')) this.motion.drop();
    this.sense(what);
  }

  private sense(what: Sense[]): void {
    const now = Date.now();
    for (const s of what) {
      for (const id of ENDS[s] ?? []) this.brain.stop(id);
      if (ENDS[s]) this.brain.tick(now, this.surroundings());
      if (s === 'grab') { this.setPeek(false); this.motion.grab(this.readCursor()); }
      if (s === 'shake') this.dizzyNext = true;
      if (s === 'drop' && this.dizzyNext) { this.dizzyNext = false; this.brain.play('dizzy', 4, now); }
      if (s === 'click' || s === 'boop') {
        if (this.peeking) { this.setPeek(false); continue; }
        if (this.brain.current === 'high-five') { this.brain.stop('high-five'); this.heartsAt = now; continue; }
      }
      const reaction = REACTIONS[s];
      if (reaction) this.brain.play(reaction.id, reaction.level, now);
    }
  }

  private surroundings() {
    return {
      hour: new Date().getHours(), idleSeconds: this.idleSeconds,
      canRoam: this.motion.roomy && !this.peeking && !this.motion.held && !this.motion.gliding,
    };
  }

  /** One step of Poco's life. Returns how busy Poco is, which sets how soon the next step comes. */
  tick(): Busy {
    const now = Date.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const s = this.settings(), cursor = this.readCursor();
    if (cursor.x !== this.cursor.x || cursor.y !== this.cursor.y) this.cursor = { ...cursor, movedAt: now };
    if (now - this.idleAt >= 1000) {
      this.idleAt = now;
      this.idleSeconds = this.readIdle();
      this.lessMotion = systemPreferences.getAnimationSettings().prefersReducedMotion;
      this.sense(this.senses.idle(this.idleSeconds, now));
    }
    let origin = this.motion.step(0);
    this.sense(this.senses.cursor(cursor, now, { origin, scale: s.scale, anchors: this.anchors }));
    if (this.motion.held) this.motion.drag(cursor);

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
    this.moveBall(now, dt, cursor);

    const head = inPicture(cursor, origin, s.scale);
    const { pose, cues, seconds } = this.stage.frame({
      now, playing, onCloud: this.motion.onCloud, breath: null, eyeFollow: s.animations['eye-follow']?.on !== false,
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
    this.pet.show({ pixels: this.picture.data, text: null, clock: null, sound: sound && s.volume > 0 ? sound : null });
    this.pet.setClickable(this.pressed || this.picture.alphaAt(head.x, head.y) > 0);

    if (this.brain.asleep) return 'asleep';
    return playing.clip || this.motion.away || this.motion.gliding || this.motion.held || this.ball || sinceHearts < 1 ? 'active' : 'resting';
  }

  /** The nose's place on screen, for the start-up test. */
  nose(): Point {
    const at = this.motion.step(0), { scale } = this.settings();
    return { x: at.x + (this.anchors.nose.x + 0.5) * scale, y: at.y + (this.anchors.nose.y + 0.5) * scale };
  }

  /** The ball and its window, for the start-up test. */
  toy(): { window: PetWindow; at: Point } | null {
    return this.ball && { window: this.ball.window, at: { ...this.ball.ball.at } };
  }

  private roamKey = '';
  /** Starts the trip that belongs to an animation, once, and calls it off if the animation is cut short. */
  private startRoaming(clip: Clip | null, startedAt: number, cursor: Point): void {
    const key = clip?.roam ? `${clip.id}@${startedAt}` : '';
    if (key === this.roamKey) return;
    if (this.roamKey && !this.peeking) this.motion.cancelRoam();
    this.roamKey = key;
    if (!clip?.roam || this.peeking) return;
    this.motion.roam(clip.roam, clip.seconds, clip.roam === 'fetch' ? this.ball?.ball.at : cursor);
  }

  setSize(scale: Settings['scale']): void {
    this.setPeek(false);
    this.putBallAway();
    this.store.patch({ scale });
    this.settingsChanged();
  }

  setPeek(on: boolean): void {
    if (on === this.peeking) return;
    this.peeking = on;
    this.motion.peek(on);
  }

  throwBall(): void {
    if (this.ball) { this.putBallAway(); return; }
    const s = this.settings(), r = (BALL.r + 1) * s.scale, home = this.motion.home, size = GRID * s.scale;
    const x = home.x + size * (home.x > screens()[0]!.x + size ? -0.1 : 1.1);
    const window = new PetWindow({ grid: BALL.grid, scale: s.scale, overFullscreen: s.overFullscreen });
    const ball = new Ball(screens(), { x, y: home.y + size * 0.4 }, r);
    this.ball = { window, ball, picture: new PixelBuffer(BALL.grid, BALL.grid), pressed: false, waitingSince: 0 };
    window.on('press', () => { if (this.ball) { this.ball.pressed = true; ball.hold(this.readCursor()); } });
    window.on('release', () => {
      if (!this.ball?.pressed) return;
      this.ball.pressed = false;
      ball.toss(this.senses.velocity(Date.now()));
      this.ball.waitingSince = Date.now();
    });
    window.on('menu', () => this.putBallAway());
  }

  private putBallAway(): void {
    this.ball?.window.close();
    this.ball = null;
    this.fetching = null;
  }

  private moveBall(now: number, dt: number, cursor: Point): void {
    const b = this.ball;
    if (!b) return;
    const s = this.settings(), size = BALL.grid * s.scale;
    if (b.pressed) b.ball.hold(cursor);
    b.ball.step(dt);
    if (this.fetching && now >= this.fetching.until) {
      this.fetching = null;
      const home = this.motion.home, full = GRID * s.scale;
      b.ball.at = { x: home.x + full * 0.1, y: home.y + full * 0.6 };
      b.ball.toss({ x: 0, y: 0 });
      if (Math.random() < 1 / 6) this.brain.play('play-bow', 4, now);
    } else if (!this.fetching && b.waitingSince && b.ball.still) {
      b.waitingSince = 0;
      if (this.brain.play('fetch', 4, now)) this.fetching = { until: now + FETCH_SECONDS * 1000, pickAt: now + FETCH_SECONDS * 470 };
    }
    b.picture.clear();
    const carried = this.fetching && now >= this.fetching.pickAt;
    if (!carried) drawBall(b.picture, s.look.ink);
    const origin = { x: b.ball.at.x - size / 2, y: b.ball.at.y - size / 2 };
    b.window.moveTo(origin);
    b.window.show({ pixels: b.picture.data, text: null, clock: null, sound: null });
    b.window.setClickable(b.pressed || Math.hypot(cursor.x - b.ball.at.x, cursor.y - b.ball.at.y) <= (BALL.r + 1) * s.scale);
  }

  menuItems(): MenuItemConstructorOptions[] {
    return [
      { label: this.ball ? 'Put the ball away' : 'Throw a ball', click: () => this.throwBall() },
      { label: this.peeking ? 'Come back out' : 'Peek from the edge', click: () => this.setPeek(!this.peeking) },
      {
        label: 'Do a trick',
        submenu: GROUPS.map(group => ({
          label: GROUP_NAMES[group],
          submenu: [...this.clips.values()].filter(c => c.group === group)
            .map(c => ({ label: c.name, click: () => { this.setPeek(false); this.brain.preview(c.id, Date.now()); } })),
        })),
      },
      {
        label: 'Size',
        submenu: SIZES.map(([label, scale]) => ({ label, type: 'radio', checked: this.store.get().scale === scale, click: () => this.setSize(scale) })),
      },
      { type: 'separator' },
      { label: 'Quit Pocoloco', click: () => this.sayGoodbye() },
    ];
  }

  menu(): Menu {
    return Menu.buildFromTemplate(this.menuItems());
  }

  private leaving = false;
  /** One last look before quitting. Asking twice quits right away. */
  sayGoodbye(): void {
    if (this.leaving || this.settings().animations['puppy-eyes']?.on === false || !this.clips.has('puppy-eyes')) { this.quit(); return; }
    this.leaving = true;
    this.brain.preview('puppy-eyes', Date.now());
    setTimeout(() => this.quit(), 1500);
  }
}
