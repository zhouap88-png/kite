import { useState, useSyncExternalStore } from 'react';

function onResize(notify: () => void) {
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
}

// The 254px sidebar and 380px inspector leave 546px for chat at 1180px.
// On small, scaled displays even the compact inspector competes with the editor.
function windowLayout() {
  if (window.innerWidth < 920) return 'single';
  return window.innerWidth < 1180 ? 'compact' : 'wide';
}

export function useTaskSidebar(taskRoom: boolean) {
  const layout = useSyncExternalStore(onResize, windowLayout);
  const [inspectorRequested, setInspectorRequested] = useState(true);
  const [regularCollapsed, setRegularCollapsed] = useState(false);
  const [compactCollapsed, setCompactCollapsed] = useState(true);
  const inspectorMounted = taskRoom && inspectorRequested;
  const compact = inspectorMounted && layout !== 'wide';
  const sidebarCollapsed = compact ? compactCollapsed : regularCollapsed;
  const setSidebarCollapsed = compact ? setCompactCollapsed : setRegularCollapsed;

  // Keep the inspector mounted while navigating so the check result and tab survive.
  const rightPanelOpen = inspectorRequested &&
    !(taskRoom && layout === 'single' && !sidebarCollapsed);
  function setRightPanelOpen(open: boolean) {
    if (open && layout === 'single') setCompactCollapsed(true);
    setInspectorRequested(open);
  }

  return { sidebarCollapsed, setSidebarCollapsed, inspectorMounted, rightPanelOpen, setRightPanelOpen };
}
