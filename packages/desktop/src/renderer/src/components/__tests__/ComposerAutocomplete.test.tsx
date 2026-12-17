import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyComposerSuggestion,
  buildComposerSuggestions,
  ComposerAutocomplete,
  detectComposerTrigger,
} from '../ComposerAutocomplete';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe('U-03 @file / @actor and /skill composer autocomplete', () => {
  it('detects @mention/file and /skill triggers while ignoring emails and URL paths', () => {
    expect(detectComposerTrigger('请看 @orc', 7)).toEqual({
      kind: 'mention',
      query: 'orc',
      tokenStart: 3,
      tokenEnd: 7,
    });
    expect(detectComposerTrigger('发给 user@example.com', 19)).toBeNull();
    expect(detectComposerTrigger('/tdd 帮我补单测', 4)).toEqual({
      kind: 'skill',
      query: 'tdd',
      tokenStart: 0,
      tokenEnd: 4,
    });
    expect(detectComposerTrigger('打开 https://kite.dev/docs', 24)).toBeNull();
  });

  it('ranks @actor and @file fuzzy matches and applies clean token replacement', () => {
    const items = buildComposerSuggestions(
      { kind: 'mention', query: 'button', tokenStart: 3, tokenEnd: 10 },
      [{ id: 'actor_dev', name: '研发', kind: 'agent' }],
      ['packages/docs/button-guide.md', 'src/components/Button.tsx', 'src/index.ts'],
      []
    );
    expect(items[0]?.insertText).toBe('@src/components/Button.tsx ');

    const applied = applyComposerSuggestion(
      '检查 @button 样式',
      { kind: 'mention', query: 'button', tokenStart: 3, tokenEnd: 10 },
      items[0]!
    );
    expect(applied.nextText).toBe('检查 @src/components/Button.tsx 样式');
  });

  it('renders /skill suggestions and invokes onSelect when clicked', () => {
    const onSelect = vi.fn();
    const trigger = { kind: 'skill' as const, query: 'rev', tokenStart: 0, tokenEnd: 4 };
    const suggestions = buildComposerSuggestions(
      trigger,
      [],
      [],
      [
        { name: 'code-review', description: '严格审查边界与测试质量' },
        { name: 'deploy-check', description: '上线检查单' },
      ]
    );
    expect(suggestions).toHaveLength(1);

    act(() => {
      root.render(
        <ComposerAutocomplete
          suggestions={suggestions}
          activeIndex={0}
          onHoverIndex={() => {}}
          onSelect={onSelect}
        />
      );
    });

    expect(container.textContent).toContain('/code-review');
    expect(container.textContent).toContain('严格审查边界与测试质量');
    const btn = container.querySelector('button') as HTMLButtonElement;
    act(() => {
      btn.click();
    });
    expect(onSelect).toHaveBeenCalledWith(suggestions[0]);
  });
});
