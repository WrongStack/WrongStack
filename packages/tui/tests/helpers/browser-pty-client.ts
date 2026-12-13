import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { transformSync } from 'esbuild';
import type { WebSocket } from 'ws';

const requireWebui = createRequire(new URL('../../../webui/package.json', import.meta.url));
const xtermJs = readFileSync(requireWebui.resolve('@xterm/xterm/lib/xterm.js'));
const xtermCss = readFileSync(requireWebui.resolve('@xterm/xterm/css/xterm.css'));
const unicodeAddon = readFileSync(requireWebui.resolve('@xterm/addon-unicode11'));
const transportJs = transformSync(
  readFileSync(new URL('../../../webui/src/lib/terminal-transport.ts', import.meta.url), 'utf8'),
  { loader: 'ts' },
).code;

export interface TerminalClient {
  terminal: {
    cols: number;
    rows: number;
    resize(cols: number, rows: number): void;
    options: { fontFamily: string; fontSize: number };
    paste(text: string): void;
    clearSelection(): void;
    getSelection(): string;
    buffer: {
      active: {
        type: string;
        baseY: number;
        viewportY: number;
        length: number;
        getLine(row: number):
          | {
              translateToString(trim: boolean, start: number, end: number): string;
              getCell(col: number): { isInverse(): number } | undefined;
            }
          | undefined;
      };
    };
  };
  socket: WebSocket;
  sendInput(data: string): void;
  connect(): void;
  connected: boolean;
}

export function createTerminalClientServer() {
  return createServer((req, res) => {
    if (req.url === '/xterm.js') {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(xtermJs);
    } else if (req.url === '/xterm.css') {
      res.setHeader('Content-Type', 'text/css');
      res.end(xtermCss);
    } else if (req.url === '/unicode11.js' || req.url === '/terminal-transport.js') {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(req.url === '/unicode11.js' ? unicodeAddon : transportJs);
    } else {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<!doctype html><link rel="stylesheet" href="/xterm.css"><div id="terminal"></div>
      <script src="/xterm.js"></script><script src="/unicode11.js"></script><script type="module">
      import { bindTerminalTransport } from '/terminal-transport.js';
      const terminal = window.terminal = new Terminal({ cols: 100, rows: 32, fontFamily: 'monospace', fontSize: 14, allowProposedApi: true });
      terminal.loadAddon(new window.Unicode11Addon.Unicode11Addon());
      terminal.unicode.activeVersion = '11';
      terminal.open(document.getElementById('terminal'));
      const handlers = new Map();
      let status = () => {};
      const ws = {
        send(message) {
          if (window.socket?.readyState !== WebSocket.OPEN) return false;
          window.socket.send(JSON.stringify(message));
          return true;
        },
        on(type, fn) { handlers.set(type, fn); return () => handlers.delete(type); },
        onStatus(fn) { status = fn; return () => { status = () => {}; }; },
      };
      const id = 'fixture';
      window.sendInput = (data) => ws.send({ type: 'terminal.input', payload: { id, data } });
      bindTerminalTransport({
        id, term: terminal, ws,
        onRunning: () => { window.connected = true; terminal.focus(); },
        onExit: ({ exitCode }) => terminal.write('\\r\\n[terminal exited: ' + exitCode + ']'),
        onOutput: () => {},
        onReplayGap: () => { throw new Error('unexpected replay gap'); },
      });
      window.connect = () => {
        const socket = window.socket = new WebSocket('ws://' + location.host);
        window.connected = false;
        socket.onopen = () => status({ state: 'open' });
        socket.onclose = () => { status({ state: 'closed' }); window.connected = false; };
        socket.onmessage = e => { const message = JSON.parse(e.data); handlers.get(message.type)?.(message); };
      };
      connect();
      </script>`);
    }
  });
}
