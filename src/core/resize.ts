type Line = 'dark' | 'light' | null;
/** A part of a picture, in pixels. */
export interface Part { x: number; y: number; w: number; h: number }

/** The part in which two square pictures differ, or null if they are the same. */
export function changed(before: Uint8ClampedArray, after: Uint8ClampedArray, side: number): Part | null {
  let left = side, top = side, right = -1, bottom = -1;
  for (let y = 0, i = 0; y < side; y++) for (let x = 0; x < side; x++, i += 4) {
    if (before[i] === after[i] && before[i + 1] === after[i + 1] && before[i + 2] === after[i + 2] && before[i + 3] === after[i + 3]) continue;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    bottom = y;
  }
  return bottom < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** Everything that a part of the old picture touches in the new size. */
export function scaled(part: Part, old: number, size: number): Part {
  const from = (v: number) => Math.max(0, Math.floor((v * size) / old - 1e-6)), to = (v: number) => Math.min(size, Math.ceil((v * size) / old + 1e-6));
  const x = from(part.x), y = from(part.y);
  return { x, y, w: to(part.x + part.w) - x, h: to(part.y + part.h) - y };
}

/** For each new pixel, the old pixels it covers and how much of it each one fills. */
type Spans = { from: number; parts: number[] }[];

let known: { key: string; spans: Spans } = { key: '', spans: [] };
function spansFor(old: number, size: number): Spans {
  const key = `${old}/${size}`;
  if (known.key === key) return known.spans;
  const step = old / size;
  const spans = Array.from({ length: size }, (_, i) => {
    const a = i * step, b = a + step, from = Math.floor(a + 1e-6), parts: number[] = [];
    for (let k = from; k < b - 1e-6; k++) parts.push((Math.min(k + 1, b) - Math.max(k, a)) / step);
    return { from, parts };
  });
  known = { key, spans };
  return spans;
}

/** How much of a line's width must be in a new pixel to win it. Below a half, so that a line between two pixels stays. */
const LINE_WINS = 0.48;

/**
 * Draws a square picture at another size. Where a new pixel covers several old ones it becomes a fair mix of them, so
 * that no line gets lost or thicker than its neighbours. A picture in two colors must not get any grays: `line` says
 * which of the two its lines have. To save time, `part` of an earlier result can be drawn again in place.
 */
export function resize(pixels: Uint8ClampedArray, old: number, size: number, line: Line, out = new Uint8ClampedArray(size * size * 4), part: Part = { x: 0, y: 0, w: size, h: size }): Uint8ClampedArray<ArrayBuffer> {
  const spans = spansFor(old, size), wins = LINE_WINS * Math.min(1, size / old);
  for (let y = part.y; y < part.y + part.h; y++) out.fill(0, (y * size + part.x) * 4, (y * size + part.x + part.w) * 4);
  for (let y = part.y; y < part.y + part.h; y++) for (let x = part.x; x < part.x + part.w; x++) {
    const h = spans[x]!, v = spans[y]!, to = (y * size + x) * 4;
    if (h.parts.length === 1 && v.parts.length === 1) {
      const i = (v.from * old + h.from) * 4;
      if (pixels[i + 3]) for (let k = 0; k < 4; k++) out[to + k] = pixels[i + k]!;
      continue;
    }
    let r = 0, g = 0, b = 0, a = 0, lined = 0, lineAt = -1, otherAt = -1;
    for (let j = 0; j < v.parts.length; j++) for (let k = 0; k < h.parts.length; k++) {
      const i = ((v.from + j) * old + h.from + k) * 4, share = v.parts[j]! * h.parts[k]!, alpha = (pixels[i + 3]! / 255) * share;
      if (alpha === 0) continue;
      r += pixels[i]! * alpha; g += pixels[i + 1]! * alpha; b += pixels[i + 2]! * alpha; a += alpha;
      if ((pixels[i]! > 127) === (line === 'light')) { lined += share; lineAt = i; } else otherAt = i;
    }
    if (a === 0) continue;
    if (line) {
      const i = lined >= wins ? lineAt : a >= 0.5 ? otherAt : -1;
      if (i >= 0) for (let k = 0; k < 4; k++) out[to + k] = pixels[i + k]!;
    } else {
      out[to] = r / a; out[to + 1] = g / a; out[to + 2] = b / a; out[to + 3] = a * 255;
    }
  }
  return out;
}
