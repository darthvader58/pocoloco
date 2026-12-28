// Films Poco for the README: node tools/hero.ts. It needs ffmpeg.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { SLEEP } from '../src/core/brain.ts';
import type { Clip } from '../src/core/clip.ts';
import { DEFAULT_LOOK, rgba, type Look } from '../src/core/look.ts';
import { Motion } from '../src/core/motion.ts';
import { PixelBuffer } from '../src/core/pixels.ts';
import { FLOOR, GRID } from '../src/core/poco.ts';
import { RUNS } from '../src/core/running.ts';
import { drawClip, drawScene } from '../src/core/scene.ts';
import { Stage } from '../src/core/stage.ts';
import { drawYard } from '../src/core/yard.ts';
import { loadClips } from '../src/main/clips.ts';

const FPS = 12.5;
const clips = loadClips('clips', problem => { throw new Error(problem); });

/** Puts one picture on another, leaving out what is see-through. */
function paste(page: PixelBuffer, b: PixelBuffer, left: number, top: number): void {
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const i = (y * b.w + x) * 4;
    if (b.data[i + 3]) page.set(left + x, top + y, [b.data[i]!, b.data[i + 1]!, b.data[i + 2]!, b.data[i + 3]!]);
  }
}
function save(path: string, frames: PixelBuffer[], scale: number): void {
  const { w, h } = frames[0]!;
  const filter = `scale=iw*${scale}:ih*${scale}:flags=neighbor,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`;
  const { status, stderr } = spawnSync('ffmpeg', ['-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(FPS), '-i', '-', '-filter_complex', filter, path],
    { input: Buffer.concat(frames.map(f => Buffer.from(f.data.buffer))) });
  if (status) throw new Error(String(stderr));
  console.log(path);
}

/** One long take in the meadow, by day and by night. */
function film(): void {
  const w = 250, h = 126, frames: PixelBuffer[] = [];
  const yards = [false, true].map(dark => { const b = new PixelBuffer(w, h); return { b, floor: drawYard(b, dark, 224, false) }; });
  const floor = yards[0]!.floor, stage = new Stage();
  const motion = new Motion({ areas: [{ x: 0, y: -300, width: w, height: 300 + floor + GRID - FLOOR - 6 }], home: { x: 62, y: 500 }, size: GRID });
  const down = floor - FLOOR - motion.step(0).y;
  let now = 1000;
  const roll = (clip: Clip | null, seconds: number, night: boolean): void => {
    const startedAt = now;
    if (clip?.roam) motion.roam(clip.roam, clip.seconds, { x: 190, y: floor - 10 });
    for (let t = 0; t < seconds; t += 1 / FPS, now += 1000 / FPS) {
      const at = motion.step(1 / FPS), page = new PixelBuffer(w, h), poco = new PixelBuffer(GRID, GRID);
      const s = stage.frame({ now, playing: { clip, startedAt, level: clip ? 1 : 0, seed: 7 }, onCloud: false, breath: null, eyeFollow: true, pointer: { x: 60, y: -10 } });
      if (motion.heading) s.pose.facing = motion.heading;
      drawScene(poco, s.pose, s.cues, DEFAULT_LOOK, s.seconds, 7);
      page.data.set(yards[night ? 1 : 0]!.b.data);
      paste(page, poco, Math.round(at.x), Math.round(at.y + down));
      frames.push(page);
    }
  };
  for (const [id, night] of [['high-five', false], ['head-tilt', false], ['zoomies', false], ['treasure', false], ['roll-over', false], ['howl', true], ['golden-blessing', true]] as const) {
    const clip = clips.get(id)!;
    roll(clip, clip.loop ? clip.seconds * 3 : clip.seconds, night);
    roll(null, 0.6, night);
  }
  save('docs/hero.gif', frames, 4);
}

/** Every trick at once. The last places show Poco running, sleeping and in two colors. */
function wall(): void {
  const cast: { clip: Clip; look: Look }[] = [...clips.values(), RUNS.trot, SLEEP].map(clip => ({ clip, look: DEFAULT_LOOK }));
  for (const ink of ['on', 'inverted'] as const) cast.push({ clip: clips.get('high-five')!, look: { ...DEFAULT_LOOK, ink } });
  const columns = 9, frames: PixelBuffer[] = [], tall = 92;
  for (let t = 0; t < 6; t += 1 / FPS) {
    const page = new PixelBuffer(columns * GRID, Math.ceil(cast.length / columns) * tall);
    cast.forEach(({ clip, look }, i) => {
      const x = (i % columns) * GRID, y = Math.floor(i / columns) * tall, poco = new PixelBuffer(GRID, GRID);
      const color = rgba((i % columns + Math.floor(i / columns)) % 2 ? '#C9DFEE' : '#D9EAF5');
      for (let dy = 0; dy < tall; dy++) for (let dx = 0; dx < GRID; dx++) page.set(x + dx, y + dy, color);
      drawClip(poco, clip, t % clip.seconds, look, 7);
      paste(page, poco, x, y);
    });
    frames.push(page);
  }
  save('docs/tricks.gif', frames, 1);
}

mkdirSync('docs', { recursive: true });
film();
wall();
