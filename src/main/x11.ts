/**
 * Whether Poco has to start again with `--ozone-platform=x11`. Wayland does not let apps place their
 * own windows, and Electron chooses between the two before Poco's first line runs.
 */
export const needsX11 = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv, hasSwitch: boolean): boolean =>
  platform === 'linux' && !hasSwitch && env['XDG_SESSION_TYPE'] === 'wayland' && Boolean(env['DISPLAY']);
