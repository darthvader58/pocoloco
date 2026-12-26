import { DEFAULT_LOOK, PRESETS, rgba, type Look } from '../src/core/look.ts';
import { PixelBuffer, type RGBA } from '../src/core/pixels.ts';
import { drawPoco, GRID } from '../src/core/poco.ts';
import { REST, type Pose } from '../src/core/pose.ts';
import { writePng } from './png.ts';

type Cell = { pose?: Partial<Pose>; look?: Partial<Look>; t?: number; dark?: boolean };

const LIGHT: RGBA = rgba('#C9DCE8'), DARK: RGBA = rgba('#20242E');

function sheet(path: string, rows: Cell[][], scale: number): void {
  const columns = Math.max(...rows.map(r => r.length));
  const page = new PixelBuffer(columns * GRID, rows.length * GRID);
  rows.forEach((row, j) => row.forEach((cell, i) => {
    const b = new PixelBuffer(GRID, GRID);
    drawPoco(b, { ...REST, ...cell.pose }, { ...DEFAULT_LOOK, ...cell.look }, cell.t ?? 0);
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) page.set(i * GRID + x, j * GRID + y, cell.dark ? DARK : LIGHT);
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
      const at = (y * GRID + x) * 4;
      if (b.data[at + 3]) page.set(i * GRID + x, j * GRID + y, [b.data[at]!, b.data[at + 1]!, b.data[at + 2]!, b.data[at + 3]!]);
    }
  }));
  writePng(path, page, scale);
  console.log(path);
}

const FACES: Cell[] = [
  { pose: {} },
  { pose: { eyeSize: 1.35, headY: 1, earL: -0.6, earR: -0.6, lookY: -0.6, blush: 0.6 } },
  { pose: { eyeOpen: -1, mouth: 0.8, wag: 2, blush: 0.7, earL: 0.25, earR: 0.25 }, t: 0.1 },
  { pose: { headTilt: 0.8, earL: 0.35, lookX: 0.6 } },
  { pose: { eyeOpen: 0, headY: 3, headTilt: 0.2, wag: 0 } },
  { pose: { heat: 1, tongue: 1, mouth: 0.6, eyeOpen: 0.6 } },
  { pose: { pawR: 1, mouth: 0.5, headTilt: -0.3 } },
  { pose: { cloud: 1, bodyY: -4, eyeOpen: -1 } },
];
const POSES: Cell[] = [
  { pose: { view: 'side', sit: 0 } },
  { pose: { view: 'side', sit: 0, pawL: 1, pawR: -0.8, hindL: -1, hindR: 0.8, earL: 0.7, earR: 0.7, mouth: 0.7, tongue: 0.6, bodyY: -4 } },
  { pose: { view: 'side' } },
  { pose: { view: 'side', sit: 0, lean: 0.9, wag: 2, mouth: 0.5 }, t: 0.1 },
  { pose: { view: 'side', sit: 1, headY: -4, headTilt: -0.9, mouth: 0.6, eyeOpen: 0, earL: -0.5 } },
  { pose: { view: 'side', sit: 0, lie: 1, eyeOpen: 0.5 } },
  { pose: { view: 'curl', eyeOpen: 0, wag: 0 } },
  { pose: { view: 'belly', eyeOpen: -1, mouth: 0.7, tongue: 0.6, hindL: 0.3, pawL: -0.3 } },
];

if (process.argv.includes('looks')) {
  sheet('out/looks.png', [
    FACES, POSES,
    Object.values(PRESETS).map(look => ({ look })),
    Object.values(PRESETS).map(look => ({ look, pose: { view: 'side', sit: 0 }, dark: true })),
    [
      ...(['patch', 'spots', 'socks'] as const).map(marking => ({ look: { marking } })),
      ...(['patch', 'spots', 'socks'] as const).map(marking => ({ look: { marking }, pose: { view: 'side', sit: 0 } as const })),
      { look: { tail: { ...DEFAULT_LOOK.tail, shape: 'curl' } }, pose: { view: 'side', sit: 0 } },
      { look: { tail: { ...DEFAULT_LOOK.tail, shape: 'long' } }, pose: { view: 'side', sit: 0 } },
    ],
  ], 2);
  const inkRow = [FACES[0]!, FACES[1]!, FACES[6]!, POSES[1]!, POSES[6]!, POSES[4]!, POSES[7]!, FACES[2]!, FACES[5]!, FACES[7]!];
  const inked = (ink: Look['ink'], dark: boolean) => inkRow.map(c => ({ ...c, dark, look: { ink } }));
  sheet('out/black-and-white.png', [inked('on', false), inked('inverted', false), inked('on', true), inked('inverted', true)], 2);
  sheet('out/black-and-white-close.png', [inked('on', false).slice(0, 5), inked('on', false).slice(5), inked('inverted', false).slice(0, 5), inked('inverted', false).slice(5)], 4);
  sheet('out/portrait.png', [[FACES[0]!, FACES[1]!, FACES[6]!, FACES[3]!], [{ look: PRESETS['midnight']! }, POSES[6]!, POSES[7]!, POSES[4]!]], 4);
}
