import type { SessionEvent, SessionMetadata } from '@wrongstack/contracts/types';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderTextWithFences(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceLang = '';
  let codeLines: string[] = [];
  let paraLines: string[] = [];

  const flushParagraph = (): void => {
    if (paraLines.length === 0) return;
    const body = paraLines.join('\n').trim();
    paraLines = [];
    if (!body) return;
    out.push(`<p class="msg-text">${escapeHtml(body).replace(/\n/g, '<br>')}</p>`);
  };

  for (const line of lines) {
    const fenceMatch = /^```([A-Za-z0-9_+-]*)\s*$/.exec(line);
    if (fenceMatch) {
      if (!inFence) {
        flushParagraph();
        inFence = true;
        fenceLang = fenceMatch[1] ?? '';
        codeLines = [];
      } else {
        const langAttr = fenceLang ? ` data-lang="${escapeHtml(fenceLang)}"` : '';
        out.push(
          `<pre class="code-block"${langAttr}><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`,
        );
        inFence = false;
        fenceLang = '';
        codeLines = [];
      }
      continue;
    }
    if (inFence) {
      codeLines.push(line);
    } else if (line.trim() === '') {
      flushParagraph();
    } else {
      paraLines.push(line);
    }
  }
  if (inFence) {
    out.push(`<pre class="code-block"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  } else {
    flushParagraph();
  }
  return out.join('\n');
}

function renderContentBlocks(content: unknown): string {
  if (typeof content === 'string') return renderTextWithFences(content);
  if (!Array.isArray(content)) return renderTextWithFences(String(content ?? ''));
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const b = block as Record<string, unknown>;
    const type = b['type'];
    if (type === 'text' && typeof b['text'] === 'string') {
      parts.push(renderTextWithFences(b['text']));
    } else if (type === 'thinking' && typeof b['thinking'] === 'string') {
      parts.push(
        `<details class="thinking-card"><summary>Thinking</summary><pre class="code-block"><code>${escapeHtml(b['thinking'])}</code></pre></details>`,
      );
    } else if (type === 'tool_use') {
      const name = typeof b['name'] === 'string' ? b['name'] : 'tool';
      const payload = JSON.stringify(b['input'] ?? {}, null, 2);
      parts.push(
        `<details class="tool-card" data-kind="tool"><summary>Tool call: <code>${escapeHtml(name)}</code></summary><pre class="code-block"><code>${escapeHtml(payload)}</code></pre></details>`,
      );
    } else if (type === 'tool_result') {
      const body =
        typeof b['content'] === 'string'
          ? b['content']
          : JSON.stringify(b['content'] ?? '', null, 2);
      parts.push(
        `<details class="tool-card" data-kind="tool"><summary>Tool result</summary><pre class="code-block"><code>${escapeHtml(body)}</code></pre></details>`,
      );
    }
  }
  return parts.join('\n');
}

function previewText(content: unknown, maxChars: number): string {
  let raw = '';
  if (typeof content === 'string') {
    raw = content;
  } else if (Array.isArray(content)) {
    for (const block of content) {
      if (
        block &&
        typeof block === 'object' &&
        (block as Record<string, unknown>)['type'] === 'text'
      ) {
        const text = (block as Record<string, unknown>)['text'];
        if (typeof text === 'string' && text.trim()) {
          raw = text;
          break;
        }
      }
    }
  }
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxChars) return compact || '(empty)';
  return `${compact.slice(0, maxChars - 1).trimEnd()}…`;
}

interface OutlineNode {
  id: string;
  kind: 'user' | 'compaction' | 'error';
  label: string;
  toolCount: number;
}

function buildTimelineOutline(events: readonly SessionEvent[]): OutlineNode[] {
  const nodes: OutlineNode[] = [];
  let activeUserNode: OutlineNode | undefined;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    const id = `ev-${i + 1}`;
    if (ev.type === 'user_input') {
      activeUserNode = {
        id,
        kind: 'user',
        label: previewText(ev.content, 56),
        toolCount: 0,
      };
      nodes.push(activeUserNode);
    } else if (ev.type === 'tool_use' || ev.type === 'tool_call_start') {
      if (activeUserNode) activeUserNode.toolCount += 1;
    } else if (ev.type === 'compaction') {
      nodes.push({
        id,
        kind: 'compaction',
        label: `Compaction (${ev.before} → ${ev.after})`,
        toolCount: 0,
      });
    } else if (ev.type === 'error') {
      nodes.push({
        id,
        kind: 'error',
        label: `Error (${ev.phase}): ${previewText(ev.message, 44)}`,
        toolCount: 0,
      });
    }
  }
  return nodes;
}

function renderEvent(event: SessionEvent, index: number): string {
  const idAttr = ` id="ev-${index + 1}"`;
  switch (event.type) {
    case 'user_input':
      return `<article${idAttr} class="event event-user" data-kind="message">
  <header class="event-head"><span class="badge badge-user">User</span><time>${escapeHtml(event.ts)}</time></header>
  <div class="event-body">${renderContentBlocks(event.content)}</div>
</article>`;
    case 'llm_response': {
      const stop =
        event.stopReason && event.stopReason !== 'end_turn'
          ? `<footer class="event-foot">stop: ${escapeHtml(event.stopReason)}</footer>`
          : '';
      return `<article${idAttr} class="event event-assistant" data-kind="message">
  <header class="event-head"><span class="badge badge-assistant">Assistant</span><time>${escapeHtml(event.ts)}</time></header>
  <div class="event-body">${renderContentBlocks(event.content)}</div>${stop}
</article>`;
    }
    case 'tool_use':
    case 'tool_call_start': {
      const input = JSON.stringify(event.input ?? {}, null, 2);
      return `<details${idAttr} class="event tool-card" data-kind="tool">
  <summary><span class="badge badge-tool">Tool</span> <code>${escapeHtml(event.name)}</code> <time>${escapeHtml(event.ts)}</time></summary>
  <pre class="code-block"><code>${escapeHtml(input)}</code></pre>
</details>`;
    }
    case 'tool_result': {
      const body =
        typeof event.content === 'string'
          ? event.content
          : JSON.stringify(event.content ?? '', null, 2);
      const cls = event.isError ? 'event tool-card tool-error' : 'event tool-card';
      const label = event.isError ? 'Tool error' : 'Tool result';
      return `<details${idAttr} class="${cls}" data-kind="tool">
  <summary><span class="badge ${event.isError ? 'badge-error' : 'badge-tool'}">${label}</span> <time>${escapeHtml(event.ts)}</time></summary>
  <pre class="code-block"><code>${escapeHtml(body)}</code></pre>
</details>`;
    }
    case 'error':
      return `<aside${idAttr} class="event event-error" data-kind="diagnostic">
  <strong>Error (${escapeHtml(event.phase)}):</strong> ${escapeHtml(event.message)} <time>${escapeHtml(event.ts)}</time>
</aside>`;
    case 'compaction':
      return `<aside${idAttr} class="event event-compaction" data-kind="diagnostic">
  <strong>Compaction:</strong> ${escapeHtml(String(event.before))} &rarr; ${escapeHtml(String(event.after))} tokens <time>${escapeHtml(event.ts)}</time>
</aside>`;
    default:
      return '';
  }
}

const STYLES = `:root {
  color-scheme: light dark;
  --bg: #0f1115;
  --panel: #171a21;
  --border: #2a303c;
  --fg: #e6ebf2;
  --muted: #9aa4b2;
  --accent: #6ea8fe;
  --user: #2d5a3c;
  --assistant: #284b7a;
  --tool: #4a3c6b;
  --err: #7a2832;
  --code-bg: #0b0d11;
}
@media (prefers-color-scheme: light) {
  :root {
    --bg: #f6f8fa;
    --panel: #ffffff;
    --border: #d0d7de;
    --fg: #1f2328;
    --muted: #59636e;
    --accent: #0969da;
    --user: #dafbe1;
    --assistant: #ddf4ff;
    --tool: #fbefff;
    --err: #ffebe9;
    --code-bg: #f0f3f6;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  background: var(--bg);
  color: var(--fg);
  line-height: 1.55;
}
main { max-width: 1180px; margin: 0 auto; padding: 24px 16px 64px; }
.layout { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 16px; align-items: start; }
.outline {
  position: sticky;
  top: 16px;
  max-height: calc(100vh - 32px);
  overflow-y: auto;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  font-size: 0.84rem;
}
.outline h2 { margin: 0 0 8px; font-size: 0.82rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
.outline ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.outline-item a {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 6px;
  border-radius: 6px;
  color: var(--fg);
  text-decoration: none;
}
.outline-item a:hover { background: var(--code-bg); }
.outline-item[data-outline-kind="error"] a { color: #f87171; }
.outline-item[data-outline-kind="compaction"] a { color: var(--muted); font-style: italic; }
.outline-pill { color: var(--muted); font-size: 0.75rem; white-space: nowrap; }
@media (max-width: 820px) {
  .layout { grid-template-columns: 1fr; }
  .outline { position: static; max-height: 220px; }
}
.meta-header {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px 20px;
  margin-bottom: 16px;
}
.meta-header h1 { margin: 0 0 8px; font-size: 1.25rem; }
.meta-grid { display: flex; flex-wrap: wrap; gap: 12px 20px; color: var(--muted); font-size: 0.9rem; }
.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 16px;
}
.toolbar input {
  flex: 1 1 220px;
  padding: 7px 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--panel);
  color: var(--fg);
}
.toolbar button {
  padding: 7px 12px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--panel);
  color: var(--fg);
  cursor: pointer;
}
.event {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px 16px;
  margin-bottom: 12px;
}
.event-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px; }
.event-foot { margin-top: 8px; color: var(--muted); font-size: 0.85rem; font-style: italic; }
time { color: var(--muted); font-size: 0.8rem; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.78rem; font-weight: 600; }
.badge-user { background: var(--user); }
.badge-assistant { background: var(--assistant); }
.badge-tool { background: var(--tool); }
.badge-error { background: var(--err); }
.msg-text { margin: 0 0 8px; white-space: pre-wrap; word-break: break-word; }
.code-block {
  background: var(--code-bg);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 10px 12px;
  overflow-x: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.86rem;
}
.tool-card summary, .thinking-card summary { cursor: pointer; font-weight: 500; }
.tool-error, .event-error { border-color: #d9534f; }
.event-compaction { color: var(--muted); font-size: 0.9rem; }
.hidden { display: none !important; }`;

const SCRIPT = `(function () {
  var q = document.getElementById('ws-search');
  var btnTools = document.getElementById('ws-toggle-tools');
  var btnDetails = document.getElementById('ws-toggle-details');
  var hideTools = false;
  var allOpen = false;
  function apply() {
    var needle = (q && q.value ? q.value.trim().toLowerCase() : '');
    var items = document.querySelectorAll('.event');
    for (var i = 0; i < items.length; i++) {
      var el = items[i];
      var isTool = el.getAttribute('data-kind') === 'tool';
      var matches = !needle || el.textContent.toLowerCase().indexOf(needle) !== -1;
      el.classList.toggle('hidden', (hideTools && isTool) || !matches);
    }
    var navItems = document.querySelectorAll('.outline-item');
    for (var j = 0; j < navItems.length; j++) {
      var li = navItems[j];
      var navMatches = !needle || li.textContent.toLowerCase().indexOf(needle) !== -1;
      li.classList.toggle('hidden', !navMatches);
    }
  }
  if (q) q.addEventListener('input', apply);
  if (btnTools) btnTools.addEventListener('click', function () {
    hideTools = !hideTools;
    btnTools.textContent = hideTools ? 'Show tools' : 'Hide tools';
    apply();
  });
  if (btnDetails) btnDetails.addEventListener('click', function () {
    allOpen = !allOpen;
    var nodes = document.querySelectorAll('details');
    for (var i = 0; i < nodes.length; i++) nodes[i].open = allOpen;
    btnDetails.textContent = allOpen ? 'Collapse all' : 'Expand all';
  });
})();`;

/**
 * Render a WrongStack session transcript into a self-contained, offline,
 * XSS-escaped HTML document with dark/light theme support and interactive
 * search/tool filtering.
 */
export function renderSessionHtml(meta: SessionMetadata, events: readonly SessionEvent[]): string {
  const modelLabel =
    meta.provider || meta.model ? `${meta.provider ?? '?'}/${meta.model ?? '?'}` : undefined;
  const renderedEvents = events
    .map((event, index) => renderEvent(event, index))
    .filter(Boolean)
    .join('\n');
  const outlineNodes = buildTimelineOutline(events);
  const renderedOutline =
    outlineNodes.length > 0
      ? `<nav class="outline" aria-label="Session timeline">
      <h2>Timeline (${outlineNodes.length})</h2>
      <ul>
${outlineNodes
  .map((node) => {
    const pill =
      node.toolCount > 0
        ? `<span class="outline-pill">${node.toolCount} tool${node.toolCount === 1 ? '' : 's'}</span>`
        : '';
    return `        <li class="outline-item" data-outline-kind="${node.kind}"><a href="#${node.id}"><span>${escapeHtml(node.label)}</span>${pill}</a></li>`;
  })
  .join('\n')}
      </ul>
    </nav>`
      : '';
  const messageCount = events.filter(
    (e) => e.type === 'user_input' || e.type === 'llm_response',
  ).length;
  const toolCount = events.filter(
    (e) => e.type === 'tool_use' || e.type === 'tool_call_start',
  ).length;

  const metaItems = [
    modelLabel ? `<span><strong>Model:</strong> ${escapeHtml(modelLabel)}</span>` : '',
    `<span><strong>Started:</strong> ${escapeHtml(meta.startedAt)}</span>`,
    meta.endedAt ? `<span><strong>Ended:</strong> ${escapeHtml(meta.endedAt)}</span>` : '',
    `<span><strong>Messages:</strong> ${messageCount}</span>`,
    `<span><strong>Tools:</strong> ${toolCount}</span>`,
  ]
    .filter(Boolean)
    .join('\n      ');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
  <title>WrongStack Session ${escapeHtml(meta.id)}</title>
  <style>${STYLES}</style>
</head>
<body>
  <main>
    <header class="meta-header">
      <h1>Session ${escapeHtml(meta.id)}</h1>
      <div class="meta-grid">
      ${metaItems}
      </div>
    </header>
    <div class="toolbar">
      <input id="ws-search" type="search" placeholder="Filter transcript..." aria-label="Filter transcript">
      <button id="ws-toggle-tools" type="button">Hide tools</button>
      <button id="ws-toggle-details" type="button">Expand all</button>
    </div>
    <div class="layout">
      ${renderedOutline}
      <section id="ws-transcript">
${renderedEvents}
      </section>
    </div>
  </main>
  <script>${SCRIPT}</script>
</body>
</html>
`;
}
