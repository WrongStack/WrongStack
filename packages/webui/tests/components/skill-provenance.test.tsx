import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SkillDetailView } from '../../src/components/SkillDetailView.js';
import { useUIStore } from '../../src/stores/ui-store.js';

const client = vi.hoisted(() => ({
  send: vi.fn(),
  on: vi.fn(),
  off: vi.fn(),
  uninstallSkill: vi.fn(),
  checkForUpdates: vi.fn(),
}));
vi.mock('@/hooks/useWebSocket', () => ({ useWebSocket: () => ({ client }) }));
vi.mock('@/lib/view-navigation', () => ({ showPanel: vi.fn() }));
vi.mock('@/i18n', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
  i18n: { language: 'en', t: (key: string) => key },
}));
const initial = useUIStore.getState().skillsState;
afterEach(() => {
  cleanup();
  useUIStore.setState({ skillsState: initial });
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
function open(source: string, sourceUrl: string, originTool?: string) {
  const skill = {
    name: 'review',
    source,
    sourceUrl,
    originTool,
    path: '/review/SKILL.md',
    version: '',
    description: 'Review',
    trigger: '',
    scope: [],
    ref: '',
  };
  useUIStore.setState({
    skillsState: { ...initial, selectedSkill: skill, navHistory: [skill], historyIndex: 0 },
  });
  render(<SkillDetailView />);
}
const button = (key: string) => screen.queryByTitle(`activity:skillDetail.${key}`);

it('opens and copies the same canonical repository URL for a profile installation', async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  open('user', 'github:org/my.repo');
  const url = 'https://github.com/org/my.repo';
  expect(screen.getByRole('link').getAttribute('href')).toBe(url);
  await act(async () => {
    fireEvent.click(screen.getByTitle('activity:skillDetail.copySourceUrl'));
  });
  expect(writeText).toHaveBeenCalledWith(url);
  fireEvent.click(screen.getByTitle('activity:skillDetail.checkUpdatesTitle'));
  expect(client.checkForUpdates).toHaveBeenCalledWith('review', true, expect.any(String));
  expect(button('uninstallTitle')).not.toBeNull();
});

it.each(['foreign', 'claude-project', 'claude-user', 'extra'])(
  'does not present %s as bundled or managed',
  (source) => {
    open(source, '', source === 'foreign' ? 'cursor' : undefined);
    expect(screen.getByText('activity:skillsList.scopeForeign')).toBeTruthy();
    if (source === 'foreign') expect(screen.getByText(/cursor/i)).toBeTruthy();
    expect(button('editTitle')).toBeNull();
    expect(button('checkUpdatesTitle')).toBeNull();
    expect(button('uninstallTitle')).toBeNull();
  },
);

it.each(['', 'github:bad', 'github:org/..', 'javascript:bad'])(
  'does not infer management from a writable location or invalid origin %s',
  (sourceUrl) => {
    open('project', sourceUrl);
    expect(button('editTitle')).not.toBeNull();
    expect(button('checkUpdatesTitle')).toBeNull();
    expect(button('uninstallTitle')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  },
);

it('renders imports as text, with uninstall but no remote actions', () => {
  open('project', 'import:/local/review');
  expect(screen.getByText('import:/local/review')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
  expect(button('copySourceUrl')).toBeNull();
  expect(button('checkUpdatesTitle')).toBeNull();
  expect(button('uninstallTitle')).not.toBeNull();
});

it('shows a failed uninstall inside the confirmation and permits retry', async () => {
  open('project', 'import:/local/review');
  fireEvent.click(screen.getByTitle('activity:skillDetail.uninstallTitle'));
  const dialog = within(screen.getByRole('dialog'));
  const confirm = dialog.getByText('activity:skillDetail.uninstallAction');
  fireEvent.click(confirm);
  expect(client.uninstallSkill.mock.calls[0]?.slice(0, 2)).toEqual(['review', false]);
  const reply = client.on.mock.calls.find(([type]) => type === 'skills.uninstalled')?.[1];
  await act(async () => {
    reply({ payload: { success: true, requestId: 'earlier-request' } });
  });
  expect(confirm.hasAttribute('disabled')).toBe(true);
  expect(client.uninstallSkill.mock.calls[0]?.[2]).toEqual(expect.any(String));
  await act(async () => {
    reply({
      payload: {
        success: false,
        error: 'File in use',
        requestId: client.uninstallSkill.mock.calls[0]?.[2],
      },
    });
  });
  expect(dialog.getByRole('alert').textContent).toContain('File in use');
  expect(confirm.hasAttribute('disabled')).toBe(false);
});
