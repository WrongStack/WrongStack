/**
 * The WebUI Settings plugin installer: adds or removes a plugin through the engine's
 * `/plugin` command, never passes an option along (`--install` would run a package manager),
 * and shows the command's own message or error.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginInstaller, pluginSpec } from '../../src/components/SettingsPanel/PluginInstaller';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/portable-command-rpc', () => ({ invokePortableCommand: rpc }));
vi.mock('@/i18n', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));

const field = () => screen.getByLabelText('settings:context.pluginInstaller.placeholder');
const click = (key: string) =>
  fireEvent.click(screen.getByRole('button', { name: new RegExp(key.replace(/\./g, '\\.')) }));

const fetchUpdates = vi.fn<typeof fetch>();
function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

beforeEach(() => {
  rpc.mockReset();
  fetchUpdates.mockReset();
  fetchUpdates.mockImplementation(async () => Response.json({ updates: [], notice: null }));
  vi.stubGlobal('fetch', fetchUpdates);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PluginInstaller', () => {
  it('announces a manual update check and its result without exposing background status', async () => {
    const pending = deferredResponse();
    fetchUpdates.mockImplementationOnce(async () => Response.json({ updates: [], notice: null }));
    fetchUpdates.mockReturnValueOnce(pending.promise);
    render(<PluginInstaller />);
    expect(screen.queryByRole('status')).toBeNull();

    const check = screen.getByRole('button', {
      name: 'settings:context.pluginInstaller.checkUpdates',
    });
    check.focus();
    click('settings:context.pluginInstaller.checkUpdates');
    expect(screen.getByRole('status').textContent).toBe(
      'settings:context.pluginInstaller.checkingUpdates',
    );
    expect(check.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(check);
    click('settings:context.pluginInstaller.checkUpdates');
    expect(fetchUpdates).toHaveBeenCalledTimes(2);

    await act(async () => pending.resolve(Response.json({ updates: [], notice: null })));
    expect(screen.getByRole('status').textContent).toBe(
      'settings:context.pluginInstaller.noUpdates',
    );
    expect(check.getAttribute('aria-disabled')).toBe('false');
  });

  it('reports a failed manual check and keeps the button available for retry', async () => {
    fetchUpdates.mockRejectedValueOnce(new Error('Offline during startup'));
    fetchUpdates.mockResolvedValueOnce(new Response(null, { status: 503 }));
    render(<PluginInstaller />);
    expect(screen.queryByRole('alert')).toBeNull();
    click('settings:context.pluginInstaller.checkUpdates');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'settings:context.pluginInstaller.updateCheckFailed',
    );
    click('settings:context.pluginInstaller.checkUpdates');
    expect(await screen.findByText('settings:context.pluginInstaller.noUpdates')).toBeTruthy();
  });

  it('keeps a late background update check from overwriting the manual result', async () => {
    const background = deferredResponse();
    fetchUpdates.mockReturnValueOnce(background.promise);
    render(<PluginInstaller />);
    click('settings:context.pluginInstaller.checkUpdates');
    expect(await screen.findByText('settings:context.pluginInstaller.noUpdates')).toBeTruthy();
    await act(async () =>
      background.resolve(
        Response.json({
          updates: [{ name: 'sample-plugin', current: '1.0.0', latest: '2.0.0' }],
          notice: 'An update was available',
        }),
      ),
    );
    expect(screen.queryByText('sample-plugin')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(
      'settings:context.pluginInstaller.noUpdates',
    );
  });

  it('shows available plugin versions using the localized panel labels', async () => {
    fetchUpdates.mockResolvedValueOnce(
      Response.json({
        updates: [{ name: '@scope/sample-plugin', current: '1.0.0', latest: '2.0.0' }],
        notice: 'Terminal-only notice',
      }),
    );
    render(<PluginInstaller />);
    expect((await screen.findByRole('status')).textContent).toBe(
      'settings:context.pluginInstaller.updatesAvailable',
    );
    expect(screen.getByRole('listitem').textContent).toContain('@scope/sample-plugin');
    expect(screen.getByText('1.0.0 → 2.0.0')).toBeTruthy();
    expect(screen.queryByText('Terminal-only notice')).toBeNull();
  });

  it('accepts aliases and package names, never options or spaces', () => {
    expect(pluginSpec(' telegram ')).toBe('telegram');
    expect(pluginSpec('@scope/pkg-name.v2')).toBe('@scope/pkg-name.v2');
    expect(pluginSpec('--install')).toBeUndefined();
    expect(pluginSpec('telegram --install')).toBeUndefined();
    expect(pluginSpec('')).toBeUndefined();
  });

  it('installs and removes by name and shows the engine message', async () => {
    rpc.mockResolvedValue({ message: 'Added telegram. Restart to load it.' });
    render(<PluginInstaller />);
    fireEvent.change(field(), { target: { value: ' telegram ' } });
    click('settings:context.pluginInstaller.install');
    expect(await screen.findByText('Added telegram. Restart to load it.')).toBeTruthy();
    expect(rpc).toHaveBeenLastCalledWith('plugin', 'install telegram', { timeoutMs: 20_000 });

    click('settings:context.pluginInstaller.remove');
    await waitFor(() =>
      expect(rpc).toHaveBeenLastCalledWith('plugin', 'remove telegram', { timeoutMs: 20_000 }),
    );
  });

  it('refuses an option before anything reaches the engine', () => {
    render(<PluginInstaller />);
    fireEvent.change(field(), { target: { value: 'evil --install' } });
    click('settings:context.pluginInstaller.install');
    expect(screen.getByRole('alert').textContent).toBe(
      'settings:context.pluginInstaller.specInvalid',
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('lists configured and official plugins and shows a command error', async () => {
    rpc.mockResolvedValueOnce({ message: 'secret-scanner  enabled' });
    render(<PluginInstaller />);
    click('settings:context.pluginInstaller.showConfigured');
    expect(
      await screen.findByText('secret-scanner enabled', {
        normalizer: (t) => t.replace(/\s+/g, ' '),
      }),
    ).toBeTruthy();
    expect(rpc).toHaveBeenLastCalledWith('plugin', 'list', { timeoutMs: 20_000 });

    rpc.mockResolvedValueOnce({ error: 'Timed out waiting for /plugin response.' });
    click('settings:context.pluginInstaller.showOfficial');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Timed out waiting for /plugin response.',
    );
    expect(rpc).toHaveBeenLastCalledWith('plugin', 'official', { timeoutMs: 20_000 });
  });
});
