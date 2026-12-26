import type { RGBA } from './pixels.ts';

export type TailShape = 'stub' | 'curl' | 'long';
export type TailStyle = 'gentle' | 'happy' | 'helicopter';
export type Marking = 'none' | 'patch' | 'spots' | 'socks';

export interface TailSettings {
  speed: number;
  width: number;
  shape: TailShape;
  style: TailStyle;
  followMood: boolean;
}

export interface Look {
  body: string;
  ears: string;
  belly: string;
  collar: string;
  marking: Marking;
  halo: boolean;
  /** Black and white, in exactly two colors. The coat colors are kept but not used. */
  ink: 'off' | 'on' | 'inverted';
  tail: TailSettings;
}

export const PRESETS: Record<string, { body: string; ears: string; belly: string }> = {
  cream: { body: '#F6E3C0', ears: '#C98A4B', belly: '#FFF6E3' },
  snow: { body: '#FBFAF7', ears: '#C9CEDA', belly: '#FFFFFF' },
  honey: { body: '#EDB45E', ears: '#B4702A', belly: '#FFE9C2' },
  cocoa: { body: '#98674B', ears: '#573420', belly: '#D9AE86' },
  midnight: { body: '#33323F', ears: '#1F1E29', belly: '#8E8CA3' },
  ash: { body: '#A9AEB9', ears: '#6C7280', belly: '#E9ECF1' },
  strawberry: { body: '#F7B9C2', ears: '#DC7A8C', belly: '#FFECEE' },
  blueberry: { body: '#A9C0EE', ears: '#6A86CC', belly: '#EAF1FF' },
};

export const DEFAULT_LOOK: Look = {
  ...PRESETS['cream']!,
  collar: '#D9483B',
  marking: 'none',
  halo: true,
  ink: 'off',
  tail: { speed: 1, width: 1, shape: 'stub', style: 'happy', followMood: true },
};

export function rgba(hex: string, alpha = 255): RGBA {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

export function blend(a: RGBA, b: RGBA, k: number): RGBA {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3]];
}

/** How bright a color looks, from 0 (black) to 1 (white). */
export function brightness(hex: string): number {
  const [r, g, b] = rgba(hex).slice(0, 3).map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const EYE = '#2B1B17';
const EYE_RIM = '#F7EFE2';

/** Dark eyes need a pale rim on dark fur. On light fur the rim is just fur. */
export function eyeColorsOn(fur: string): { eye: string; rim: string } {
  return { eye: EYE, rim: brightness(fur) < 0.14 ? EYE_RIM : fur };
}

export function eyeColors(look: Look): { eye: string; rim: string } {
  return eyeColorsOn(look.body);
}

const STYLES: Record<TailStyle, { perSecond: number; swing: number }> = {
  gentle: { perSecond: 1, swing: 0.35 },
  happy: { perSecond: 2.4, swing: 0.5 },
  helicopter: { perSecond: 2, swing: Math.PI },
};

/** The tail's angle away from rest, in radians, `t` seconds in. */
export function tailAngle(t: number, tail: TailSettings, wag: number): number {
  const { perSecond, swing } = STYLES[tail.style];
  const mood = tail.followMood ? Math.min(2.5, Math.max(0, wag)) : 1;
  const turns = t * perSecond * tail.speed;
  if (tail.style === 'helicopter') return mood === 0 ? 0 : (turns % 1) * 2 * swing * Math.min(1, tail.width);
  return Math.sin(turns * 2 * Math.PI) * swing * tail.width * mood + 0; // + 0 turns -0 into 0
}
