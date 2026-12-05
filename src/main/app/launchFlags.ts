/**
 * Launch options:
 *  - `--tv` forces TV fullscreen mode for the session.
 *  - `--background` starts hidden in the system tray so the phone remote server
 *    and scheduled downloads/reminders stay available without opening a window.
 */
export interface LaunchFlags {
  tv: boolean
  background: boolean
}

export function parseLaunchFlags(argv: readonly string[]): LaunchFlags {
  return {
    tv: argv.includes('--tv'),
    background: argv.includes('--background')
  }
}

/** TV mode is on when the user turned it on in Réglages, or the app was launched with --tv. */
export function effectiveTvMode(settings: { tvMode: boolean }, flags: LaunchFlags): boolean {
  return settings.tvMode || flags.tv
}
