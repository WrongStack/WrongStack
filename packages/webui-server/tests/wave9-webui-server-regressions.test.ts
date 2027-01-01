import { describe, expect, it } from 'vitest';
import { normalizeCodeMapFileTarget } from '../src/server/codemap-telemetry.js';
import { createPluginUiWsBridge } from '../src/server/plugin-ui-ws-bridge.js';
import { validatePrefsUpdatePayload } from '../src/server/ws-payload-preferences.js';

describe('Wave 9 webui-server regressions (F1106, F1107, F1108)', () => {
  it('F1106: validatePrefsUpdatePayload rejects __proto__ cleanly without throwing', () => {
    expect(validatePrefsUpdatePayload(JSON.parse('{"__proto__": []}')).ok).toBe(false);
    expect(validatePrefsUpdatePayload(JSON.parse('{"__proto__": [{}]}')).ok).toBe(false);
  });

  it('F1107: createPluginUiWsBridge.handleClientMessage ignores messages after dispose()', () => {
    const broadcasts: unknown[] = [];
    const bridge = createPluginUiWsBridge({
      registry: {
        subscribe: () => () => {},
        setHandlers: () => {},
        listStatusChips: () => [],
        listPanels: () => [],
      } as never,
      broadcast: (m: unknown) => {
        broadcasts.push(m);
      },
      logger: { info() {}, warn() {}, error() {}, debug() {} } as never,
    } as never);
    bridge.dispose();
    broadcasts.length = 0;
    const handled = bridge.handleClientMessage({
      type: 'plugin.ui.prompt_response',
      payload: { requestId: 'req-1', promptId: 'prompt-1', value: 'ok' },
    } as never);
    expect(handled).toBe(false);
    expect(broadcasts).toHaveLength(0);
  });

  it('F1108: normalizeCodeMapFileTarget omits fractional (0, 1) line/endLine', () => {
    const res = normalizeCodeMapFileTarget('/proj', 'a.ts', 'edit', 0.5, 0.9);
    expect(res?.line).toBeUndefined();
    expect(res?.endLine).toBeUndefined();
  });
});
