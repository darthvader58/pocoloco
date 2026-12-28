import type { RoamId } from './clip.ts';
import type { Point } from './pixels.ts';
import { FLOOR, GRID } from './poco.ts';

export interface Area { x: number; y: number; width: number; height: number }

/** The part of the picture Poco's body fills, as fractions of its size. */
export const BODY = { left: 18 / GRID, right: 78 / GRID, top: 20 / GRID, bottom: (FLOOR + 1) / GRID, mouth: 68 / 96 } as const;

const GRAVITY = 900;
const FALL = 160;
const FASTEST = 2600;
const BOUNCE = 0.6;
/** How hard Poco jumps when thrown along the floor. */
const HOP = 260;
/** The usual pace, in screen pixels a second. Slow enough to see the legs move. */
export const RUN_SPEED = 260;
/** How long Poco takes to get going, and to stop again, in seconds. */
const RAMP = 0.3;
/** How far beside the cursor Poco stops, so as not to cover what you are looking at. */
const BESIDE = 12;

/** `backwards` keeps Poco facing the way it did. */
interface Stop extends Point { at: number; backwards?: boolean }
type Mode =
  | { kind: 'home' }
  | { kind: 'returning'; t: number }
  | { kind: 'held'; grip: Point }
  | { kind: 'glide'; v: Point }
  | { kind: 'visit'; phase: 'go' | 'stay' | 'back'; from: Point; to: Point; t: number; seconds: number; stay: number }
  | { kind: 'path'; stops: Stop[]; seconds: number; t: number; stay: boolean };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** How much of the way is done after `t` seconds: getting going, a steady run, and slowing down. */
function along(t: number, seconds: number): number {
  const ramp = Math.min(RAMP, seconds / 2), steady = 1 / (seconds - ramp);
  if (t >= seconds) return 1;
  if (t < ramp) return (steady * t * t) / (2 * ramp);
  if (t > seconds - ramp) return 1 - (steady * (seconds - t) ** 2) / (2 * ramp);
  return steady * (t - ramp / 2);
}

/** The screen under a point, or the closest one. */
function areaAt(areas: Area[], p: Point): Area {
  const gap = (a: Area) => Math.hypot(Math.max(a.x - p.x, 0, p.x - a.x - a.width), Math.max(a.y - p.y, 0, p.y - a.y - a.height));
  return areas.reduce((best, a) => (gap(a) < gap(best) ? a : best));
}
const contains = (a: Area, p: Point) => p.x >= a.x && p.x <= a.x + a.width && p.y >= a.y && p.y <= a.y + a.height;

/** Where Poco is on screen. Positions are the top left corner of Poco's square picture, in screen pixels. */
export class Motion {
  private areas: Area[];
  private size: number;
  private at: Point;
  private mode: Mode = { kind: 'home' };
  home: Point;
  /** 1 while moving right, -1 while moving left, 0 otherwise. */
  heading: 1 | -1 | 0 = 0;
  /** How fast Poco runs: 1 is the usual pace. A trip that has begun goes on as it is. Tricks have their own speed. */
  pace = 1;

  constructor(o: { areas: Area[]; home: Point | null; size: number }) {
    this.areas = o.areas;
    this.size = o.size;
    const corner = this.bounds(o.areas[0]!);
    this.home = this.fit(o.home ?? { x: corner.x1 - 24, y: corner.y1 });
    this.at = { ...this.home };
  }

  private middle(p: Point): Point {
    return { x: p.x + this.size / 2, y: p.y + this.size * 0.6 };
  }

  private bounds(a: Area): { x0: number; x1: number; y0: number; y1: number } {
    return {
      x0: a.x - BODY.left * this.size, x1: a.x + a.width - BODY.right * this.size,
      y0: a.y - BODY.top * this.size, y1: a.y + a.height - BODY.bottom * this.size,
    };
  }

  /** The nearest position that keeps all of Poco on one screen. */
  private fit(p: Point): Point {
    const b = this.bounds(areaAt(this.areas, this.middle(p)));
    return { x: clamp(p.x, b.x0, b.x1), y: clamp(p.y, b.y0, b.y1) };
  }

  get gliding(): boolean { return this.mode.kind === 'glide'; }
  get held(): boolean { return this.mode.kind === 'held'; }
  get away(): boolean { return this.mode.kind === 'path' || this.mode.kind === 'returning' || this.mode.kind === 'visit'; }
  /** Whether Poco is on the way to or from somewhere that no animation is about, such as home after an interruption. */
  get sliding(): boolean { return this.mode.kind === 'returning' || (this.mode.kind === 'path' && this.mode.stay && this.mode.t < 1); }
  /** Where Poco is right now. */
  get place(): Point { return { ...this.at }; }
  get visiting(): 'go' | 'stay' | 'back' | null { return this.mode.kind === 'visit' ? this.mode.phase : null; }
  get onCloud(): boolean {
    if (this.mode.kind === 'held' || this.mode.kind === 'glide') return false;
    const high = (p: Point) => this.bounds(areaAt(this.areas, this.middle(p))).y1 - p.y > 8;
    // Leaping up from the ground is not floating.
    return high(this.at) && (this.mode.kind === 'home' || this.mode.kind === 'visit' || high(this.home));
  }
  get roomy(): boolean { return areaAt(this.areas, this.middle(this.home)).width >= this.size * 3; }

  grab(cursor: Point): void {
    this.heading = 0;
    this.mode = { kind: 'held', grip: { x: this.at.x - cursor.x, y: this.at.y - cursor.y } };
  }

  drag(cursor: Point): void {
    if (this.mode.kind !== 'held') return;
    this.at = { x: cursor.x + this.mode.grip.x, y: cursor.y + this.mode.grip.y };
  }

  /** Lets go gently. This is Poco's new home. */
  drop(): void {
    this.settle(this.fit(this.at));
  }

  /** Lets go with speed. Poco glides down and lives where it lands. */
  toss(v: Point): void {
    this.at = this.fit(this.at);
    this.heading = 0;
    const low = this.bounds(areaAt(this.areas, this.middle(this.at))).y1 - this.at.y < 8;
    this.mode = { kind: 'glide', v: { x: clamp(v.x, -FASTEST, FASTEST), y: clamp(v.y, -FASTEST / 2, low ? -HOP : FASTEST / 2) } };
  }

  private settle(p: Point): void {
    this.at = { ...p };
    this.home = { ...p };
    this.heading = 0;
    this.mode = { kind: 'home' };
  }

  /**
   * The screens changed. A trip goes on while there is still room for it, and its whole way moves along: what was on
   * the ground stays on the ground, and what was behind the edge stays behind it. Otherwise Poco is home at once.
   * Returns whether the trip goes on.
   */
  setAreas(areas: Area[]): boolean {
    if (areas.length === 0) return true;
    const m = this.mode, way: Point[] = [this.home];
    if (m.kind === 'path') way.push(this.at, ...m.stops);
    if (m.kind === 'visit') way.push(this.at, m.to);
    if (m.kind === 'glide') way.push(this.at);
    const under = (p: Point) => this.bounds(areaAt(this.areas, this.middle(p)));
    const old = way.map(p => ({ ...p, b: under(p) }));
    this.areas = areas;
    let room = true;
    for (const [i, { x, y, b }] of old.entries()) {
      const p = way[i]!, to = this.fit(p), now = under(to);
      if (b.y1 - y < 8) to.y = now.y1;
      if (Math.hypot(to.x - x, to.y - y) >= this.size && i > 0) room = false;
      if (x > b.x1) to.x = x + now.x1 - b.x1;
      if (x < b.x0) to.x = x + now.x0 - b.x0;
      Object.assign(p, to);
    }
    if (m.kind === 'held' || m.kind === 'returning') return true;
    if (m.kind !== 'home' && room) return true;
    this.settle(this.home);
    return false;
  }

  resize(size: number): void {
    const feet = { x: this.home.x + this.size / 2, y: this.home.y + BODY.bottom * this.size };
    this.size = size;
    this.settle(this.fit({ x: feet.x - size / 2, y: feet.y - BODY.bottom * size }));
  }

  /** Sends Poco on a trip that ends back at home. `target` is a screen point to pounce at or fetch from. */
  roam(id: RoamId, seconds: number, target?: Point): void {
    if (this.mode.kind === 'held' || this.mode.kind === 'glide') return;
    const b = this.bounds(areaAt(this.areas, this.middle(this.home)));
    const { x, y } = this.home, floor = b.y1, right = b.x1 - x > x - b.x0;
    const far = right ? b.x1 : b.x0, way = right ? 1 : -1, near = right ? b.x0 : b.x1;
    const px = (v: number) => clamp(v, b.x0, b.x1), py = (v: number) => clamp(v, b.y0, b.y1);
    const to = target ? { x: px(target.x - this.size / 2), y: py(target.y - this.size * 0.6) } : { x: far, y: floor };
    // Fetching starts where Poco is, and puts the mouth over the ball, whichever way Poco came.
    const here = this.mode.kind === 'visit' ? px(this.at.x) : x;
    const bite = target ? px(target.x - this.size * (here + this.size / 2 < target.x ? BODY.mouth : 1 - BODY.mouth)) : far;
    const leap = clamp(to.x - x, -this.size * 1.6, this.size * 1.6);
    // Runs back past home when there is room there, and otherwise turns early, so that no stretch is too short to see.
    const turn = Math.abs(near - x) > this.size * 1.5 ? near : x + (far - x) * 0.3;
    // The stick reaches further than Poco does, so it hits the edge first.
    const wall = px(far - way * this.size * 0.16), bump = px(wall - way * this.size * 0.4);
    const stop = (at: number, sx: number, sy: number, backwards = false): Stop => ({ at, x: sx, y: sy, backwards });
    const plans: Record<RoamId, Stop[]> = {
      dash: [stop(0.1, x, floor), stop(0.34, far, floor), stop(0.38, far, floor), stop(0.66, turn, floor), stop(0.7, turn, floor), stop(0.9, x, floor)],
      sniff: [stop(0.12, x, floor), stop(0.45, px(x + way * 260), floor), stop(0.55, px(x + way * 260), floor), stop(0.88, x, floor)],
      trot: [stop(0.12, x, floor), stop(0.46, px(x + way * 480), floor), stop(0.54, px(x + way * 480), floor), stop(0.88, x, floor)],
      drift: [stop(0.1, x, y), stop(0.3, px(x + way * 160), py(y - 120)), stop(0.5, px(x + way * 380), py(y - 80)), stop(0.7, px(x + way * 160), py(y - 140)), stop(0.9, x, y)],
      stick: [stop(0.12, x, floor), stop(0.36, wall, floor), stop(0.42, bump, floor, true), stop(0.48, wall, floor), stop(0.54, bump, floor, true), stop(0.6, wall, floor), stop(0.68, wall, floor), stop(0.9, x, floor)],
      peek: [stop(0.28, this.hidden(b, right), y), stop(0.72, this.hidden(b, right), y)],
      pounce: [stop(0.27, x, y), stop(0.38, px(x + leap * 0.7), py(y - this.size * 0.6)), stop(0.47, px(x + leap), y), stop(0.72, px(x + leap), y), stop(0.93, x, y)],
      fetch: [stop(0.08, here, floor), stop(0.42, bite, floor), stop(0.52, bite, floor), stop(0.88, x, floor)],
    };
    this.mode = { kind: 'path', stops: [stop(0, this.at.x, this.at.y), ...plans[id], stop(1, x, y)], seconds, t: 0, stay: false };
    // Looks where it is about to go, before it moves.
    const first = plans[id].find(s => Math.abs(s.x - this.at.x) > 1);
    if (first) this.heading = first.x < this.at.x ? -1 : 1;
  }

  /** Runs to a point on the screen, stays there for some seconds, and goes home again. */
  visit(target: Point, stay: number): void {
    if (this.mode.kind === 'held' || this.mode.kind === 'glide') return;
    this.travel('go', this.beside(target), stay);
  }

  /** Changes how much longer Poco stays where it is visiting. */
  linger(seconds: number): void {
    if (this.mode.kind === 'visit' && this.mode.phase === 'stay') { this.mode.t = 0; this.mode.stay = seconds; }
  }

  /** Makes sure that Poco stays at least this long. */
  atLeast(seconds: number): void {
    if (this.mode.kind === 'visit' && this.mode.stay - this.mode.t < seconds) this.linger(seconds);
  }

  endVisit(): void {
    if (this.mode.kind === 'visit' && this.mode.phase !== 'back') this.travel('back', this.home, 0);
  }

  private travel(phase: 'go' | 'back', to: Point, stay: number): void {
    const seconds = Math.max(0.45, this.time(to) + RAMP);
    this.mode = { kind: 'visit', phase, from: { ...this.at }, to: { ...to }, t: 0, seconds, stay };
    if (Math.abs(to.x - this.at.x) > 1) this.heading = to.x < this.at.x ? -1 : 1;
  }

  /** How many seconds it takes to run to a place. */
  private time(to: Point): number {
    return Math.hypot(to.x - this.at.x, to.y - this.at.y) / (RUN_SPEED * this.pace);
  }

  /** Where to stand next to a point: on the side Poco comes from, unless there is no room. */
  private beside(target: Point): Point {
    const b = this.bounds(areaAt(this.areas, target));
    const left = target.x - BESIDE - BODY.right * this.size, right = target.x + BESIDE - BODY.left * this.size;
    const fromLeft = this.at.x + this.size / 2 < target.x;
    const x = fromLeft ? (left >= b.x0 ? left : right) : (right <= b.x1 ? right : left);
    return { x: clamp(x, b.x0, b.x1), y: clamp(target.y - this.size * 0.62, b.y0, b.y1) };
  }

  private hidden(b: { x0: number; x1: number }, right: boolean): number {
    const half = ((BODY.right - BODY.left) * this.size) / 2;
    return right ? b.x1 + half : b.x0 - half;
  }

  /** Tucks Poco halfway behind the nearest side of the screen, or brings Poco back. */
  peek(on: boolean): void {
    if (!on) { this.cancelRoam(); return; }
    const b = this.bounds(areaAt(this.areas, this.middle(this.home)));
    const right = b.x1 - this.home.x <= this.home.x - b.x0;
    const to = { x: this.hidden(b, right), y: this.home.y };
    this.mode = { kind: 'path', seconds: Math.max(1.2, this.time(to) + RAMP), t: 0, stay: true, stops: [{ at: 0, ...this.at }, { at: 1, ...to }] };
  }

  cancelRoam(): void {
    if (this.mode.kind === 'path') this.mode = { kind: 'returning', t: 0 };
  }

  /** Moves time forward and returns where to draw Poco. */
  step(dt: number): Point {
    const before = this.at.x;
    const m = this.mode;
    if (m.kind === 'glide') this.glide(m.v, dt);
    else if (m.kind === 'path') this.follow(m, dt);
    else if (m.kind === 'visit') this.call(m, dt);
    else if (m.kind === 'returning') {
      m.t += dt;
      const far = Math.hypot(this.home.x - this.at.x, this.home.y - this.at.y), speed = RUN_SPEED * this.pace * Math.min(1, m.t / RAMP);
      const k = far > 0 ? Math.min(1 - 0.0008 ** dt, (speed * dt) / far) : 1;
      this.at = { x: this.at.x + (this.home.x - this.at.x) * k, y: this.at.y + (this.home.y - this.at.y) * k };
      if (Math.hypot(this.home.x - this.at.x, this.home.y - this.at.y) < 1.5) this.settle(this.home);
    }
    if (this.mode.kind === 'path' || this.mode.kind === 'returning' || (this.mode.kind === 'visit' && this.mode.phase !== 'stay')) {
      const backwards = m.kind === 'path' && m.stops.find(s => s.at > m.t)?.backwards;
      if (Math.abs(this.at.x - before) > 0.4 && !backwards) this.heading = this.at.x > before ? 1 : -1;
    } else this.heading = 0;
    return this.at;
  }

  private call(m: Extract<Mode, { kind: 'visit' }>, dt: number): void {
    m.t += dt;
    if (m.phase === 'stay') {
      if (m.t >= m.stay) this.travel('back', this.home, 0);
      return;
    }
    const k = along(m.t, m.seconds);
    this.at = { x: m.from.x + (m.to.x - m.from.x) * k, y: m.from.y + (m.to.y - m.from.y) * k };
    if (k < 1) return;
    if (m.phase === 'back') this.settle(this.home);
    else { m.phase = 'stay'; m.t = 0; }
  }

  private follow(m: Extract<Mode, { kind: 'path' }>, dt: number): void {
    m.t += dt / m.seconds;
    if (m.t >= 1) {
      const end = m.stops.at(-1)!;
      if (m.stay) this.at = { x: end.x, y: end.y };
      else this.settle(this.home);
      return;
    }
    const i = m.stops.findLastIndex(s => s.at <= m.t), a = m.stops[i]!, b = m.stops[i + 1]!;
    // Hiding is an ordinary run. Tricks speed up and slow down between any two stops.
    const k = (m.t - a.at) / (b.at - a.at), smooth = m.stay ? along(m.t * m.seconds, m.seconds) : k * k * (3 - 2 * k);
    this.at = { x: a.x + (b.x - a.x) * smooth, y: a.y + (b.y - a.y) * smooth };
  }

  private glide(v: Point, dt: number): void {
    v.y = Math.min(FALL, v.y + GRAVITY * dt);
    v.x *= 0.45 ** dt;
    const next = { x: this.at.x + v.x * dt, y: this.at.y + v.y * dt };
    const here = areaAt(this.areas, this.middle(this.at)), b = this.bounds(here);
    const over = this.areas.find(a => a !== here && contains(a, this.middle(next)));
    // Between two screens Poco may straddle the edge. Anywhere else the edge is a wall.
    const beside = (side: 1 | -1) => this.areas.some(a => a !== here && contains(a, { x: side > 0 ? here.x + here.width + 1 : here.x - 1, y: this.middle(next).y }));
    if (!over) {
      if (next.x < b.x0 && !beside(-1)) { next.x = b.x0; v.x = Math.abs(v.x) * BOUNCE; }
      if (next.x > b.x1 && !beside(1)) { next.x = b.x1; v.x = -Math.abs(v.x) * BOUNCE; }
    }
    if (next.y < b.y0) { next.y = b.y0; v.y = Math.max(0, v.y); }
    this.at = next;
    if (v.y >= 0 && next.y >= this.bounds(areaAt(this.areas, this.middle(next))).y1) this.settle(this.fit(next));
  }
}

/** A ball to play with. Positions are its center. */
export class Ball {
  private areas: Area[];
  private readonly r: number;
  private v: Point = { x: 0, y: 0 };
  at: Point;
  still = false;
  held = false;

  constructor(areas: Area[], at: Point, r: number) {
    this.areas = areas;
    this.r = r;
    this.at = { ...at };
  }

  /** The screens changed. The ball rolls on from where it is, or back onto the nearest screen. */
  setAreas(areas: Area[]): void {
    if (areas.length === 0) return;
    this.areas = areas;
    this.still = false;
  }

  hold(cursor: Point): void {
    this.held = true;
    this.still = false;
    this.at = { ...cursor };
  }

  toss(v: Point): void {
    this.held = false;
    this.still = false;
    this.v = { x: clamp(v.x, -3000, 3000), y: clamp(v.y, -3000, 3000) };
  }

  step(dt: number): Point {
    if (this.held || this.still) return this.at;
    const a = areaAt(this.areas, this.at), floor = a.y + a.height - this.r;
    this.v.y += 1800 * dt;
    this.v.x *= 0.6 ** dt;
    this.at = { x: this.at.x + this.v.x * dt, y: this.at.y + this.v.y * dt };
    const open = this.areas.some(o => o !== a && contains(o, this.at));
    if (!open) {
      if (this.at.x < a.x + this.r) { this.at.x = a.x + this.r; this.v.x = Math.abs(this.v.x) * 0.7; }
      if (this.at.x > a.x + a.width - this.r) { this.at.x = a.x + a.width - this.r; this.v.x = -Math.abs(this.v.x) * 0.7; }
      if (this.at.y < a.y + this.r) { this.at.y = a.y + this.r; this.v.y = Math.abs(this.v.y) * 0.4; }
    }
    if (this.at.y >= floor) {
      this.at.y = floor;
      this.v.y = this.v.y > 120 ? -this.v.y * 0.62 : 0;
      this.v.x *= 0.05 ** dt;
      if (this.v.y === 0 && Math.abs(this.v.x) < 12) this.still = true;
    }
    return this.at;
  }
}
