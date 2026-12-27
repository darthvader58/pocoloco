import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Starts Poco when you log in, or stops doing so. A copy run from its source code is left alone. */
export function startAtLogin(on: boolean, o: { platform: NodeJS.Platform; packaged: boolean; config: string; program: string; system: (on: boolean) => void }): void {
  if (!o.packaged) return;
  if (o.platform !== 'linux') { o.system(on); return; }
  const folder = join(o.config, 'autostart'), file = join(folder, 'pocoloco.desktop');
  if (!on) { rmSync(file, { force: true }); return; }
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Pocoloco\nExec="${o.program}" --ozone-platform=x11\nX-GNOME-Autostart-enabled=true\n`);
}
