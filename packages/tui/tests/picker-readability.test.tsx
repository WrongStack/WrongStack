import { render } from 'ink-testing-library';
import { AuthPanel } from '../src/components/auth-panel.js';
import { AUTH_PANEL_INITIAL } from '../src/auth-panel-model.js';
import { McpPicker } from '../src/components/mcp-picker.js';
import { PluginPicker } from '../src/components/plugin-picker.js';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ModelPicker } from '../src/components/model-picker.js';
import { ResumePicker } from '../src/components/resume-picker.js';
import { ToolsPicker } from '../src/components/tools-picker.js';
import { Box } from '../src/ink.js';
import { displayWidth } from '../src/terminal-width.js';

function frame(columns: number, panel: ReactNode) {
  const view = render(<Box width={columns}>{panel}</Box>);
  const text = view.lastFrame() ?? '';
  view.unmount();
  for (const row of text.split('\n')) expect(displayWidth(row)).toBeLessThanOrEqual(columns);
  return text;
}

const models = ['prod/資料/long-project-model-name-fast', 'prod/資料/long-project-model-name-pro'];
const props = {
  selected: 0,
  modelOptions: models,
  filteredOptions: models,
  providerOptions: [{ id: 'my-long-provider', family: 'openai', models }],
  pickedProviderId: 'my-long-provider',
};

describe('picker readability', () => {
  const name = 'workspace-資料-reporting-production';
  it.each([32, 40, 52])('reserves space for provider state at %i cells', (columns) => {
    const provider = {
      id: name,
      family: 'openai-compatible',
      models: [],
      envVars: [],
      keys: [
        {
          label: name,
          active: true,
          masked: '••••',
          createdAt: '2020-01-01',
          expiresAt: '2021-01-01',
        },
      ],
    };
    const panel = { ...AUTH_PANEL_INITIAL, open: true, providers: [provider] };
    const list = frame(columns, <AuthPanel panel={panel} columns={columns} />);
    expect(list).toContain('1 key');
    expect(list).toContain('Esc');
    expect(list).toContain('Enter');
    const details = frame(
      columns,
      <AuthPanel panel={{ ...panel, view: 'provider', providerId: name }} columns={columns} />,
    );
    expect(details).toContain('active · expired');
  });

  it.each([32, 40, 52])('keeps the plugin lock visible after long names at %i cells', (columns) => {
    const text = frame(
      columns,
      <PluginPicker
        columns={columns}
        maxRows={12}
        selected={0}
        items={[{ name, enabled: true, lockable: false, risk: 'high', summary: 'Project report' }]}
      />,
    );
    expect(text).toContain('Locked');
    expect(text).not.toContain('Enter toggle');
    expect(text).toMatch(/production +🔒/u);
    expect(text).toContain('high');
    expect(text.split('\n').length).toBeLessThanOrEqual(12);
  });

  it.each([32, 40, 52])(
    'shows server lifecycle and the end of the field being edited at %i cells',
    (columns) => {
      const props = {
        columns,
        items: [
          {
            name,
            sessionOnly: true,
            status: 'connected',
            enabled: true,
            toolCount: 6,
            transport: 'stdio',
            lazy: true,
          },
        ],
        selected: 0,
      };
      const text = frame(columns, <McpPicker {...props} />);
      expect(text).toContain('Session only · 6 tools');
      expect(text).toContain('connected');
      expect(text).toContain('start/stop');
      const editor = frame(
        columns,
        <McpPicker
          {...props}
          editor={{
            mode: 'add',
            name,
            field: 2,
            target: '資料/'.repeat(30) + 'server.exe',
            transport: 'stdio',
            args: '',
          }}
        />,
      );
      expect(editor).toContain('server.exe▌');
      expect(editor).toContain('Esc');
    },
  );
  it.each([32, 40, 64])(
    'keeps variant names, counts and actions visible at %i cells',
    (columns) => {
      const providers = frame(
        columns,
        <ModelPicker {...props} columns={columns} step="provider" />,
      );
      expect(providers).toContain('2 models');
      const list = frame(
        columns,
        <ModelPicker
          {...props}
          columns={columns}
          step="model"
          effortOptions={['low', 'high']}
          effortChoice="high"
        />,
      );
      expect(list).toContain('-fast');
      expect(list).toContain('-pro');
      expect(list).toContain('high');
      expect(list).toContain('Esc');
      expect(list.split('\n')).toHaveLength(6);
    },
  );

  it('omits empty model metadata', () => {
    const text = frame(100, <ModelPicker {...props} columns={100} maxRows={20} step="model" />);
    expect(text).toContain('Enter switches');
    expect(text).not.toMatch(/unknown \/ unknown|\? \/ \?|filter: \(none\)/u);
  });

  it('keeps open sessions identifiable and avoids repeating the title', () => {
    const session = {
      id: 'a',
      title: 'Update docs',
      startedAt: '2026-07-12T10:00:00Z',
      tokenTotal: 100,
      iterationCount: 2,
      toolCallCount: 4,
      toolErrorCount: 0,
    };
    const text = frame(
      40,
      <ResumePicker
        columns={40}
        selected={1}
        busy={false}
        sessions={[
          {
            ...session,
            title: 'A very long session name that would normally hide the badge',
            live: { pid: 1234, clientType: 'webui' },
          },
          { ...session, id: 'b', lastUserMessage: 'Update docs' },
        ]}
      />,
    );
    expect(text).toContain('open in webui');
    expect(text).toContain('pid 1234');
    expect(text.match(/Update docs/g)).toHaveLength(1);
    expect(text).toContain('Esc');
  });

  it('keeps visibility and mutation information on the same tool row', () => {
    const text = frame(
      40,
      <ToolsPicker
        columns={40}
        maxRows={16}
        selected={0}
        items={[
          {
            name: 'write',
            owner: 'core',
            category: 'filesystem',
            enabled: true,
            exposure: 'direct',
            mutating: true,
            permission: 'confirm',
            descMode: 'simple',
            description: 'Save file',
          },
        ]}
      />,
    );
    expect(text).toMatch(/write +direct +mutating/);
    expect(text).toContain('confirm');
    expect(text).not.toContain('Lazy tools');
  });
});

it('aligns server names and counts for different connection states', () => {
  const text = frame(
    80,
    <McpPicker
      columns={80}
      selected={0}
      items={[
        { name: 'reporting', status: 'connected', enabled: true, transport: 'stdio', toolCount: 3 },
        {
          name: 'indexer',
          status: 'reconnecting',
          enabled: true,
          transport: 'streamable-http',
          toolCount: 4,
        },
      ]}
    />,
  );
  const lines = text.split('\n');
  const offsets = (word: string) => {
    const row = lines.find((line) => line.includes(word));
    expect(row).toBeDefined();
    return displayWidth(row?.split(word)[0] ?? '');
  };
  expect(offsets('reporting')).toBe(offsets('indexer'));
  expect(offsets('3 tools')).toBe(offsets('4 tools'));
});
