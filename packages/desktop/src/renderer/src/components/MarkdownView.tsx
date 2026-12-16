import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="rounded-md bg-inset px-1.5 py-0.5 font-mono text-[12px] text-ink ring-1 ring-inset ring-black/[0.05]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Zero-dependency Muse-typography Markdown renderer for Living Spec preview.
 */
export const MarkdownView: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.split('\n');
  const nodes: React.ReactNode[] = [];
  let inCode = false;
  let codeLines: string[] = [];

  lines.forEach((line, idx) => {
    if (line.trim().startsWith('```')) {
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        inCode = false;
        nodes.push(
          <pre
            key={`code-${idx}`}
            className="my-2.5 overflow-x-auto rounded-xl bg-inset p-3 font-mono text-[12px] leading-relaxed text-zinc-700 ring-1 ring-inset ring-black/[0.05]"
          >
            {codeLines.join('\n')}
          </pre>
        );
      }
      return;
    }

    if (inCode) {
      codeLines.push(line);
      return;
    }

    if (line.startsWith('# ')) {
      nodes.push(
        <h1 key={idx} className="mb-2 mt-1 text-[17px] font-semibold tracking-tight text-ink">
          {renderInline(line.slice(2))}
        </h1>
      );
    } else if (line.startsWith('## ')) {
      nodes.push(
        <h2 key={idx} className="mb-1.5 mt-4 text-[14px] font-semibold tracking-tight text-ink">
          {renderInline(line.slice(3))}
        </h2>
      );
    } else if (line.startsWith('### ')) {
      nodes.push(
        <h3 key={idx} className="mb-1 mt-3 text-[13px] font-semibold text-zinc-800">
          {renderInline(line.slice(4))}
        </h3>
      );
    } else if (line.startsWith('> ')) {
      nodes.push(
        <blockquote
          key={idx}
          className="my-2 rounded-r-lg border-l-2 border-accent/40 bg-accent-soft/50 py-1 pl-3 pr-2 text-[13px] italic text-zinc-600"
        >
          {renderInline(line.slice(2))}
        </blockquote>
      );
    } else if (/^[-*]\s+/.test(line)) {
      nodes.push(
        <li key={idx} className="ml-4 list-disc text-[13px] leading-[1.75] text-zinc-700 marker:text-zinc-300">
          {renderInline(line.replace(/^[-*]\s+/, ''))}
        </li>
      );
    } else if (/^\d+\.\s+/.test(line)) {
      nodes.push(
        <li key={idx} className="ml-4 list-decimal text-[13px] leading-[1.75] text-zinc-700 marker:text-zinc-400">
          {renderInline(line.replace(/^\d+\.\s+/, ''))}
        </li>
      );
    } else if (line.trim() === '---') {
      nodes.push(<hr key={idx} className="my-3 border-black/[0.06]" />);
    } else if (!line.trim()) {
      nodes.push(<div key={idx} className="h-2" />);
    } else {
      nodes.push(
        <p key={idx} className="text-[13px] leading-[1.75] text-zinc-700">
          {renderInline(line)}
        </p>
      );
    }
  });

  return <div>{nodes}</div>;
};