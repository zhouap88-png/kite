import React from 'react';

function renderCodeAndLinks(text: string, keyPrefix: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\))/g);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={key}
          className="rounded-md bg-inset px-1.5 py-0.5 font-mono text-[12px] text-ink ring-1 ring-inset ring-black/[0.06]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      const targetUrl = linkMatch[2];
      return (
        <a
          key={key}
          href={targetUrl}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => {
            const api = (
              window as unknown as {
                relayApi?: { openExternalUrl?: (url: string) => Promise<unknown> };
              }
            ).relayApi;
            if (typeof api?.openExternalUrl === 'function') {
              e.preventDefault();
              void api.openExternalUrl(targetUrl);
            }
          }}
          className="font-medium text-accent underline decoration-accent/35 underline-offset-2 transition hover:decoration-accent"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

function renderInline(text: string): React.ReactNode[] {
  // Split bold segments first so bold text containing inline `code` renders both cleanly
  const parts = text.split(/(\*\*[^*]+?\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`b-${idx}`} className="font-semibold text-ink">
          {renderCodeAndLinks(part.slice(2, -2), `bi-${idx}`)}
        </strong>
      );
    }
    return <React.Fragment key={`t-${idx}`}>{renderCodeAndLinks(part, `ti-${idx}`)}</React.Fragment>;
  });
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

/**
 * Zero-dependency Muse-typography Markdown renderer for Living Spec & Group Chat messages.
 * Supports headings, GFM tables, fenced code blocks, lists, blockquotes, bold + inline code, and links.
 */
export const MarkdownView: React.FC<{ content: string; className?: string }> = ({
  content,
  className = '',
}) => {
  const lines = content.split('\n');
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      const startIdx = i;
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // consume closing ```
      nodes.push(
        <div
          key={`code-${startIdx}`}
          className="my-2.5 overflow-hidden rounded-xl bg-inset ring-1 ring-inset ring-black/[0.06]"
        >
          {lang && (
            <div className="border-b border-black/[0.05] px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed text-zinc-700">
            {codeLines.join('\n')}
          </pre>
        </div>
      );
      continue;
    }

    // GFM Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const startIdx = i;
      const headers = parseTableRow(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      nodes.push(
        <div
          key={`tbl-${startIdx}`}
          className="my-3 overflow-x-auto rounded-xl bg-white ring-1 ring-black/[0.07]"
        >
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-black/[0.06] bg-inset/70">
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-3 py-2 font-semibold text-ink whitespace-nowrap"
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="transition-colors hover:bg-zinc-50/70">
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3 py-2 align-top leading-relaxed text-zinc-700"
                    >
                      {renderInline(row[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    if (line.startsWith('# ')) {
      nodes.push(
        <h1 key={i} className="mb-2 mt-2 text-[17px] font-semibold tracking-tight text-ink">
          {renderInline(line.slice(2))}
        </h1>
      );
      i += 1;
      continue;
    }
    if (line.startsWith('## ')) {
      nodes.push(
        <h2 key={i} className="mb-1.5 mt-4 text-[14.5px] font-semibold tracking-tight text-ink">
          {renderInline(line.slice(3))}
        </h2>
      );
      i += 1;
      continue;
    }
    if (line.startsWith('### ')) {
      nodes.push(
        <h3 key={i} className="mb-1 mt-3 text-[13.5px] font-semibold text-zinc-800">
          {renderInline(line.slice(4))}
        </h3>
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (line.startsWith('> ')) {
      nodes.push(
        <blockquote
          key={i}
          className="my-2 rounded-r-lg border-l-2 border-accent/40 bg-accent-soft/50 py-1.5 pl-3 pr-2.5 text-[13px] text-zinc-600"
        >
          {renderInline(line.slice(2))}
        </blockquote>
      );
      i += 1;
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const startIdx = i;
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i += 1;
      }
      nodes.push(
        <ul key={`ul-${startIdx}`} className="my-1.5 space-y-1 pl-4">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="list-disc text-[13.5px] leading-[1.7] text-zinc-700 marker:text-zinc-300"
            >
              {renderInline(item)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const startIdx = i;
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      nodes.push(
        <ol key={`ol-${startIdx}`} className="my-1.5 space-y-1 pl-4">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="list-decimal text-[13.5px] leading-[1.7] text-zinc-700 marker:text-zinc-400"
            >
              {renderInline(item)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Horizontal rule
    if (line.trim() === '---') {
      nodes.push(<hr key={i} className="my-3 border-black/[0.06]" />);
      i += 1;
      continue;
    }

    // Blank line
    if (!line.trim()) {
      nodes.push(<div key={i} className="h-2" />);
      i += 1;
      continue;
    }

    // Paragraph
    nodes.push(
      <p key={i} className="text-[13.5px] leading-[1.7] text-zinc-700">
        {renderInline(line)}
      </p>
    );
    i += 1;
  }

  return <div className={`space-y-0.5 ${className}`}>{nodes}</div>;
};
