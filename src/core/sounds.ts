import type { SoundId } from './clip.ts';

const TAU = Math.PI * 2;
/** Goes up to 1 in `rise` seconds and down to 0 at the end, both smoothly. */
const swell = (t: number, length: number, rise: number, fall: number): number => {
  const up = Math.min(1, t / rise), down = Math.min(1, Math.max(0, length - t) / fall);
  return Math.sin((up * Math.PI) / 2) * Math.sin((down * Math.PI) / 2) ** 2;
};
const mix = (a: number, b: number, k: number): number => a + (b - a) * Math.min(1, Math.max(0, k));

interface Voice {
  length: number;
  /** Pitch in hertz at a moment. */
  hz: (t: number) => number;
  /** How loud the deeper tone and each of its overtones are. */
  tones: number[];
  /** How much rushing air is mixed in. */
  air: (t: number) => number;
  gain: (t: number) => number;
}

const VOICES: Record<SoundId, Voice> = {
  bark: {
    length: 0.17, tones: [0.55, 0.3, 0.18, 0.08], hz: t => mix(760, 380, t / 0.15),
    air: t => 0.25 * Math.max(0, 1 - t / 0.04), gain: t => swell(t, 0.17, 0.008, 0.12),
  },
  howl: {
    length: 1.7, tones: [0.6, 0.2, 0.08],
    hz: t => (t < 0.45 ? mix(300, 610, (t / 0.45) ** 0.7) : mix(610, 400, (t - 1.15) / 0.5)) + Math.sin(t * TAU * 5.2) * 9 * Math.min(1, t),
    air: () => 0.015, gain: t => 0.8 * swell(t, 1.7, 0.18, 0.5),
  },
  sneeze: {
    length: 0.42, tones: [0.3, 0.12], hz: t => (t < 0.2 ? mix(420, 640, t / 0.2) : mix(980, 420, (t - 0.2) / 0.18)),
    air: t => (t < 0.2 ? 0.12 : 0.75), gain: t => (t < 0.2 ? 0.35 * swell(t, 0.2, 0.1, 0.04) : swell(t - 0.2, 0.22, 0.008, 0.18)),
  },
  squeak: {
    length: 0.13, tones: [0.6, 0.12], hz: t => mix(780, 1650, t / 0.12), air: () => 0, gain: t => 0.7 * swell(t, 0.13, 0.012, 0.05),
  },
  thump: {
    length: 0.14, tones: [0.9, 0.15], hz: t => mix(150, 65, t / 0.1), air: t => 0.2 * Math.max(0, 1 - t / 0.012), gain: t => swell(t, 0.14, 0.004, 0.12),
  },
};

/** Works out a sound as a wave, from -1 to 1. No recordings are used. */
export function synth(id: SoundId, rate: number): Float32Array<ArrayBuffer> {
  const v = VOICES[id], out = new Float32Array(Math.round(v.length * rate));
  // A fixed series of "random" numbers, so that a sound is always the same.
  let phase = 0, noise = 7;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    phase += (v.hz(t) / rate) * TAU;
    noise = (noise * 48_271) % 2_147_483_647;
    const tone = v.tones.reduce((sum, loud, n) => sum + loud * Math.sin(phase * (n + 1)), 0);
    out[i] = Math.max(-1, Math.min(1, (tone + v.air(t) * ((noise / 2_147_483_647) * 2 - 1)) * v.gain(t)));
  }
  return out;
}
