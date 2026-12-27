export const X11 = '--ozone-platform=x11';
/** Marks the second start, so that there can never be a third. */
export const RESTARTED = { POCOLOCO_RESTARTED: '1' };

/**
 * Whether Poco has to start again through X11. Wayland does not let apps place their own windows, and
 * Electron chooses between the two before Poco's first line runs. It then adds its choice to its own
 * switches, so only the words that Poco was really started with tell what you wanted.
 */
export const needsX11 = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv, argv: readonly string[]): boolean =>
  platform === 'linux' && env['XDG_SESSION_TYPE'] === 'wayland' && Boolean(env['DISPLAY'])
  && !env['POCOLOCO_RESTARTED'] && !argv.some(a => a.startsWith('--ozone-platform='));
