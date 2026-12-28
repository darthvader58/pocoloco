export type RGBA = readonly [number, number, number, number];
export interface Point { x: number; y: number }

/** A small RGBA image with the few drawing tools pixel art needs. */
export class PixelBuffer {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8ClampedArray;
  /** While true, drawing only lands on pixels that are already painted. */
  inside = false;
  // The painted area, so that clearing, outlining and copying can skip the empty rest.
  private left = Infinity;
  private top = Infinity;
  private right = -1;
  private bottom = -1;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  clear(): void {
    for (let y = this.top; y <= this.bottom; y++) this.data.fill(0, (y * this.w + this.left) * 4, (y * this.w + this.right + 1) * 4);
    this.left = this.top = Infinity;
    this.right = this.bottom = -1;
  }

  set(x: number, y: number, c: RGBA): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    const d = this.data;
    const under = d[i + 3]!;
    if (this.inside && under === 0) return;
    if (x < this.left) this.left = x;
    if (x > this.right) this.right = x;
    if (y < this.top) this.top = y;
    if (y > this.bottom) this.bottom = y;
    const a = c[3] / 255;
    if (a >= 1 || under === 0) {
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3];
      return;
    }
    d[i] = d[i]! + (c[0] - d[i]!) * a;
    d[i + 1] = d[i + 1]! + (c[1] - d[i + 1]!) * a;
    d[i + 2] = d[i + 2]! + (c[2] - d[i + 2]!) * a;
    d[i + 3] = under + (255 - under) * a;
  }

  alphaAt(x: number, y: number): number {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.data[(y * this.w + x) * 4 + 3]!;
  }

  /** `turn` leans it clockwise, in radians. */
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGBA, turn = 0): void {
    if (rx <= 0 || ry <= 0) return;
    const cos = Math.cos(turn), sin = Math.sin(turn), w = Math.hypot(rx * cos, ry * sin), h = Math.hypot(rx * sin, ry * cos);
    for (let y = Math.floor(cy - h); y <= Math.ceil(cy + h); y++) {
      for (let x = Math.floor(cx - w); x <= Math.ceil(cx + w); x++) {
        const dx = x - cx, dy = y - cy;
        if (((dx * cos + dy * sin) / rx) ** 2 + ((dy * cos - dx * sin) / ry) ** 2 <= 1) this.set(x, y, c);
      }
    }
  }

  /** A thick line with round ends. */
  capsule(x0: number, y0: number, x1: number, y1: number, r: number, c: RGBA): void {
    const dx = x1 - x0, dy = y1 - y0, length2 = dx * dx + dy * dy;
    for (let y = Math.floor(Math.min(y0, y1) - r); y <= Math.ceil(Math.max(y0, y1) + r); y++) {
      for (let x = Math.floor(Math.min(x0, x1) - r); x <= Math.ceil(Math.max(x0, x1) + r); x++) {
        const k = length2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / length2));
        if ((x - x0 - dx * k) ** 2 + (y - y0 - dy * k) ** 2 <= r * r) this.set(x, y, c);
      }
    }
  }

  /** Draws rows of letters as pixels. Letters missing from the key are left empty. */
  sprite(rows: string[], key: Record<string, RGBA>, x: number, y: number, flip = false): void {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const c = key[row[i]!];
        if (c) this.set(x + (flip ? row.length - 1 - i : i), y + j, c);
      }
    });
  }

  /** Adds a one-pixel line around everything painted so far. */
  outline(c: RGBA): void {
    const { w, h, data } = this;
    if (this.right < 0) return;
    const x0 = Math.max(0, this.left - 1), x1 = Math.min(w - 1, this.right + 1);
    const y0 = Math.max(0, this.top - 1), y1 = Math.min(h - 1, this.bottom + 1);
    const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3]! > 0;
    const edge: number[] = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) edge.push((y * w + x) * 4);
    }
    for (const i of edge) data.set(c, i);
    this.left = x0;
    this.right = x1;
    this.top = y0;
    this.bottom = y1;
  }

  /** Lays another buffer of the same size on top, optionally mirrored. */
  draw(top: PixelBuffer, mirror = false): void {
    if (top.right < 0) return;
    const from = top.data, to = this.data, right = top.w - 1;
    for (let y = top.top; y <= top.bottom; y++) for (let x = top.left; x <= top.right; x++) {
      const i = (y * top.w + x) * 4, a = from[i + 3]!;
      if (a === 0) continue;
      const j = mirror ? (y * top.w + right - x) * 4 : i;
      // Nearly every pixel is solid, and those only need copying.
      if (a < 255 || this.inside) { this.set(mirror ? right - x : x, y, [from[i]!, from[i + 1]!, from[i + 2]!, a]); continue; }
      to[j] = from[i]!; to[j + 1] = from[i + 1]!; to[j + 2] = from[i + 2]!; to[j + 3] = 255;
    }
    this.left = Math.min(this.left, mirror ? right - top.right : top.left);
    this.right = Math.max(this.right, mirror ? right - top.left : top.right);
    this.top = Math.min(this.top, top.top);
    this.bottom = Math.max(this.bottom, top.bottom);
  }
}
