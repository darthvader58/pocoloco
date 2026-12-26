import { nativeImage, type NativeImage } from 'electron';
import { rgba } from '../core/look.ts';
import { PixelBuffer } from '../core/pixels.ts';

/** A small paw drawn in code. On Mac it is a template, so the system colors it. */
export function pawIcon(): NativeImage {
  const mac = process.platform === 'darwin';
  const fill = rgba(mac ? '#000000' : '#FFD24A');
  const b = new PixelBuffer(18, 18);
  b.ellipse(8.5, 12, 4.6, 3.7, fill);
  for (const [x, y] of [[3, 7.6], [6.6, 4.4], [10.4, 4.4], [14, 7.6]] as const) b.ellipse(x, y, 1.7, 2.2, fill);
  if (!mac) b.outline(rgba('#6B4A10'));
  const size = b.w * 2;
  const bitmap = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = ((y >> 1) * b.w + (x >> 1)) * 4;
    bitmap.set([b.data[from + 2]!, b.data[from + 1]!, b.data[from]!, b.data[from + 3]!], (y * size + x) * 4);
  }
  const image = nativeImage.createFromBitmap(bitmap, { width: size, height: size, scaleFactor: 2 });
  if (mac) image.setTemplateImage(true);
  return image;
}
