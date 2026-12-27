import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { playSound } from '../src/renderer/sounds.ts';

/** A sound device that only plays when the computer is awake. */
let devices: { state: string; closed: number; end: () => void }[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  devices = [];
  vi.stubGlobal('AudioContext', class {
    state = 'running'; closed = 0; sampleRate = 8000; destination = {}; end = () => {};
    constructor() { devices.push(this); }
    createBuffer(_channels: number, length: number, rate: number) { return { duration: length / rate, copyToChannel: () => {} }; }
    createBufferSource() {
      const source = { buffer: null, onended: () => {}, connect: (next: unknown) => next, start: () => {} };
      this.end = () => source.onended();
      return source;
    }
    createGain() { return { gain: { value: 0 }, connect: (next: unknown) => next }; }
    close() { this.state = 'closed'; this.closed++; return Promise.resolve(); }
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test('the sound device is let go when the sound has ended, and only once', () => {
  playSound('bark', 0.5);
  expect(devices[0]!.closed).toBe(0);
  devices[0]!.end();
  expect(devices[0]!.closed).toBe(1);
  vi.advanceTimersByTime(60_000);
  expect(devices[0]!.closed).toBe(1);
});

test('the sound device is let go although a sleeping computer never plays the sound', () => {
  playSound('bark', 0.5);
  vi.advanceTimersByTime(10_000);
  expect(devices[0]!.closed).toBe(1);
});

test('without sound the device is never used', () => {
  playSound('bark', 0);
  expect(devices).toEqual([]);
});
