// @vitest-environment node
import { expect, it } from 'vitest';
import { desktopWindowOptions, playgroundPath } from './desktop-platform';
import path from 'node:path';

it('uses native Windows controls and fits a small work area', () => {
  const win = desktopWindowOptions('win32', { width: 1024, height: 680 });
  expect(win).toMatchObject({ width: 1024, height: 680, autoHideMenuBar: true, titleBarStyle: 'default' });
  expect(win.minWidth).toBeLessThanOrEqual(win.width!);
  expect(win.minHeight).toBeLessThanOrEqual(win.height!);
  expect(win.vibrancy).toBeUndefined();
  expect(win.trafficLightPosition).toBeUndefined();
});

it('keeps the existing native macOS title bar', () => {
  const mac = desktopWindowOptions('darwin', { width: 1800, height: 1200 });
  expect(mac).toMatchObject({ titleBarStyle: 'hiddenInset', vibrancy: 'sidebar', width: 1440, height: 920 });
});

it('never uses the install directory or System32 as a playground', () => {
  const home = path.resolve('fake-user');
  expect(playgroundPath(home, 'C:\\Windows\\System32', true)).toEqual(path.join(home, '.relay-space', 'playground'));
  expect(playgroundPath(home, 'C:\\Programs\\Kite', true)).toEqual(path.join(home, '.relay-space', 'playground'));
  expect(playgroundPath(home, path.resolve('project'), false)).toEqual(path.resolve('project'));
});
