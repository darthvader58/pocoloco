import type { Point } from './pixels.ts';
import { GRID, type Anchors } from './poco.ts';

export type Sense =
  | 'near' | 'hunt' | 'pat' | 'thump' | 'belly' | 'pat-end' | 'boop' | 'click' | 'grab' | 'shake' | 'drop' | 'throw'
  | 'on-halo' | 'on-head' | 'on-belly' | 'on-paws' | 'on-tail' | 'come'
  | 'type' | 'overheat' | 'type-end' | 'scroll' | 'scroll-end' | 'back' | 'ignored';

/** Where Poco is drawn: the screen position of the picture, its scale, and the parts in it. */
export interface PetPlace {
  origin: Point;
  scale: number;
  anchors: Anchors;
  /** False while Poco is busy, when hovering does nothing new. */
  still?: boolean;
}

export type Part = 'halo' | 'head' | 'belly' | 'paws' | 'tail';

/** Which part of a sitting Poco is under a point in the picture. `scale` is how many screen pixels each of its pixels fills. */
export function partAt(p: Point, a: Anchors, scale: number): Part | null {
  const inside = (x: number, y: number, rx: number, ry: number) => ((p.x - x) / rx) ** 2 + ((p.y - y) / ry) ** 2 <= 1;
  if (inside(a.crown.x + 2.5, a.crown.y - 7.5, 13, Math.max(6, REACH.halo / scale))) return 'halo';
  if (inside(a.head.x, a.head.y, 27, 19)) return 'head';
  if (inside(a.paws.x, a.paws.y, 19, 3.8)) return 'paws';
  if (inside(a.belly.x + 19, a.belly.y - 4, 8, 11)) return 'tail';
  if (inside(a.belly.x, a.belly.y, 15, 13)) return 'belly';
  return null;
}

const NEAR = { px: 120, ms: 1500, again: 20_000 };
/** Poco leaps at a cursor that darts back and forth. A single sweep is only somebody working. */
const HUNT = { px: 600, speed: 1800, ms: 250, again: 20_000, turns: 2, within: 1000, wide: 40, afterPat: 2000 };
/** `off` is how long a stroke may leave Poco, because hands overshoot. */
const PAT = { turns: 3, within: 2400, quiet: 1300, thump: 3000, belly: 6000, off: 300 };
const HOVER_MS = 600;
/** After a click on Poco, how long Poco waits to be shown where to go, and what counts as somewhere else. */
const CALL = { ms: 6000, px: 60, rest: 350 };
const TAP = { ms: 250, px: 4 };
/** The least room to touch Poco, in screen pixels, so that a small Poco is not hard to pet. */
const REACH = { head: 22, body: 44, nose: 7, halo: 5 };
/** Half of the width of Poco with the cloud, in the picture. */
const HALF = 34;
const SHAKE = { turns: 4, within: 1000, px: 40, again: 1500 };
const THROW_SPEED = 900;
const TYPING = { quiet: 1200, window: 4000, hot: 36, cool: 24 };
const AWAY = 600;
const IGNORED = 20 * 60_000;

/** Counts how often a movement along a line changes direction. */
class Swing {
  private readonly least: number;
  private way = 0;
  private edge: number | null = null;
  turns: number[] = [];
  constructor(least: number) { this.least = least; }
  add(x: number, now: number): void {
    if (this.edge === null) { this.edge = x; return; }
    if (this.way === 0) { if (Math.abs(x - this.edge) >= this.least) { this.way = Math.sign(x - this.edge); this.edge = x; } return; }
    if ((x - this.edge) * this.way > 0) this.edge = x;
    else if (Math.abs(x - this.edge) >= this.least) { this.way = -this.way; this.edge = x; this.turns.push(now); }
  }
  within(ms: number, now: number): number {
    this.turns = this.turns.filter(t => t > now - Math.max(ms, 3000));
    return this.turns.filter(t => t >= now - ms).length;
  }
  reset(): void { this.way = 0; this.edge = null; this.turns = []; }
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Turns raw cursor, key and wheel activity into things Poco can react to. Times are in milliseconds. */
export class Senses {
  private trail: { t: number; p: Point }[] = [];
  private pet: PetPlace | null = null;
  private restAt: Point = { x: NaN, y: NaN };
  private restSince = 0;
  private nearDone = false;
  private quietUntil = { near: 0, hunt: 0, shake: 0 };
  private readonly strokes = [new Swing(4), new Swing(4)] as const;
  private strayedAt: number | null = null;
  private readonly darts = [new Swing(HUNT.wide), new Swing(HUNT.wide)] as const;
  private readonly swings = new Swing(SHAKE.px);
  private pat: { since: number; stage: number } | null = null;
  private held: { at: Point; since: number; nose: boolean; grabbed: boolean } | null = null;
  private keys: number[] = [];
  private typing: 'no' | 'yes' | 'hot' = 'no';
  private wheelAt: number | null = null;
  private away = false;
  private touchedAt: number;
  private calledUntil = -Infinity;
  private part: Part | null = null;
  private shownPart: Part | null = null;
  private shownAt: Point = { x: NaN, y: NaN };
  /** True when real clicks anywhere on the screen are reported to `clicked`. */
  seesClicks = false;

  constructor(now: number) { this.touchedAt = now; }

  /** Whether the cursor is on Poco. */
  get over(): boolean { return this.part !== null; }

  get petting(): boolean { return this.pat !== null; }

  /** Whether Poco was just clicked and is waiting for you to click somewhere else. */
  listening(now: number): boolean { return now < this.calledUntil; }
  stopListening(): void { this.calledUntil = -Infinity; }
  /** Poco is on the way to the cursor, so finding it nearby will be no surprise. */
  coming(now: number): void {
    this.stopListening();
    this.nearDone = true;
    this.quietUntil.near = now + NEAR.again;
  }

  private gap(p: Point, pet: PetPlace): number {
    const { head } = pet.anchors;
    return distance(p, { x: pet.origin.x + head.x * pet.scale, y: pet.origin.y + head.y * pet.scale }) - head.r * pet.scale;
  }

  /** Whether a point is far enough from Poco, and from the cloud, to be a place to go. */
  private elsewhere(p: Point, pet: PetPlace): boolean {
    const x = (p.x - pet.origin.x) / pet.scale, y = (p.y - pet.origin.y) / pet.scale;
    return this.gap(p, pet) >= CALL.px && !(Math.abs(x - GRID / 2) <= HALF && y >= 0 && y <= GRID);
  }

  /** The mouse was pressed somewhere on the screen. */
  clicked(p: Point, now: number): Sense[] {
    if (!this.listening(now) || !this.pet || !this.elsewhere(p, this.pet)) return [];
    this.coming(now);
    return ['come'];
  }

  /** Call on every tick, even when the cursor is still. */
  cursor(p: Point, now: number, pet: PetPlace): Sense[] {
    const out: Sense[] = [];
    this.pet = pet;
    this.trail.push({ t: now, p });
    while (this.trail.length > 1 && this.trail[0]!.t < now - 500) this.trail.shift();
    if (this.held) this.whileHeld(p, now, out);
    else {
      this.whilePetting(p, now, pet, out);
      this.whileMoving(p, now, pet, out);
    }
    if (this.typing !== 'no' && now - this.keys.at(-1)! >= TYPING.quiet) { this.typing = 'no'; this.keys = []; out.push('type-end'); }
    if (this.wheelAt !== null && now - this.wheelAt >= TYPING.quiet) { this.wheelAt = null; out.push('scroll-end'); }
    return out;
  }

  private whileHeld(p: Point, now: number, out: Sense[]): void {
    const held = this.held!;
    if (!held.grabbed && distance(p, held.at) >= TAP.px) {
      held.grabbed = true;
      this.stopListening();
      this.swings.reset();
      if (this.pat) { this.pat = null; out.push('pat-end'); }
      out.push('grab');
    }
    if (!held.grabbed) return;
    this.swings.add(p.x, now);
    if (now >= this.quietUntil.shake && this.swings.within(SHAKE.within, now) >= SHAKE.turns) {
      this.quietUntil.shake = now + SHAKE.again;
      out.push('shake');
    }
  }

  private whilePetting(p: Point, now: number, pet: PetPlace, out: Sense[]): void {
    const g = { x: (p.x - pet.origin.x) / pet.scale, y: (p.y - pet.origin.y) / pet.scale };
    const { head } = pet.anchors, belly = partAt(g, pet.anchors, pet.scale) === 'belly', least = REACH.head / pet.scale;
    // Once petting starts Poco may roll over, so the whole of Poco counts.
    const over = this.pat
      ? distance(g, { x: 48, y: 60 }) < Math.max(44, REACH.body / pet.scale)
      : belly || ((g.x - head.x) / Math.max(29, least)) ** 2 + ((g.y - head.y) / Math.max(21, least)) ** 2 <= 1;
    const [across, along] = this.strokes;
    if (over) { this.strayedAt = null; across.add(p.x, now); along.add(p.y, now); } else this.strayedAt ??= now;
    const gone = this.strayedAt !== null && now - this.strayedAt >= PAT.off;
    const ms = this.pat ? PAT.quiet : PAT.within, turns = Math.max(across.within(ms, now), along.within(ms, now));
    if (!this.pat) {
      if (over && turns >= PAT.turns) {
        this.pat = { since: now, stage: belly ? 2 : 0 };
        this.touchedAt = now;
        out.push(belly ? 'belly' : 'pat');
      } else if (gone) { across.reset(); along.reset(); }
      return;
    }
    if (gone || turns < 1) {
      this.pat = null;
      across.reset();
      along.reset();
      this.quietUntil.hunt = Math.max(this.quietUntil.hunt, now + HUNT.afterPat);
      out.push('pat-end');
      return;
    }
    this.touchedAt = now;
    const lasted = now - this.pat.since;
    if (this.pat.stage === 0 && lasted >= PAT.thump) { this.pat.stage = 1; out.push('thump'); }
    if (this.pat.stage === 1 && lasted >= PAT.belly) { this.pat.stage = 2; out.push('belly'); }
  }

  private whileMoving(p: Point, now: number, pet: PetPlace, out: Sense[]): void {
    const gap = this.gap(p, pet);
    if (!(distance(p, this.restAt) <= 3)) { this.restAt = p; this.restSince = now; this.nearDone = false; }
    const rested = now - this.restSince;
    this.part = partAt({ x: (p.x - pet.origin.x) / pet.scale, y: (p.y - pet.origin.y) / pet.scale }, pet.anchors, pet.scale);
    // Poco's parts move during a trick. Only a hand that moves finds something new.
    if (this.part !== this.shownPart && !(distance(p, this.shownAt) <= 3)) this.shownPart = null;
    if (this.part && !this.shownPart && !this.pat && pet.still !== false && rested >= HOVER_MS) {
      this.shownPart = this.part;
      this.shownAt = p;
      out.push(`on-${this.part}`);
    }
    if (this.listening(now)) {
      // Without permission to see clicks, stopping somewhere else has to do.
      if (!this.seesClicks && rested >= CALL.rest && this.elsewhere(p, pet)) { this.coming(now); out.push('come'); }
      return;
    }
    const [side, up] = this.darts;
    if (this.part || this.pat) { side.reset(); up.reset(); return; }
    side.add(p.x, now);
    up.add(p.y, now);
    if (!this.nearDone && pet.still !== false && gap <= NEAR.px && now - this.restSince >= NEAR.ms && now >= this.quietUntil.near) {
      this.nearDone = true;
      this.quietUntil.near = now + NEAR.again;
      out.push('near');
    }
    const recent = this.trail.filter(s => s.t >= now - HUNT.ms - 20), first = recent[0]!;
    if (gap > HUNT.px || now < this.quietUntil.hunt || now - first.t < HUNT.ms) return;
    if (Math.max(side.within(HUNT.within, now), up.within(HUNT.within, now)) < HUNT.turns) return;
    let path = 0;
    for (let i = 1; i < recent.length; i++) path += distance(recent[i]!.p, recent[i - 1]!.p);
    if (path / ((now - first.t) / 1000) >= HUNT.speed) { this.quietUntil.hunt = now + HUNT.again; out.push('hunt'); }
  }

  press(p: Point, now: number): Sense[] {
    this.touchedAt = now;
    let nose = false;
    if (this.pet) {
      const { origin, scale, anchors } = this.pet;
      nose = distance({ x: (p.x - origin.x) / scale, y: (p.y - origin.y) / scale }, anchors.nose) <= Math.max(anchors.nose.r, REACH.nose / scale);
    }
    this.held = { at: p, since: now, nose, grabbed: false };
    return [];
  }

  /** Where the mouse was pressed on Poco, which is where Poco should be held. */
  get grip(): Point | null { return this.held?.at ?? null; }

  release(now: number): Sense[] {
    const held = this.held;
    this.held = null;
    if (!held) return [];
    this.touchedAt = now;
    if (held.grabbed) {
      const v = this.velocity();
      return [Math.hypot(v.x, v.y) >= THROW_SPEED ? 'throw' : 'drop'];
    }
    this.calledUntil = now + CALL.ms;
    return [held.nose && now - held.since <= TAP.ms ? 'boop' : 'click'];
  }

  /** How fast the cursor has been moving, in pixels per second. */
  velocity(): Point {
    // Counted from the last look and not from now, because a busy computer may have skipped a few.
    const b = this.trail.at(-1), a = b && (this.trail.find(s => s.t >= b.t - 100 && s !== b) ?? this.trail.at(-2));
    if (!a || !b || b.t === a.t) return { x: 0, y: 0 };
    const seconds = (b.t - a.t) / 1000;
    return { x: (b.p.x - a.p.x) / seconds, y: (b.p.y - a.p.y) / seconds };
  }

  /** A key went down. Which key it was is never known here. */
  key(now: number): Sense[] {
    this.keys.push(now);
    this.keys = this.keys.filter(t => t > now - TYPING.window);
    if (this.typing === 'no') { this.typing = 'yes'; return ['type']; }
    if (this.typing === 'yes' && this.keys.length >= TYPING.hot) { this.typing = 'hot'; return ['overheat']; }
    if (this.typing === 'hot' && this.keys.length < TYPING.cool) { this.typing = 'yes'; return ['type']; }
    return [];
  }

  /** What your typing asks for right now, for when something else came in between. */
  get typed(): Sense | null { return this.typing === 'no' ? null : this.typing === 'hot' ? 'overheat' : 'type'; }

  wheel(now: number): Sense[] {
    const started = this.wheelAt === null;
    this.wheelAt = now;
    return started ? ['scroll'] : [];
  }

  /** `seconds` is how long the whole computer has been idle. Call about once a second. */
  idle(seconds: number, now: number): Sense[] {
    if (seconds >= AWAY) this.away = true;
    if (this.away && seconds < 5) { this.away = false; this.touchedAt = now; return ['back']; }
    if (seconds < 60 && now - this.touchedAt >= IGNORED) { this.touchedAt = now; return ['ignored']; }
    return [];
  }
}
