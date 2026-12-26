import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseClip, type Clip } from '../core/clip.ts';

/** Loads every animation in a folder. A damaged file is reported and skipped. */
export function loadClips(folder: string, report: (message: string) => void): Map<string, Clip> {
  const clips = new Map<string, Clip>();
  for (const file of readdirSync(folder).filter(f => f.endsWith('.json')).sort()) {
    try {
      const r = parseClip(JSON.parse(readFileSync(join(folder, file), 'utf8')));
      if (r.ok) clips.set(r.clip.id, r.clip);
      else report(`${file}: ${r.reason}`);
    } catch (e) {
      report(`${file}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return clips;
}
