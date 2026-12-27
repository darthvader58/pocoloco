import { PixelBuffer } from '../core/pixels.ts';
import { drawYard } from '../core/yard.ts';

/** Fills the canvas with Poco's meadow. Returns the row Poco's feet belong on. */
export function paintYard(canvas: HTMLCanvasElement, dark: boolean): number {
  const b = new PixelBuffer(100, Math.max(120, Math.ceil(canvas.clientHeight / 3))), floor = drawYard(b, dark, 85);
  canvas.width = b.w;
  canvas.height = b.h;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(b.data), b.w, b.h), 0, 0);
  return floor;
}
