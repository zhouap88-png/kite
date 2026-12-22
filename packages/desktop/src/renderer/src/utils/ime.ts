import type React from 'react';
import { useCallback, useState } from 'react';

/**
 * Maximum time delta (ms) between `compositionend` and the trailing `keydown`
 * dispatched by Chromium/Electron on macOS (`RenderWidgetHostViewCocoa::keyEvent`)
 * for the exact same physical keystroke that committed IME pre-edit text.
 */
const POST_COMPOSITION_GUARD_MS = 65;

const IME_SENSITIVE_KEYS = new Set([
  'Enter',
  'Escape',
  'Tab',
  'ArrowUp',
  'ArrowDown',
]);

interface ImeTrackerState {
  isComposing: boolean;
  lastCompositionEndAt: number;
  lastGuardedEnterAt: number;
  guardedEvents: WeakSet<Event>;
}

const imeState: ImeTrackerState = {
  isComposing: false,
  lastCompositionEndAt: 0,
  lastGuardedEnterAt: 0,
  guardedEvents: new WeakSet<Event>(),
};

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function getKeyCode(event: KeyboardEvent): number | undefined {
  const legacy = event as KeyboardEvent & { keyCode?: number; which?: number };
  return legacy.keyCode ?? legacy.which;
}

/**
 * Installs capture-phase listeners on `target` (defaults to `window`) to track
 * CJK IME composition lifecycles across macOS / Windows / Linux Electron:
 * 1. Standard W3C `compositionstart` -> `keydown(isComposing: true)` -> `compositionend`.
 * 2. Chromium / macOS `interpretKeyEvents:` quirk where pressing `Enter` to commit
 *    raw ASCII letters fires `compositionend` *before* `keydown(Enter, isComposing: false)`.
 * 3. Implicit `<form>` submission triggered by an IME-committing `Enter` keystroke.
 */
export function installGlobalImeTracker(target?: EventTarget | null): () => void {
  const root = target ?? (typeof window !== 'undefined' ? window : null);
  if (!root) return () => {};

  const onCompositionStart = () => {
    imeState.isComposing = true;
    imeState.lastCompositionEndAt = 0;
  };

  const onCompositionUpdate = () => {
    imeState.isComposing = true;
  };

  const onCompositionEnd = () => {
    imeState.isComposing = false;
    imeState.lastCompositionEndAt = nowMs();
  };

  const onKeyDownCapture = (rawEvent: Event) => {
    const event = rawEvent as KeyboardEvent;
    const now = nowMs();
    const keyCode = getKeyCode(event);
    const directIme =
      Boolean(event.isComposing) ||
      keyCode === 229 ||
      event.key === 'Process' ||
      imeState.isComposing;

    if (directIme) {
      imeState.guardedEvents.add(event);
      if (event.key === 'Enter' || keyCode === 229) {
        imeState.lastGuardedEnterAt = now;
      }
      return;
    }

    if (imeState.lastCompositionEndAt > 0) {
      const elapsed = now - imeState.lastCompositionEndAt;
      // Consume the post-composition window on the very first keydown that follows it:
      // - If it is an Enter/Escape/Tab/Arrow key within 65ms, it is the trailing keydown
      //   of the IME commit keystroke itself -> mark this event as IME-guarded.
      // - If it is any other key (e.g. Space or 1-9 candidate selection), clear immediately
      //   so a fast subsequent Enter is never blocked.
      imeState.lastCompositionEndAt = 0;
      if (elapsed >= 0 && elapsed <= POST_COMPOSITION_GUARD_MS && IME_SENSITIVE_KEYS.has(event.key)) {
        imeState.guardedEvents.add(event);
        if (event.key === 'Enter') {
          imeState.lastGuardedEnterAt = now;
        }
      }
    }
  };

  const onKeyUpCapture = () => {
    if (!imeState.isComposing) {
      imeState.lastCompositionEndAt = 0;
    }
  };

  const onBlurCapture = () => {
    imeState.isComposing = false;
    imeState.lastCompositionEndAt = 0;
  };

  const onSubmitCapture = (rawEvent: Event) => {
    const now = nowMs();
    if (
      imeState.isComposing ||
      (imeState.lastGuardedEnterAt > 0 && now - imeState.lastGuardedEnterAt <= POST_COMPOSITION_GUARD_MS)
    ) {
      imeState.lastGuardedEnterAt = 0;
      rawEvent.preventDefault();
      rawEvent.stopPropagation();
    }
  };

  root.addEventListener('compositionstart', onCompositionStart, true);
  root.addEventListener('compositionupdate', onCompositionUpdate, true);
  root.addEventListener('compositionend', onCompositionEnd, true);
  root.addEventListener('keydown', onKeyDownCapture, true);
  root.addEventListener('keyup', onKeyUpCapture, true);
  root.addEventListener('focusout', onBlurCapture, true);
  root.addEventListener('submit', onSubmitCapture, true);

  return () => {
    root.removeEventListener('compositionstart', onCompositionStart, true);
    root.removeEventListener('compositionupdate', onCompositionUpdate, true);
    root.removeEventListener('compositionend', onCompositionEnd, true);
    root.removeEventListener('keydown', onKeyDownCapture, true);
    root.removeEventListener('keyup', onKeyUpCapture, true);
    root.removeEventListener('focusout', onBlurCapture, true);
    root.removeEventListener('submit', onSubmitCapture, true);
  };
}

let defaultInstalled = false;
function ensureInstalled(): void {
  if (!defaultInstalled && typeof window !== 'undefined') {
    defaultInstalled = true;
    installGlobalImeTracker(window);
  }
}

ensureInstalled();

/**
 * Resets module-level IME state (for deterministic unit tests).
 */
export function resetImeTrackerForTests(): void {
  ensureInstalled();
  imeState.isComposing = false;
  imeState.lastCompositionEndAt = 0;
  imeState.lastGuardedEnterAt = 0;
  imeState.guardedEvents = new WeakSet<Event>();
}

/**
 * Returns `true` when a `keydown` event belongs to an active or just-committed
 * IME composition session and MUST NOT trigger Enter-to-send, autocomplete
 * selection, or Escape-to-dismiss shortcuts.
 */
export function isImeComposingEvent(
  event: KeyboardEvent | React.KeyboardEvent<Element>
): boolean {
  ensureInstalled();
  const native = 'nativeEvent' in event ? event.nativeEvent : event;
  if (imeState.guardedEvents.has(native)) {
    return true;
  }
  const keyCode = getKeyCode(native);
  if (Boolean(native.isComposing) || keyCode === 229 || native.key === 'Process') {
    imeState.guardedEvents.add(native);
    return true;
  }
  if (imeState.isComposing) {
    imeState.guardedEvents.add(native);
    return true;
  }
  if (imeState.lastCompositionEndAt > 0 && IME_SENSITIVE_KEYS.has(native.key)) {
    const elapsed = nowMs() - imeState.lastCompositionEndAt;
    imeState.lastCompositionEndAt = 0;
    if (elapsed >= 0 && elapsed <= POST_COMPOSITION_GUARD_MS) {
      imeState.guardedEvents.add(native);
      return true;
    }
  }
  return false;
}

/**
 * Returns `true` when an implicit `<form onSubmit>` was triggered by an IME
 * composition `Enter` keystroke rather than an intentional form submission.
 */
export function shouldBlockImplicitFormSubmitFromIme(): boolean {
  ensureInstalled();
  if (imeState.isComposing) return true;
  if (imeState.lastGuardedEnterAt > 0) {
    const elapsed = nowMs() - imeState.lastGuardedEnterAt;
    if (elapsed >= 0 && elapsed <= POST_COMPOSITION_GUARD_MS) {
      return true;
    }
  }
  return false;
}

/**
 * Hook for controlled text inputs / textareas that also want reactive
 * `isComposing` UI state (e.g. hiding custom placeholder overlays as soon as
 * IME pre-edit starts).
 */
export function useImeComposition<T extends HTMLElement = HTMLTextAreaElement>() {
  ensureInstalled();
  const [isComposing, setIsComposing] = useState(false);

  const onCompositionStart = useCallback((_e: React.CompositionEvent<T>) => {
    imeState.isComposing = true;
    imeState.lastCompositionEndAt = 0;
    setIsComposing(true);
  }, []);

  const onCompositionUpdate = useCallback((_e: React.CompositionEvent<T>) => {
    imeState.isComposing = true;
    setIsComposing(true);
  }, []);

  const onCompositionEnd = useCallback((_e: React.CompositionEvent<T>) => {
    imeState.isComposing = false;
    imeState.lastCompositionEndAt = nowMs();
    setIsComposing(false);
  }, []);

  return {
    isComposing,
    compositionProps: {
      onCompositionStart,
      onCompositionUpdate,
      onCompositionEnd,
    },
    isImeKeyEvent: isImeComposingEvent,
  };
}
