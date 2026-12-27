import { beforeEach, describe, expect, test } from 'vitest';
import { PixelBuffer, type Point } from '../src/core/pixels.ts';
import { DEFAULT_LOOK } from '../src/core/look.ts';
import { drawPoco, GRID } from '../src/core/poco.ts';
import { REST } from '../src/core/pose.ts';
import { Senses, type Sense } from '../src/core/senses.ts';
import { zoom } from '../src/core/settings.ts';

const SCALE = 3, origin = { x: 1000, y: 500 };
const anchors = drawPoco(new PixelBuffer(GRID, GRID), REST, DEFAULT_LOOK, 0);
const pet = { origin, scale: SCALE, anchors };
const onScreen = (p: Point): Point => ({ x: origin.x + p.x * SCALE, y: origin.y + p.y * SCALE });
const HEAD = onScreen(anchors.head), NOSE = onScreen(anchors.nose), FAR = { x: 100, y: 100 };

let s: Senses, seen: Sense[];
beforeEach(() => { s = new Senses(0); seen = []; });
/** Moves the cursor along `path` between two times, 60 times a second. */
const move = (from: number, to: number, path: (ms: number) => Point): void => {
  for (let t = from; t <= to; t += 1000 / 60) seen.push(...s.cursor(path(t - from), t, pet));
};
const count = (what: Sense) => seen.filter(x => x === what).length;

test('near: resting beside Poco for 1.5 s, and not before', () => {
  const beside = { x: HEAD.x - 18 * SCALE - 100, y: HEAD.y };
  move(0, 1400, () => beside);
  expect(count('near')).toBe(0);
  move(1417, 1700, () => beside);
  expect(count('near')).toBe(1);
  move(1717, 9000, () => beside);
  expect(count('near')).toBe(1);
});

test('near: not from more than 120 px away', () => {
  move(0, 4000, () => ({ x: HEAD.x - 18 * SCALE - 140, y: HEAD.y }));
  expect(count('near')).toBe(0);
});

const dash = (speed: number) => (ms: number): Point => ({ x: HEAD.x - 500 + Math.abs((((ms / 1000) * speed) % 1000) - 500), y: HEAD.y - 200 });
test.each([[1500, 0], [2200, 1]])('hunt: %i px/s near Poco counts %i time(s)', (speed, times) => {
  move(0, 600, dash(speed));
  expect(count('hunt')).toBe(times);
});
test('hunt: a quick flick under 250 ms is not enough', () => {
  move(0, 150, dash(3000));
  move(167, 1000, () => dash(3000)(150));
  expect(count('hunt')).toBe(0);
});
test('hunt: not from more than 600 px away', () => {
  move(0, 800, ms => ({ x: FAR.x + Math.abs((ms * 3) % 200 - 100), y: FAR.y }));
  expect(count('hunt')).toBe(0);
});

const stroke = (width: number) => (ms: number): Point => ({ x: HEAD.x + Math.sin((ms / 1000) * Math.PI * 2 * 2) * width, y: HEAD.y - 20 });
test('petting: pat, then a thumping leg after 3 s, then a belly after 6 s, then it ends', () => {
  move(0, 200, stroke(20));
  expect(seen).toEqual([]);
  move(217, 2500, ms => stroke(20)(ms + 217));
  expect(seen).toEqual(['pat']);
  move(2517, 4500, ms => stroke(20)(ms + 2517));
  expect(seen).toEqual(['pat', 'thump']);
  move(4517, 7800, ms => stroke(20)(ms + 4517));
  expect(seen).toEqual(['pat', 'thump', 'belly']);
  move(7817, 9500, () => FAR);
  expect(seen).toEqual(['pat', 'thump', 'belly', 'pat-end']);
});
test('petting: stroking the air beside Poco does nothing', () => {
  move(0, 4000, ms => ({ x: stroke(20)(ms).x - 200, y: HEAD.y }));
  expect(count('pat')).toBe(0);
});
test('petting: trembling by a pixel or two is not petting', () => {
  move(0, 4000, stroke(1));
  expect(count('pat')).toBe(0);
});

const tap = (at: Point, held: number, slip = 0): Sense[] => {
  s.cursor(at, 0, pet);
  s.press(at, 0);
  const moved = s.cursor({ x: at.x + slip, y: at.y }, held - 1, pet);
  return [...moved, ...s.release(held)];
};
test('boop: a quick tap on the nose', () => { expect(tap(NOSE, 200)).toEqual(['boop']); });
test('boop: holding for over 250 ms is only a click', () => { expect(tap(NOSE, 300)).toEqual(['click']); });
test('boop: a tap on the head is only a click', () => { expect(tap({ x: HEAD.x, y: HEAD.y - 30 }, 100)).toEqual(['click']); });
test('grab: moving 4 px picks Poco up, 3 px does not', () => {
  expect(tap(NOSE, 200, 3)).toEqual(['boop']);
  s = new Senses(0);
  expect(tap(NOSE, 200, 4)[0]).toBe('grab');
});

const hold = (): void => { s.cursor(HEAD, 0, pet); s.press(HEAD, 0); seen.push(...s.cursor({ x: HEAD.x + 5, y: HEAD.y }, 10, pet)); };
const wave = (width: number) => (ms: number): Point => ({ x: HEAD.x + Math.sin((ms / 1000) * Math.PI * 2 * 3) * width, y: HEAD.y });
test('shake: wide sideways swings while held', () => {
  hold();
  move(20, 1200, wave(60));
  expect(count('shake')).toBe(1);
});
test('shake: small swings or empty hands do not count', () => {
  hold();
  move(20, 1200, wave(15));
  expect(count('shake')).toBe(0);
  s = new Senses(0);
  move(0, 1200, wave(60));
  expect(count('shake')).toBe(0);
});

test.each([[800, 'drop'], [1000, 'throw']] as const)('letting go at %i px/s is a %s', (speed, expected) => {
  hold();
  move(20, 320, ms => ({ x: HEAD.x + (ms / 1000) * speed, y: HEAD.y }));
  expect(s.velocity().x).toBeCloseTo(speed, -2);
  expect(s.release(321)).toEqual([expected]);
});
test('holding still before letting go is a drop, however fast it was before', () => {
  hold();
  move(20, 320, ms => ({ x: HEAD.x + ms * 3, y: HEAD.y }));
  move(337, 700, () => ({ x: HEAD.x + 900, y: HEAD.y }));
  expect(s.release(701)).toEqual(['drop']);
});
test('letting go without pressing is nothing', () => { expect(s.release(5)).toEqual([]); });

const type = (from: number, seconds: number, perSecond: number): void => {
  for (let i = 0; i < seconds * perSecond; i++) {
    const t = from + (i * 1000) / perSecond;
    seen.push(...s.key(t), ...s.cursor(FAR, t, pet));
  }
};
test('typing starts once and ends 1.2 s after the last key', () => {
  type(0, 2, 5);
  expect(seen).toEqual(['type']);
  seen.push(...s.cursor(FAR, 1800 + 1150, pet));
  expect(seen).toEqual(['type']);
  seen.push(...s.cursor(FAR, 1800 + 1250, pet));
  expect(seen).toEqual(['type', 'type-end']);
});
test.each([[8, 0], [10, 1]])('overheat: %i keys a second for 6 s counts %i time(s)', (rate, times) => {
  type(0, 6, rate);
  expect(count('overheat')).toBe(times);
});
test('overheat: a short burst is not enough', () => {
  type(0, 1.5, 15);
  expect(count('overheat')).toBe(0);
});

test('scrolling starts once and ends 1.2 s after it stops', () => {
  for (let t = 0; t < 1000; t += 50) seen.push(...s.wheel(t), ...s.cursor(FAR, t, pet));
  seen.push(...s.cursor(FAR, 2300, pet));
  expect(seen).toEqual(['scroll', 'scroll-end']);
});

test('back: only after 10 minutes away', () => {
  s.idle(9 * 60, 540_000);
  expect(s.idle(0, 541_000)).not.toContain('back');
  s.idle(10 * 60, 1_200_000);
  expect(s.idle(0, 1_201_000)).toContain('back');
  expect(s.idle(0, 1_202_000)).not.toContain('back');
});
test('ignored: 20 minutes without a touch, while someone is there', () => {
  const MIN = 60_000;
  expect(s.idle(0, 19 * MIN)).toEqual([]);
  expect(s.idle(0, 20 * MIN + 1)).toEqual(['ignored']);
  expect(s.idle(0, 21 * MIN)).toEqual([]);
  s.press(HEAD, 30 * MIN);
  s.release(30 * MIN + 50);
  expect(s.idle(0, 45 * MIN)).toEqual([]);
  expect(s.idle(300, 60 * MIN)).toEqual([]);
});

describe('a small Poco is still easy to touch', () => {
  const small = { origin, scale: zoom(1), anchors };
  const at = (p: Point, dx = 0, dy = 0): Point => ({ x: origin.x + p.x * zoom(1) + dx, y: origin.y + p.y * zoom(1) + dy });
  const rub = (width: number, off = 0): Sense[] => {
    const out: Sense[] = [];
    for (let t = 0; t < 2500; t += 1000 / 60) out.push(...s.cursor(at(anchors.head, off + Math.sin((t / 1000) * Math.PI * 4) * width), t, small));
    return out;
  };
  const poke = (dx: number, dy: number): Sense[] => {
    s.cursor(at(anchors.nose, dx, dy), 0, small);
    s.press(at(anchors.nose, dx, dy), 0);
    return s.release(100);
  };
  test('ordinary hand movements count as petting', () => { expect(rub(32)).toEqual(['pat']); });
  test('the halo is easy to find at every size, also when Poco looks up at the hand', () => {
    for (const pose of [REST, { ...REST, headY: -1.7, lookY: -0.6 }]) {
      const a = drawPoco(new PixelBuffer(GRID, GRID), pose, DEFAULT_LOOK, 0);
      for (const scale of [zoom(1), zoom(2), zoom(3)]) for (const off of [-3, -2, -1, 0, 1, 2, 3]) {
        const hover = (x: number, y: number): Sense[] => {
          const s = new Senses(0), p = { x: origin.x + x * scale, y: origin.y + y * scale + off }, out: Sense[] = [];
          for (let t = 0; t < 1000; t += 50) out.push(...s.cursor(p, t, { origin, scale, anchors: a }));
          return out;
        };
        expect(hover(50, 26), `halo at ${scale}, ${off} px off`).toEqual(['on-halo']);
        expect(hover(48, 45), `face at ${scale}, ${off} px off`).toEqual(['on-head']);
      }
    }
  });
  test('petting still needs to be on Poco', () => { for (const [width, off] of [[16, 30], [16, -30], [20, 50], [20, 90]] as const) { s = new Senses(0); expect(rub(width, off)).not.toContain('pat'); } });
  test('a tap within 7 px of the nose is a boop', () => { expect(poke(5, 4)).toEqual(['boop']); });
  test('a tap 10 px from the nose is only a click', () => { expect(poke(0, -10)).toEqual(['click']); });
});

describe('hovering does something different on each part', () => {
  const g = (x: number, y: number): Point => onScreen({ x, y });
  const rest = (at: Point, from = 0, ms = 900) => move(from, from + ms, () => at);
  test.each([['halo', 50, 26], ['head', 48, 45], ['belly', 48, 73], ['paws', 48, 82], ['tail', 67, 68]] as const)('%s', (part, x, y) => {
    rest(g(x, y));
    expect(seen).toEqual([`on-${part}`]);
  });
  test('only after resting there for 0.6 s, and once per visit', () => {
    rest(g(48, 45), 0, 550);
    expect(seen).toEqual([]);
    rest(g(48, 45), 567, 9000);
    expect(seen).toEqual(['on-head']);
    rest(FAR, 9600, 100);
    rest(g(48, 45), 9800);
    expect(count('on-head')).toBe(2);
  });
  test('moving on to another part gives another reaction', () => {
    rest(g(48, 45));
    rest(g(48, 82), 1000);
    expect(seen).toEqual(['on-head', 'on-paws']);
  });
  test('passing over Poco does nothing, but Poco notices', () => {
    move(0, 400, ms => g(20 + ms / 8, 45));
    expect(seen).toEqual([]);
    expect(s.over).toBe(true);
    move(417, 500, () => FAR);
    expect(s.over).toBe(false);
  });
  test('not while Poco is busy', () => {
    for (let t = 0; t < 2000; t += 16) seen.push(...s.cursor(g(48, 45), t, { ...pet, still: false }));
    expect(seen).toEqual([]);
  });
});

describe('click Poco, then somewhere else', () => {
  const call = () => { s.cursor(HEAD, 0, pet); s.press(HEAD, 0); return s.release(100); };
  test('Poco listens for 6 seconds after a click', () => {
    expect(s.listening(50)).toBe(false);
    call();
    expect(s.listening(6000)).toBe(true);
    expect(s.listening(6200)).toBe(false);
  });
  test('without permission to see clicks, stopping somewhere counts', () => {
    call();
    move(150, 400, ms => ({ x: HEAD.x - ms * 2, y: HEAD.y }));
    expect(count('come')).toBe(0);
    move(417, 1000, () => FAR);
    expect(count('come')).toBe(1);
    move(1017, 5000, () => ({ x: 300, y: 300 }));
    expect(count('come')).toBe(1);
  });
  test('stopping right beside Poco does not count', () => {
    call();
    move(150, 3000, () => ({ x: HEAD.x - 18 * SCALE - 30, y: HEAD.y }));
    expect(count('come')).toBe(0);
  });
  test('with permission, only a real click counts', () => {
    s.seesClicks = true;
    call();
    move(150, 1500, () => FAR);
    expect(seen).toEqual([]);
    expect(s.clicked(FAR, 1600)).toEqual(['come']);
    expect(s.clicked(FAR, 1700)).toEqual([]);
  });
  test('a click elsewhere without clicking Poco first is none of our business', () => {
    s.seesClicks = true;
    s.cursor(FAR, 0, pet);
    expect(s.clicked(FAR, 100)).toEqual([]);
  });
  test('dragging Poco does not call Poco', () => {
    hold();
    s.release(200);
    expect(s.listening(300)).toBe(false);
  });
  test('Poco can be told to stop listening', () => {
    call();
    s.stopListening();
    expect(s.listening(200)).toBe(false);
  });
});

describe('ordinary hands', () => {
  const place = (scale: number) => ({ origin, scale, anchors });
  const at = (scale: number, x: number, y: number): Point => ({ x: origin.x + x * scale, y: origin.y + y * scale });
  /** Strokes from one place in the picture to another and back, `rate` times a second. */
  const rub = (scale: number, a: [number, number], b: [number, number], rate: number, ms = 5000): Sense[] => {
    const out: Sense[] = [];
    for (let t = 0; t < ms; t += 1000 / 60) {
      const k = 0.5 - Math.cos((t / 1000) * Math.PI * 2 * rate) / 2;
      out.push(...s.cursor(at(scale, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k), t, place(scale)));
    }
    return out;
  };
  test.each([zoom(1), zoom(2), zoom(3)])('petting works from ear to ear, up and down, and slowly (size %d)', scale => {
    for (const [a, b, rate] of [[[22, 45], [74, 45], 1.5], [[14, 40], [82, 40], 1.5], [[48, 30], [48, 58], 1.5], [[36, 40], [60, 40], 0.5]] as const) {
      s = new Senses(0);
      const got = rub(scale, [...a], [...b], rate);
      expect(got.filter(x => x === 'pat' || x === 'pat-end'), `${a} to ${b}`).toEqual(['pat']);
    }
  });
  test.each([zoom(1), zoom(2), zoom(3)])('stroking the belly rubs the belly at once (size %d)', scale => {
    expect(rub(scale, [40, 73], [56, 73], 2, 5000).filter(x => x !== 'near')).toEqual(['belly']);
  });
  test('petting ends soon after the hand leaves', () => {
    rub(2, [36, 40], [60, 40], 2, 2000);
    const out: Sense[] = [];
    let ended = 0;
    for (let t = 2000; t < 4000 && !ended; t += 16) { out.push(...s.cursor(FAR, t, place(2))); if (out.includes('pat-end')) ended = t; }
    expect(ended).toBeGreaterThan(0);
    expect(ended).toBeLessThan(2500);
  });

  test('a part that moves away under a still cursor is not found again', () => {
    const tail = onScreen({ x: 67, y: 68 }), moved = { ...anchors, belly: { ...anchors.belly, x: anchors.belly.x - 30 } };
    move(0, 700, () => tail);
    expect(seen).toEqual(['on-tail']);
    for (let t = 717; t < 4700; t += 16) seen.push(...s.cursor(tail, t, { ...pet, anchors: moved, still: false }));
    move(4717, 9000, () => tail);
    expect(count('on-tail')).toBe(1);
  });
  test('near: does not cut off what Poco is doing, or greet twice', () => {
    const beside = { x: HEAD.x - 18 * SCALE - 100, y: HEAD.y };
    for (let t = 0; t < 4000; t += 16) seen.push(...s.cursor(beside, t, { ...pet, still: false }));
    expect(count('near')).toBe(0);
    s = new Senses(0);
    s.cursor(HEAD, 0, pet); s.press(HEAD, 0); s.release(100);
    move(150, 600, () => FAR);
    expect(count('come')).toBe(1);
    // Poco now stands beside the cursor.
    const here = { ...pet, origin: { x: FAR.x + 80, y: FAR.y - 45 * SCALE } };
    for (let t = 700; t < 6000; t += 16) seen.push(...s.cursor(FAR, t, here));
    expect(count('near')).toBe(0);
  });

  test('hunt: one fast sweep across the screen is only work', () => {
    move(0, 400, ms => ({ x: HEAD.x - 600 + ms * 3, y: HEAD.y - 200 }));
    expect(count('hunt')).toBe(0);
  });
  test('hunt: taking the hand away after petting is not an invitation', () => {
    move(0, 2000, ms => ({ x: HEAD.x + Math.sin((ms / 1000) * Math.PI * 6) * 50, y: HEAD.y - 20 }));
    expect(count('pat')).toBe(1);
    move(2017, 2500, ms => ({ x: HEAD.x - ms * 2.4, y: HEAD.y - ms }));
    expect(count('hunt')).toBe(0);
  });

  test('carrying Poco away after a click does not call Poco', () => {
    s.cursor(HEAD, 0, pet); s.press(HEAD, 0); s.release(100);
    s.press(HEAD, 500);
    s.cursor({ x: HEAD.x + 30, y: HEAD.y }, 520, pet);
    s.release(900);
    expect(s.listening(1000)).toBe(false);
  });
  test('clicking the cloud under Poco is not somewhere else', () => {
    s.seesClicks = true;
    for (const y of [87, 92, 95]) {
      s = new Senses(0);
      s.seesClicks = true;
      s.cursor(HEAD, 0, pet); s.press(HEAD, 0); s.release(100);
      expect(s.clicked(onScreen({ x: 48, y }), 500), `y ${y}`).toEqual([]);
    }
  });
});

describe('a hiccup of the computer does not turn a throw into a drop', () => {
  const at = (ms: number): Point => ({ x: HEAD.x + ms * 1.5, y: HEAD.y });
  test.each([['just before the last look', 480, 485], ['just before letting go', 320, 480]])('%s', (_when, last, release) => {
    hold();
    move(20, 320, at);
    s.cursor(at(last - 20), last, pet);
    expect(s.velocity().x).toBeCloseTo(1500, -2);
    expect(s.release(release)).toEqual(['throw']);
  });
  test('but a hand that rested is still a drop', () => {
    hold();
    move(20, 320, at);
    s.cursor(at(300), 480, pet);
    s.cursor(at(300), 600, pet);
    expect(s.release(605)).toEqual(['drop']);
  });
});
