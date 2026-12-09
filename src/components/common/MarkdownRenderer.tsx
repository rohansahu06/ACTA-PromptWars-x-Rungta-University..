import { memo, useMemo, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';

const KEYWORDS = new Set([
  'import',
  'export',
  'from',
  'const',
  'let',
  'var',
  'function',
  'async',
  'await',
  'return',
  'if',
  'else',
  'for',
  'while',
  'try',
  'catch',
  'throw',
  'new',
  'class',
  'interface',
  'type',
  'enum',
  'def',
  'SELECT',
  'FROM',
  'WHERE',
  'INSERT',
  'UPDATE',
  'DELETE',
  'true',
  'false',
  'null',
  'undefined',
]);

function highlightCodeLine(line: string, lineKey: string): ReactNode[] {
  const tokens = line.split(/(\s+|"[^"]*"|'[^']*'|`[^`]*`|\/\/.*$|#.*$)/g).filter(Boolean);
  return tokens.map((token, idx) => {
    const key = `${lineKey}-t${idx}`;
    if (token.startsWith('//') || token.startsWith('#')) {
      return (
        <span key={key} className="text-zinc-500 italic">
          {token}
        </span>
      );
    }
    if (
      (token.startsWith('"') && token.endsWith('"')) ||
      (token.startsWith("'") && token.endsWith("'")) ||
      (token.startsWith('`') && token.endsWith('`'))
    ) {
      return (
        <span key={key} className="text-emerald-400">
          {token}
        </span>
      );
    }
    if (KEYWORDS.has(token)) {
      return (
        <span key={key} className="text-sky-400 font-medium">
          {token}
        </span>
      );
    }
    if (/^\d+(\.\d+)?$/.test(token)) {
      return (
        <span key={key} className="text-amber-300">
          {token}
        </span>
      );
    }
    return <span key={key}>{token}</span>;
  });
}

const CodeBlock = memo(function CodeBlock({
  language,
  code,
}: {
  language: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const lines = useMemo(() => code.replace(/\n$/, '').split('\n'), [code]);

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-200 bg-[#0d1017] dark:border-white/[0.08]">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#141821] px-4 py-2 text-xs text-zinc-400">
        <span className="font-mono lowercase">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'Copied code snippet' : 'Copy code snippet'}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-6 text-zinc-200">
        <code>
          {lines.map((line, i) => (
            <div key={`line-${i}-${line.slice(0, 12)}`} className="whitespace-pre">
              {highlightCodeLine(line, `l${i}`)}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
});

function renderInline(text: string, prefix: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)]+\))/g);
  return parts.map((part, idx) => {
    const key = `${prefix}-p${idx}`;
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={key}
          className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[0.85em] text-slate-900 dark:bg-white/[0.08] dark:text-zinc-100"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={key} className="font-semibold text-slate-950 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(part);
    if (linkMatch) {
      return (
        <a
          key={key}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-blue-600 underline underline-offset-2 hover:text-blue-500 dark:text-blue-400"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

function renderMarkdownBlocks(content: string): ReactNode[] {
  const blocks = content.split(/(```[\s\S]*?```)/g).filter(Boolean);

  return blocks.map((block, bIdx) => {
    if (block.startsWith('```') && block.endsWith('```')) {
      const inner = block.slice(3, -3);
      const firstNewline = inner.indexOf('\n');
      const lang = firstNewline >= 0 ? inner.slice(0, firstNewline).trim() : '';
      const code = firstNewline >= 0 ? inner.slice(firstNewline + 1) : inner;
      return <CodeBlock key={`code-${bIdx}-${lang}`} language={lang} code={code} />;
    }

    const lines = block.split('\n');
    const elements: ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      if (trimmed.startsWith('### ')) {
        elements.push(
          <h4
            key={`h4-${bIdx}-${i}`}
            className="pt-2 font-display text-base font-semibold text-slate-950 dark:text-white"
          >
            {renderInline(trimmed.slice(4), `h4-${bIdx}-${i}`)}
          </h4>,
        );
        i += 1;
        continue;
      }
      if (trimmed.startsWith('## ')) {
        elements.push(
          <h3
            key={`h3-${bIdx}-${i}`}
            className="pt-2 font-display text-lg font-semibold text-slate-950 dark:text-white"
          >
            {renderInline(trimmed.slice(3), `h3-${bIdx}-${i}`)}
          </h3>,
        );
        i += 1;
        continue;
      }
      if (trimmed.startsWith('# ')) {
        elements.push(
          <h2
            key={`h2-${bIdx}-${i}`}
            className="pt-2 font-display text-xl font-bold text-slate-950 dark:text-white"
          >
            {renderInline(trimmed.slice(2), `h2-${bIdx}-${i}`)}
          </h2>,
        );
        i += 1;
        continue;
      }

      if (trimmed.startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) {
        const tableLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          tableLines.push(lines[i].trim());
          i += 1;
        }
        const parseCells = (row: string) =>
          row
            .split('|')
            .slice(1, -1)
            .map((c) => c.trim());
        const headers = parseCells(tableLines[0]);
        const bodyRows = tableLines.slice(2).map(parseCells);
        elements.push(
          <div
            key={`tbl-${bIdx}-${i}`}
            className="my-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-white/[0.08]"
          >
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-100/70 text-slate-700 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-zinc-300">
                <tr>
                  {headers.map((h, hIdx) => (
                    <th key={`th-${hIdx}-${h}`} scope="col" className="px-3.5 py-2.5 font-semibold">
                      {renderInline(h, `th-${bIdx}-${i}-${hIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                {bodyRows.map((row, rIdx) => (
                  <tr key={`tr-${rIdx}`}>
                    {row.map((cell, cIdx) => (
                      <td key={`td-${rIdx}-${cIdx}`} className="px-3.5 py-2.5 tabular-nums">
                        {renderInline(cell, `td-${bIdx}-${i}-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }

      if (/^[-*]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
          i += 1;
        }
        elements.push(
          <ul key={`ul-${bIdx}-${i}`} className="list-disc space-y-1.5 pl-5">
            {items.map((item, idx) => (
              <li key={`uli-${idx}-${item.slice(0, 16)}`}>
                {renderInline(item, `ul-${bIdx}-${i}-${idx}`)}
              </li>
            ))}
          </ul>,
        );
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
          i += 1;
        }
        elements.push(
          <ol key={`ol-${bIdx}-${i}`} className="list-decimal space-y-1.5 pl-5">
            {items.map((item, idx) => (
              <li key={`oli-${idx}-${item.slice(0, 16)}`}>
                {renderInline(item, `ol-${bIdx}-${i}-${idx}`)}
              </li>
            ))}
          </ol>,
        );
        continue;
      }

      elements.push(
        <p key={`p-${bIdx}-${i}`} className="whitespace-pre-wrap">
          {renderInline(line, `p-${bIdx}-${i}`)}
        </p>,
      );
      i += 1;
    }

    return (
      <div key={`blk-${bIdx}`} className="space-y-3">
        {elements}
      </div>
    );
  });
}

export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
}: {
  content: string;
}) {
  const rendered = useMemo(() => renderMarkdownBlocks(content), [content]);

  return (
    <div className="space-y-3 text-sm leading-7 text-slate-800 dark:text-zinc-200">
      {rendered}
    </div>
  );
});
