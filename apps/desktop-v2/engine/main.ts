// Reuse WrongStack's backend services and protocol, never its web frontend.
import { version } from '../package.json';

if (process.argv.includes('--version')) {
  console.log(`WrongStack desktop engine ${version}`);
  process.exit(0);
}

const portIndex = process.argv.indexOf('--port');
// 0 asks the OS for a free port. The host never pre-binds one: a reserved-then-dropped
// socket races the engine's own bind, and on Windows that race surfaces as WSAEADDRINUSE
// (os error 10048). The engine now owns port selection and reports the port it bound.
const requestedPort = Number(process.argv[portIndex + 1]);
const accessToken = process.env['WEBUI_TOKEN'];
const distDir = process.env['WRONGSTACK_DESKTOP_EMPTY_DIST'];
if (
  !Number.isInteger(requestedPort) ||
  requestedPort < 0 ||
  requestedPort > 65535 ||
  !accessToken ||
  !distDir
) {
  throw new Error(
    'Desktop engine requires a valid port, private token, and disabled frontend directory.',
  );
}
const { stopGracefully, watchStopRequest } = await import('./stop-request');
const { HOST_GONE_EXIT_GRACE_MS, hostPidFrom, watchHost } = await import('./host-watch');
// The owner can exit or ask to stop while the backend is still starting.
const stopFile = process.env['WRONGSTACK_DESKTOP_STOP_FILE'];
if (stopFile) watchStopRequest(stopFile, stopGracefully);
const hostPid = hostPidFrom(process.env['WRONGSTACK_DESKTOP_HOST_PID']);
if (hostPid)
  watchHost(hostPid, () => {
    setTimeout(() => process.exit(0), HOST_GONE_EXIT_GRACE_MS);
    stopGracefully();
  });

const { buildChildEnv, hardenWin32ExecutableSearch, wstackGlobalRoot } = await import(
  '@wrongstack/core/utils'
);
hardenWin32ExecutableSearch();
// Opened from Finder or the Dock, the app has launchd's PATH; MCP servers (npx, uvx, node) need
// the user's. Before the backend starts, so its MCP servers and tools see it.
if (process.platform !== 'win32') {
  const { adoptLoginPath, systemLoginPathHost } = await import('./login-path');
  const { join } = await import('node:path');
  adoptLoginPath(
    systemLoginPathHost(
      join(wstackGlobalRoot(), 'cache', 'desktop-login-path.json'),
      buildChildEnv(),
    ),
  );
}
const { startWebUI } = await import('@wrongstack/webui-server');
const resumeIndex = process.argv.indexOf('--resume');
const resumeSource = resumeIndex >= 0 ? process.argv[resumeIndex + 1] : undefined;
const readyFile = process.env['WRONGSTACK_DESKTOP_RESTORE_READY'];
// A spare engine boots now and learns which conversation it is when the host claims it.
const spareClaimFile = process.env['WRONGSTACK_DESKTOP_SPARE_CLAIM'];
if (spareClaimFile && (resumeIndex >= 0 || !readyFile))
  throw Error('A spare engine takes its conversation from its claim, with a readiness path.');
/** Copies a recorded conversation into a new one in this project and returns the copy's id. */
async function forkSession(source: string): Promise<string> {
  const { DefaultSessionStore } = await import('@wrongstack/core/storage');
  const { resolveWstackPaths } = await import('@wrongstack/core/utils');
  const projectRoot = process.cwd();
  const paths = resolveWstackPaths({ projectRoot });
  const store = new DefaultSessionStore({ dir: paths.projectSessions, projectRoot });
  try {
    return (await store.fork(source)).id;
  } finally {
    await store.dispose?.();
  }
}
// Until a conversation claims it, a spare takes a default model saved after it booted.
let spareUnclaimed = Boolean(spareClaimFile);
let restoreId = resumeSource;
if (resumeIndex >= 0) {
  if (!resumeSource || !readyFile)
    throw Error('Recorded conversation boot requires a source and native readiness path.');
  if (process.argv.includes('--fork-session')) restoreId = await forkSession(resumeSource);
}
const { httpPort } = await startWebUI({
  useCwdAsProjectRoot: process.env['WRONGSTACK_DESKTOP_USE_CWD_AS_PROJECT_ROOT'] === '1',
  wsHost: '127.0.0.1',
  httpPort: requestedPort,
  accessToken,
  requireToken: true,
  desktopAcpClients: true,
  distDir,
  open: false,
  // Which boot step a slow engine start spent its time in, one JSON line in this engine's log.
  reportBootTiming: (timing) => {
    process.stdout.write(
      `${JSON.stringify({ level: 'info', event: 'webui.boot.timing', ...timing })}\n`,
    );
  },
  // A built engine (it carries the release build's stamp) reports newer releases; dev runs do not.
  appVersion: (globalThis as Record<symbol, unknown>)[Symbol.for('wrongstack.standalone-build')]
    ? version
    : undefined,
  ...(spareClaimFile ? { followSavedDefault: () => spareUnclaimed } : {}),
});
// The host connected to nothing yet: tell it exactly which port this process bound. It
// replaces a reserved-then-dropped socket in the host, whose race on Windows could fail
// with WSAEADDRINUSE (os error 10048) while a session was still pending.
const listenFile = process.env['WRONGSTACK_DESKTOP_LISTEN_FILE'];
if (listenFile) {
  const { rename, rm, writeFile } = await import('node:fs/promises');
  const payload = JSON.stringify({ port: httpPort });
  const next = `${listenFile}.tmp`;
  await writeFile(next, payload);
  await rm(listenFile, { force: true });
  await rename(next, listenFile);
}
const { isDesktopPromptVariant } = await import('./apply-prompt-variant');
let claimedVariant: string | undefined;
let pendingNewConversation = false;
const readyError = (error: unknown) =>
  JSON.stringify({ error: error instanceof Error ? error.message : String(error) });
if (spareClaimFile && readyFile) {
  const { writeFile } = await import('node:fs/promises');
  const { spareMaxAge, waitForSpareClaim } = await import('./spare-claim');
  // Unclaimed for its whole life: stop, so an unused engine does not hold its memory. The
  // graceful shutdown ends and closes the boot session, so it is a strictly empty journal the
  // engines' ownerless-empty-session sweep removes; a hard exit would leave a 0-byte transcript
  // that sweep can never prove empty. The host removes its own files for the spare.
  const stopUnclaimed = (): Promise<never> => {
    stopGracefully();
    return new Promise<never>(() => undefined);
  };
  const waited = await waitForSpareClaim(spareClaimFile, {
    maxWaitMs: spareMaxAge(process.env['WRONGSTACK_DESKTOP_SPARE_MAX_AGE_MS']),
  });
  // Claimed: from here a changed default is the user's choice for other conversations.
  spareUnclaimed = false;
  // The host asks a spare it no longer wants to stop the same graceful way.
  const claim = waited && !waited.stop ? waited : await stopUnclaimed();
  try {
    claimedVariant = claim.systemPromptVariant;
    if (claim.resume) {
      restoreId = claim.fork ? await forkSession(claim.resume) : claim.resume;
    } else {
      // The host connects only after the readiness file. The prompt is pinned first.
      pendingNewConversation = true;
    }
  } catch (error) {
    await writeFile(readyFile, readyError(error));
    throw error;
  }
}
const pinnedVariant =
  claimedVariant ??
  (isDesktopPromptVariant(process.env['WRONGSTACK_DESKTOP_SYSTEM_PROMPT_VARIANT'])
    ? process.env['WRONGSTACK_DESKTOP_SYSTEM_PROMPT_VARIANT']
    : undefined);
// The host is still waiting whenever a readiness file was requested. Pin the
// tab's prompt before that file exists, so the first message cannot use the
// profile default this process booted with.
const pinPrompt = async (): Promise<void> => {
  if (!pinnedVariant || !readyFile) return;
  const { applyDesktopPromptVariant } = await import('./apply-prompt-variant');
  await applyDesktopPromptVariant(httpPort, accessToken, pinnedVariant);
};
if (restoreId && readyFile) {
  const { writeFile } = await import('node:fs/promises');
  const { restoreEngineSession } = await import('./restore-session');
  try {
    // Before resume seeds the recorded conversation: that seed reads the live
    // config, and a spare is still on the profile default until this runs.
    await pinPrompt();
    const sessionId = await restoreEngineSession(httpPort, accessToken, restoreId);
    await writeFile(readyFile, JSON.stringify({ sessionId }));
  } catch (error) {
    await writeFile(readyFile, readyError(error));
    throw error;
  }
} else if (pendingNewConversation && readyFile) {
  const { writeFile } = await import('node:fs/promises');
  try {
    await pinPrompt();
    await writeFile(readyFile, JSON.stringify({ sessionId: 'new' }));
  } catch (error) {
    await writeFile(readyFile, readyError(error));
    throw error;
  }
}
