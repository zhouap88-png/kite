import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useTaskSidebar } from '../../utils/useTaskSidebar';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const container = document.createElement('div');
const root = createRoot(container);
function Sidebar({ inspector }: { inspector: boolean }) {
  const { sidebarCollapsed, setSidebarCollapsed, rightPanelOpen, setRightPanelOpen } = useTaskSidebar(inspector);
  return (
    <>
      <button onClick={() => setSidebarCollapsed(!sidebarCollapsed)}>{sidebarCollapsed ? '展开' : '折叠'}</button>
      <button aria-expanded={rightPanelOpen} onClick={() => setRightPanelOpen(!rightPanelOpen)} />
    </>
  );
}

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it('keeps the navigation usable at 1008px and remembers separate choices for wider rooms', () => {
  const show = (width: number, inspector = true) => {
    act(() => {
      vi.stubGlobal('innerWidth', width);
      window.dispatchEvent(new Event('resize'));
      root.render(<Sidebar inspector={inspector} />);
    });
    return container.textContent;
  };
  const toggle = () => act(() => container.querySelector('button')!.click());

  expect(show(1008, false)).toBe('折叠'); // Board and free chat have no inspector.
  expect(show(1008)).toBe('展开');
  expect(show(944)).toBe('展开');
  expect(show(1440)).toBe('折叠');
  toggle();
  expect(show(1440)).toBe('展开');
  expect(show(1008)).toBe('展开');
  toggle();
  expect(show(1024)).toBe('折叠');
  expect(show(1440)).toBe('展开');
  expect(show(1008, false)).toBe('展开');
  expect(show(1008)).toBe('折叠');

  const documents = container.querySelectorAll('button')[1];
  expect(documents.getAttribute('aria-expanded')).toBe('true');
  expect(show(820)).toBe('折叠');
  expect(documents.getAttribute('aria-expanded')).toBe('false');
  act(() => documents.click());
  expect(documents.getAttribute('aria-expanded')).toBe('true');
  expect(show(820)).toBe('展开');
  toggle();
  expect(documents.getAttribute('aria-expanded')).toBe('false');
  expect(show(1008)).toBe('折叠');
  expect(documents.getAttribute('aria-expanded')).toBe('true');
});
