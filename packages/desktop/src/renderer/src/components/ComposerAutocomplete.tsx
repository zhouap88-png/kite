import React from 'react';
import { Code2, FileCode2, Sparkles, User } from 'lucide-react';
import { WORK_MODE_OPTIONS } from '@relay-space/core/shared';

export interface ComposerTrigger {
  kind: 'mention' | 'skill';
  query: string;
  tokenStart: number;
  tokenEnd: number;
}

export interface ComposerSuggestion {
  key: string;
  category: 'actor' | 'file' | 'skill' | 'mode';
  label: string;
  subtitle?: string;
  insertText: string;
}

const BOUNDARY_CHARS = new Set([' ', '\t', '\n', '\r', '(', '（', '[', '【', ',', '，', ';', '；']);

export function detectComposerTrigger(text: string, caretIndex: number): ComposerTrigger | null {
  const safeCaret = Math.max(0, Math.min(caretIndex, text.length));
  let i = safeCaret - 1;
  while (i >= 0) {
    const ch = text[i]!;
    if (/\s/.test(ch)) break;
    if (ch === '@' || ch === '/') {
      const prev = i > 0 ? text[i - 1]! : '';
      if (i > 0 && !BOUNDARY_CHARS.has(prev)) {
        return null;
      }
      const query = text.slice(i + 1, safeCaret);
      if (ch === '/' && query.includes('/')) return null;
      return {
        kind: ch === '@' ? 'mention' : 'skill',
        query,
        tokenStart: i,
        tokenEnd: safeCaret,
      };
    }
    i--;
  }
  return null;
}

export function buildComposerSuggestions(
  trigger: ComposerTrigger | null,
  actors: Array<{ id: string; name: string; kind: string }>,
  workspaceFiles: string[],
  skills: Array<{ name: string; description: string }>,
  limit = 8
): ComposerSuggestion[] {
  if (!trigger) return [];
  const q = trigger.query.trim().toLowerCase();

  if (trigger.kind === 'skill') {
    const modeMatches: ComposerSuggestion[] = WORK_MODE_OPTIONS.filter(
      (m) =>
        !q ||
        m.slash.slice(1).toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q)
    ).map((m) => ({
      key: `mode:${m.mode}`,
      category: 'mode' as const,
      label: m.slash,
      subtitle: `${m.label} · ${m.subtitle}`,
      insertText: `${m.slash} `,
    }));

    const skillMatches: ComposerSuggestion[] = skills
      .filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          (s.description && s.description.toLowerCase().includes(q))
      )
      .slice(0, limit)
      .map((s) => ({
        key: `skill:${s.name}`,
        category: 'skill' as const,
        label: `/${s.name}`,
        subtitle: s.description || '工作区技能',
        insertText: `/${s.name} `,
      }));

    return [...modeMatches, ...skillMatches].slice(0, limit);
  }

  const actorMatches: ComposerSuggestion[] = actors
    .filter((a) => !q || a.name.toLowerCase().includes(q))
    .slice(0, 4)
    .map((a) => ({
      key: `actor:${a.id}`,
      category: 'actor' as const,
      label: `@${a.name}`,
      subtitle: a.kind === 'agent' ? 'AI 角色' : '团队成员',
      insertText: `@${a.name} `,
    }));

  const scoredFiles: Array<{ path: string; score: number }> = [];
  for (const filePath of workspaceFiles) {
    const lower = filePath.toLowerCase();
    const base = lower.split('/').pop() ?? lower;
    if (!q) {
      scoredFiles.push({ path: filePath, score: 1 });
      if (scoredFiles.length >= limit) break;
      continue;
    }
    let score = 0;
    if (base === q) score = 100;
    else if (base.startsWith(q)) score = 80 - Math.min(20, filePath.length / 8);
    else if (base.includes(q)) score = 60 - Math.min(20, filePath.length / 8);
    else if (lower.includes(q)) score = 35 - Math.min(20, filePath.length / 8);
    if (score > 0) {
      scoredFiles.push({ path: filePath, score });
    }
  }
  scoredFiles.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  const fileSlots = Math.max(2, limit - actorMatches.length);
  const fileMatches: ComposerSuggestion[] = scoredFiles.slice(0, fileSlots).map((f) => {
    const parts = f.path.split('/');
    const baseName = parts.pop() ?? f.path;
    const dir = parts.join('/');
    return {
      key: `file:${f.path}`,
      category: 'file' as const,
      label: baseName,
      subtitle: dir || '根目录文件',
      insertText: `@${f.path} `,
    };
  });

  return [...actorMatches, ...fileMatches].slice(0, limit);
}

export function applyComposerSuggestion(
  text: string,
  trigger: ComposerTrigger,
  suggestion: ComposerSuggestion
): { nextText: string; nextCaret: number } {
  const before = text.slice(0, trigger.tokenStart);
  const rawAfter = text.slice(trigger.tokenEnd);
  const insert =
    suggestion.insertText.endsWith(' ') && rawAfter.startsWith(' ')
      ? suggestion.insertText.slice(0, -1)
      : suggestion.insertText;
  const nextText = `${before}${insert}${rawAfter}`;
  return {
    nextText,
    nextCaret: before.length + insert.length,
  };
}

export const ComposerAutocomplete: React.FC<{
  suggestions: ComposerSuggestion[];
  activeIndex: number;
  onHoverIndex: (idx: number) => void;
  onSelect: (suggestion: ComposerSuggestion) => void;
}> = ({ suggestions, activeIndex, onHoverIndex, onSelect }) => {
  if (suggestions.length === 0) return null;

  return (
    <div
      role="listbox"
      className="absolute bottom-full left-3 right-3 z-40 mb-2 max-h-60 overflow-y-auto rounded-2xl bg-white/96 p-1.5 shadow-[0_14px_38px_rgba(0,0,0,0.14)] ring-1 ring-black/[0.08] backdrop-blur-xl"
    >
      {suggestions.map((item, idx) => {
        const active = idx === activeIndex;
        const Icon =
          item.category === 'file'
            ? FileCode2
            : item.category === 'mode'
              ? Code2
              : item.category === 'skill'
                ? Sparkles
                : User;
        return (
          <button
            key={item.key}
            type="button"
            role="option"
            aria-selected={active}
            onMouseDown={(e) => {
              // Prevent textarea blur before selection fires
              e.preventDefault();
            }}
            onMouseEnter={() => onHoverIndex(idx)}
            onClick={() => onSelect(item)}
            className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] transition-colors ${
              active ? 'bg-zinc-900 text-white' : 'text-zinc-700 hover:bg-zinc-100/80'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  active
                    ? 'text-white/90'
                    : item.category === 'mode'
                      ? 'text-emerald-600'
                      : item.category === 'skill'
                        ? 'text-amber-500'
                        : item.category === 'file'
                          ? 'text-sky-600'
                          : 'text-emerald-600'
                }`}
              />
              <span className="truncate font-medium">{item.label}</span>
            </span>
            {item.subtitle && (
              <span
                className={`max-w-[52%] truncate text-[11px] ${
                  active ? 'text-white/70' : 'text-zinc-400'
                }`}
              >
                {item.subtitle}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
