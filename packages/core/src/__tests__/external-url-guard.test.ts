import { describe, expect, it } from 'vitest';
import { resolveExternalUrlAction } from '../index.js';

describe('I-01 resolveExternalUrlAction safe external link routing', () => {
  it('routes http/https external links (PRs, docs) to system browser while blocking file:/javascript: popups', () => {
    expect(resolveExternalUrlAction('https://github.com/zhouap88-png/kite/pull/34')).toBe(
      'open_external'
    );
    expect(resolveExternalUrlAction('http://localhost:5173/preview')).toBe('open_external');
    expect(
      resolveExternalUrlAction('http://localhost:5173/index.html', 'http://localhost:5173')
    ).toBe('allow_in_app');
    expect(resolveExternalUrlAction('file:///etc/passwd')).toBe('block');
    expect(resolveExternalUrlAction('javascript:alert(1)')).toBe('block');
    expect(resolveExternalUrlAction('not a valid url')).toBe('block');
  });
});
