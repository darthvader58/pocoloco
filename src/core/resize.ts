type Line = 'dark' | 'light' | null;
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
 * which of the two its lines have.
 */
export function resize(pixels: Uint8ClampedArray, old: number, size: number, line: Line): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(size * size * 4), spans = spansFor(old, size), wins = LINE_WINS * Math.min(1, size / old);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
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
