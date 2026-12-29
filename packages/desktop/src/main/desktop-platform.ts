import path from 'node:path';
import type { BrowserWindowConstructorOptions, Size } from 'electron';

export function desktopWindowOptions(
  platform: NodeJS.Platform,
  workArea: Size
): BrowserWindowConstructorOptions {
  const mac = platform === 'darwin';
  return {
    title: 'Kite',
    width: Math.min(1440, workArea.width),
    height: Math.min(920, workArea.height),
    minWidth: Math.min(mac ? 1080 : 960, workArea.width),
    minHeight: Math.min(mac ? 700 : 640, workArea.height),
    ...(mac ? {
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 18, y: 17 },
      vibrancy: 'sidebar',
      visualEffectState: 'active',
      backgroundColor: '#00000000',
    } : {
      titleBarStyle: 'default',
      autoHideMenuBar: true,
      backgroundColor: '#f5f5f7',
    }),
  };
}

export function playgroundPath(home: string, cwd: string, packaged: boolean): string {
  // A shortcut may launch with its working directory set to the installation
  // folder or System32. Neither belongs in a project history.
  if (!packaged && cwd && cwd !== path.parse(cwd).root && !cwd.includes('.app/Contents')) return cwd;
  return path.join(home, '.relay-space', 'playground');
}
