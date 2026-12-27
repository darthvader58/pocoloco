import type { Brain } from '../core/brain.ts';
import { BALL, drawBall } from '../core/effects.ts';
import { lineOf } from '../core/ink.ts';
import { Ball, BODY, type Area, type Motion } from '../core/motion.ts';
import { PixelBuffer, type Point } from '../core/pixels.ts';
import { GRID } from '../core/poco.ts';
import { zoom, type Settings } from '../core/settings.ts';
import { PetWindow } from './petWindow.ts';

const FETCH_SECONDS = 5;
/** When, during fetch, the ball is in Poco's mouth. */
const PICKED_UP = 0.47;
const LEFT_ALONE = 60_000;
/** The ball can be picked up at least this many screen pixels from its middle, however small it is. */
const EASY = 9;

/** The ball: its window, how it flies, and sending Poco after it. */
export class Toy {
  private readonly o: { settings: () => Settings; screens: () => Area[]; cursor: () => Point; velocity: () => Point; motion: Motion; brain: Brain };
  private ball: { window: PetWindow; body: Ball; picture: PixelBuffer; pressed: boolean; thrown: boolean; touchedAt: number } | null = null;
  private fetchFrom: number | null = null;

  constructor(o: Toy['o']) { this.o = o; }

  get out(): boolean { return this.ball !== null; }
  get at(): Point | null { return this.ball && { ...this.ball.body.at }; }
  get held(): boolean { return this.ball?.pressed ?? false; }
  get window(): PetWindow | null { return this.ball?.window ?? null; }
  /** Whether anything about the ball needs drawing. */
  get busy(): boolean { return this.ball !== null && (this.ball.pressed || this.fetchFrom !== null || !this.ball.body.still); }

  /** Throws the ball from beside Poco across the screen. Poco runs after it. */
  throw(): void {
    const s = this.o.settings(), scale = zoom(s.scale), size = GRID * scale, { place } = this.o.motion;
    const middle = place.x + size / 2, areas = this.o.screens();
    const area = areas.find(a => middle >= a.x && middle <= a.x + a.width) ?? areas[0]!;
    const way = middle > area.x + area.width / 2 ? -1 : 1, from = { x: middle + way * size * 0.55, y: place.y + size * 0.4 };
    const toss = (): void => {
      const b = this.ball;
      if (!b || b.pressed) return;
      this.giveUp();
      b.body.at = { ...from };
      b.body.toss({ x: way * area.width * (0.45 + Math.random() * 0.4), y: -(450 + Math.random() * 350) });
      b.thrown = true;
      b.touchedAt = Date.now();
    };
    if (this.ball) { toss(); return; }
    const window = new PetWindow({ grid: BALL.grid, scale, overFullscreen: s.overFullscreen });
    const body = new Ball(areas, from, (BALL.r + 1) * scale);
    body.hold(from);
    this.ball = { window, body, picture: new PixelBuffer(BALL.grid, BALL.grid), pressed: false, thrown: false, touchedAt: Date.now() };
    window.on('press', () => {
      if (!this.ball || this.fetchFrom !== null) return;
      this.ball.pressed = true;
      body.hold(this.o.cursor());
    });
    window.on('release', () => {
      if (!this.ball?.pressed) return;
      Object.assign(this.ball, { pressed: false, thrown: true, touchedAt: Date.now() });
      body.toss(this.o.velocity());
    });
    window.on('menu', () => this.putAway());
    void window.ready.then(toss);
  }

  putAway(): void {
    this.ball?.window.close();
    this.ball = null;
    this.giveUp();
  }

  /** The screens changed. The ball stays in the game. If Poco had to give up the run for it, Poco starts again. */
  setAreas(areas: Area[]): void {
    if (!this.ball) return;
    if (this.fetchFrom !== null && !this.o.motion.away) { this.ball.thrown = true; this.giveUp(); }
    this.ball.body.setAreas(areas);
  }

  /** Ends a fetch whose ball has gone somewhere else. */
  private giveUp(): void {
    if (this.fetchFrom !== null) this.o.brain.stop('fetch');
    this.fetchFrom = null;
  }

  tick(now: number, dt: number, cursor: Point): void {
    const b = this.ball;
    if (!b) return;
    const s = this.o.settings(), { ink } = s.look, scale = zoom(s.scale), size = BALL.grid * scale, { brain, motion } = this.o;
    if (b.pressed) b.body.hold(cursor);
    b.body.step(dt);
    const carried = this.fetchFrom !== null && now >= this.fetchFrom + FETCH_SECONDS * PICKED_UP * 1000;
    if (this.fetchFrom !== null && now >= this.fetchFrom + FETCH_SECONDS * 1000) {
      this.fetchFrom = null;
      b.touchedAt = now;
      b.body.at = { x: motion.home.x + GRID * scale * 0.55, y: motion.home.y + GRID * scale * 0.66 };
      b.body.toss({ x: (Math.random() < 0.5 ? -1 : 1) * 90 * scale, y: -150 * scale });
      if (Math.random() < 1 / 6) brain.play('play-bow', 4, now);
    } else if (this.fetchFrom !== null && brain.current !== 'fetch') {
      // Something came in between. The ball stays where it is, or falls out of Poco's mouth.
      this.fetchFrom = null;
      b.touchedAt = now;
      if (carried) {
        const { place } = motion, way = motion.heading < 0 ? 1 - BODY.mouth : BODY.mouth;
        b.body.at = { x: place.x + GRID * scale * way, y: place.y + GRID * scale * 0.66 };
        b.body.toss({ x: 0, y: 0 });
      }
    } else if (this.fetchFrom === null && b.thrown && b.body.still && !motion.held && !motion.gliding) {
      b.thrown = false;
      if (brain.play('fetch', 4, now)) this.fetchFrom = now;
    } else if (!this.busy && now - b.touchedAt > LEFT_ALONE) {
      this.putAway();
      return;
    }
    b.picture.clear();
    if (this.fetchFrom === null || !carried) drawBall(b.picture, ink);
    b.window.moveTo({ x: b.body.at.x - size / 2, y: b.body.at.y - size / 2 });
    b.window.show({ pixels: b.picture.data, line: lineOf(ink), sound: null });
    b.window.setClickable(b.pressed || Math.hypot(cursor.x - b.body.at.x, cursor.y - b.body.at.y) <= Math.max(EASY, (BALL.r + 1) * scale));
  }
}
