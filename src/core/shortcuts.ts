export interface Shortcut { letter: string; name: string; trick?: string; action?: 'come' | 'talk' | 'relax' | 'ball' }

export const SHORTCUTS: readonly Shortcut[] = [
  { letter: 'C', name: 'Come here', action: 'come' },
  { letter: 'T', name: 'Talk to me', action: 'talk' },
  { letter: 'R', name: 'Relax with me', action: 'relax' },
  { letter: 'B', name: 'Throw a ball', action: 'ball' },
  { letter: 'Z', name: 'Zoomies', trick: 'zoomies' },
  { letter: 'H', name: 'Howl', trick: 'howl' },
  { letter: 'D', name: 'Dig', trick: 'dig' },
  { letter: 'K', name: 'Key stomp', trick: 'key-stomp' },
  { letter: 'P', name: 'Puppy eyes', trick: 'puppy-eyes' },
  { letter: 'F', name: 'High five', trick: 'high-five' },
  { letter: 'O', name: 'Roll over', trick: 'roll-over' },
  { letter: 'S', name: 'Shake off', trick: 'shake-off' },
  { letter: 'W', name: 'Happy wiggle', trick: 'welcome-home' },
  { letter: 'Y', name: 'Big yawn', trick: 'big-yawn' },
  { letter: 'X', name: 'Tail chase', trick: 'tail-chase' },
  { letter: 'G', name: 'Golden blessing', trick: 'golden-blessing' },
];

/**
 * Control and Option on a Mac. Elsewhere Alt and Shift, because on many Windows
 * keyboards Control and Alt together type letters such as ż and €.
 */
export const accelerator = (letter: string, mac: boolean): string => `${mac ? 'Control+Alt' : 'Alt+Shift'}+${letter}`;

export interface KeyPress { readonly ctrlKey: boolean; readonly altKey: boolean; readonly metaKey: boolean; readonly shiftKey: boolean; readonly keycode: number }

/** Finds the shortcut that was pressed. The key itself is only looked at while exactly the right two keys are held. */
export function shortcutFor(e: KeyPress, codes: Record<string, number>, mac: boolean): Shortcut | null {
  if (!e.altKey || e.metaKey || e.ctrlKey !== mac || e.shiftKey === mac) return null;
  const { keycode } = e;
  return SHORTCUTS.find(s => codes[s.letter] === keycode) ?? null;
}
