import { Check, Copy, FileCode2 } from 'lucide-react';
import type React from 'react';
import { isValidElement, useCallback, useState } from 'react';
import type { ExtraProps } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';

export { copyToClipboard };

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  if (typeof document === 'undefined') return false;
  const previous = document.activeElement;
  const ta = document.createElement('textarea');
  try {
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.readOnly = true;
    (previous?.closest('[role="dialog"]') ?? document.body).appendChild(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    ta.remove();
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  }
}

export function downloadTextFile(filename: string, text: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function fileExtensionFor(toolName: string | undefined): string {
  const t = (toolName ?? '').toLowerCase();
  if (/bash|shell|exec|run/.test(t)) return 'log';
  if (/grep|search|find/.test(t)) return 'txt';
  return 'txt';
}

/** Run-summary footer duration: `59.9s` below a minute, `1m 3s` above. */
export function formatRunDuration(ms: number): string {
  const secs = (ms / 1000).toFixed(1);
  // 59.95s rounds to "60.0": past the unit, so it reads as the next minute.
  if (Number(secs) < 60) return `${secs}s`;
  const whole = Math.max(ms, 60_000);
  return `${Math.floor(whole / 60_000)}m ${Math.floor((whole % 60_000) / 1000)}s`;
}

export function formatToolDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) {
    const secs = (ms / 1000).toFixed(ms < 10_000 ? 2 : 1);
    // 59.95s rounds to "60.0": past the unit, so it reads as the next minute.
    return Number(secs) < 60 ? `${secs}s` : '1m 0s';
  }
  const m = Math.floor(ms / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${m}m ${s}s`;
}

/**
 * Pull a trailing exit code out of a tool result for the ledger header chip.
 * Matches the same shapes the ToolResult shell parses ("exit code: N",
 * "[exit 1]", "exit=0"). Returns undefined when none is present so the chip
 * is only shown when it carries real information — a bash command that
 * succeeded quietly gets a green status dot, not a redundant "exit 0".
 */
export function extractExitCode(result: string | undefined): number | undefined {
  if (!result) return undefined;
  const m = result.match(/(?:^|\n)\s*(?:\[?exit(?:\s*code)?\]?\s*[:=]?\s*)(\d+)\s*$/i);
  return m ? Number(m[1]) : undefined;
}

/** Rehype plugins for react-markdown — syntax highlighting via highlight.js. */
export const rehypePlugins = [rehypeHighlight];

/**
 * Recover the source text from a react-markdown code node. Syntax-highlighting
 * rehype plugins replace parts of `children` with nested React elements, so
 * String(children) would leak values such as "[object Object]" to the clipboard.
 */
function codeNodeText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(codeNodeText).join('');
  if (isValidElement<{ children?: React.ReactNode }>(node)) {
    return codeNodeText(node.props.children);
  }
  return '';
}

/** A copy button that shows a checkmark for 1.5s after successful copy.
 *  Used inside code block headers for better UX feedback. */
function CodeCopyButton({ text }: { text: string }) {
  const { t } = useAppTranslation();
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(async () => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }, [text]);
  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition-colors',
        'hover:bg-muted-foreground/10',
        copied ? 'text-success' : 'text-muted-foreground hover:text-foreground',
      )}
      title={copied ? t('common:action.copied') : t('common:action.copy')}
    >
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      <span>{copied ? t('common:action.copied') : t('common:action.copy')}</span>
    </button>
  );
}

export const markdownComponents = {
  // NOTE: <nextsteps> is parsed and rendered in MessageBubble/index.tsx
  // (post-render, via parseNextSteps + NextStepsBar). We do NOT register a
  // custom component here for two reasons:
  //   1. react-markdown v10's micromark parser doesn't actually dispatch
  //      <nextsteps> (or any underscored tag) to the components map — they
  //      fall through as raw HTML, which is exactly what the previous code
  //      was trying (and failing) to catch.
  //   2. The MessageBubble path strips the block before passing content to
  //      react-markdown, so this handler is unreachable in practice.
  // Leaving the comment here so future contributors know this was a
  // deliberate decision, not an oversight.

  code({
    node: _node,
    className,
    children,
    ...props
  }: React.ComponentPropsWithoutRef<'code'> & ExtraProps) {
    return (
      <code
        className={cn(
          'rounded border border-border/60 px-1.5 py-0.5 text-[0.85em] font-mono',
          className,
        )}
        {...props}
      >
        {children}
      </code>
    );
  },

  pre({ node: _node, children, ...props }: React.ComponentPropsWithoutRef<'pre'> & ExtraProps) {
    if (!isValidElement<React.ComponentPropsWithoutRef<'code'>>(children)) {
      return <pre {...props}>{children}</pre>;
    }
    const { className, children: highlightedCode } = children.props;
    const language = /language-(\w+)/.exec(className ?? '')?.[1];
    if (!language) return <pre {...props}>{children}</pre>;

    const codeText = codeNodeText(highlightedCode).replace(/\n$/, '');
    const lines = codeText.split('\n');
    return (
      <div className="ws-code-block not-prose my-3 min-w-0 overflow-hidden rounded-lg border border-border">
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <FileCode2 className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 wrap-anywhere font-mono font-medium text-muted-foreground">
              {language}
            </span>
            <span className="text-[10px] text-muted-foreground/75 tabular-nums">
              {lines.length} line{lines.length === 1 ? '' : 's'}
            </span>
          </div>
          <CodeCopyButton text={codeText} />
        </div>
        <div className="ws-code-scroll max-h-[40rem] overflow-auto font-mono text-xs leading-[1.55]">
          <div className="flex w-max min-w-full">
            {lines.length > 1 && (
              <div
                aria-hidden
                className="sticky start-0 shrink-0 select-none whitespace-pre border-e border-border/30 bg-card py-3 ps-3 pe-2 text-end text-muted-foreground/65 tabular-nums"
              >
                {lines.map((_, i) => i + 1).join('\n')}
              </div>
            )}
            <pre {...props} className="flex-1 p-3">
              <code className={cn('hljs', className)}>{highlightedCode}</code>
            </pre>
          </div>
        </div>
      </div>
    );
  },

  table({ className, children, ...props }: React.ComponentPropsWithoutRef<'table'>) {
    return (
      <div className="not-prose my-3 w-full max-w-full overflow-x-auto rounded-lg border border-border/80 bg-card/40 shadow-sm scrollbar-thin">
        <table
          className={cn(
            'w-full min-w-full table-auto border-collapse text-left text-xs',
            className,
          )}
          {...props}
        >
          {children}
        </table>
      </div>
    );
  },

  thead({ className, children, ...props }: React.ComponentPropsWithoutRef<'thead'>) {
    return (
      <thead
        className={cn(
          'border-b border-border/80 bg-muted/60 text-foreground font-semibold',
          className,
        )}
        {...props}
      >
        {children}
      </thead>
    );
  },

  tbody({ className, children, ...props }: React.ComponentPropsWithoutRef<'tbody'>) {
    return (
      <tbody className={cn('divide-y divide-border/40 text-foreground/90', className)} {...props}>
        {children}
      </tbody>
    );
  },

  tr({ className, children, ...props }: React.ComponentPropsWithoutRef<'tr'>) {
    return (
      <tr
        className={cn('transition-colors hover:bg-muted/30 even:bg-muted/10', className)}
        {...props}
      >
        {children}
      </tr>
    );
  },

  th({ className, children, ...props }: React.ComponentPropsWithoutRef<'th'>) {
    return (
      <th
        className={cn(
          'px-3 py-2 text-xs font-semibold text-foreground whitespace-nowrap',
          className,
        )}
        {...props}
      >
        {children}
      </th>
    );
  },

  td({ className, children, ...props }: React.ComponentPropsWithoutRef<'td'>) {
    return (
      <td
        className={cn('px-3 py-2 text-xs text-foreground/90 break-words align-top', className)}
        {...props}
      >
        {children}
      </td>
    );
  },
};
