import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { SOUNDS, type SoundId } from '../src/core/clip.ts';
import { synth } from '../src/core/sounds.ts';

const RATE = 24_000;
/** How often the wave crosses zero, which rises with the pitch. */
const pitch = (s: Float32Array, from: number, to: number): number => {
  const a = Math.floor(from * s.length), b = Math.floor(to * s.length);
  let n = 0;
  for (let i = a + 1; i < b; i++) if (s[i - 1]! < 0 !== s[i]! < 0) n++;
  return (n / 2) * (RATE / (b - a));
};
const loudness = (s: Float32Array): number => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);

test.each([...SOUNDS])('%s is short, soft at both ends, and never too loud', id => {
  const s = synth(id, RATE);
  expect(s.length / RATE).toBeGreaterThan(0.05);
  expect(s.length / RATE).toBeLessThan(id === 'howl' ? 2.2 : 0.6);
  expect(Math.max(...s.map(Math.abs))).toBeLessThanOrEqual(1);
  expect(loudness(s)).toBeGreaterThan(0.04);
  // A jump at the start or the end would be heard as a click.
  expect(Math.abs(s[0]!)).toBeLessThan(0.02);
  expect(Math.abs(s.at(-1)!)).toBeLessThan(0.02);
  expect(s.every(Number.isFinite)).toBe(true);
});
test('every sound is its own, and always the same', () => {
  expect(new Set(SOUNDS.map(id => synth(id, RATE).join())).size).toBe(SOUNDS.length);
  expect(synth('sneeze', RATE)).toEqual(synth('sneeze', RATE));
});
test('a howl rises and then falls, a bark falls, a squeak rises, and a thump is deep', () => {
  const howl = synth('howl', RATE);
  expect(pitch(howl, 0.4, 0.6)).toBeGreaterThan(pitch(howl, 0.02, 0.1) * 1.3);
  expect(pitch(howl, 0.9, 0.98)).toBeLessThan(pitch(howl, 0.4, 0.6) * 0.85);
  const early = (id: SoundId) => pitch(synth(id, RATE), 0.05, 0.4), late = (id: SoundId) => pitch(synth(id, RATE), 0.6, 0.95);
  expect(late('bark')).toBeLessThan(early('bark'));
  expect(late('squeak')).toBeGreaterThan(early('squeak'));
  expect(early('thump')).toBeLessThan(200);
});
test('with the volume at 0 no audio is ever created', () => {
  const text = readFileSync('src/renderer/sounds.ts', 'utf8');
  expect(text.indexOf('volume <= 0')).toBeGreaterThan(0);
  expect(text.indexOf('volume <= 0')).toBeLessThan(text.indexOf('new AudioContext'));
});
