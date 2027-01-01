import { randomUUID } from 'node:crypto';
import type * as http from 'node:http';
import {
  hashHqPassword,
  hqPasswordNeedsUpgrade,
  mintHqCookieSecret,
  mutateHqAuthFile,
  verifyHqPassword,
} from '@wrongstack/hq';
import {
  authenticateBrowserRequest,
  clearHqSessionCookie,
  isCookieAuth,
  isTokenAuth,
  parseHqSessionCookie,
  readHqSessionCookie,
  serializeHqSessionCookie,
  setHqSessionCookie,
} from '../../auth.js';
import { resolveClientAddress } from '../../client-address.js';
import { LoginAttemptStore } from '../../login-attempt-store.js';
import type { HqRouterMutableAuth, HqSessionEntry } from '../../types.js';
import {
  type ApplyHqAuthFile,
  consumeTotpCode,
  isLoopbackRequest,
  readAuthJsonBody,
  recordVerifyFailure,
} from './common.js';

export async function handleApiAuthStatus(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  mutableAuth: HqRouterMutableAuth,
  sessions: Map<string, HqSessionEntry>,
  requireBrowserAuth: boolean | undefined,
  trustedPublicOrigins: Set<string>,
  secureCookies: boolean | undefined,
): Promise<void> {
  const auth = authenticateBrowserRequest(req, url, mutableAuth, sessions);
  const openMode =
    mutableAuth.browserTokens.size === 0 &&
    mutableAuth.passwordHash === undefined &&
    mutableAuth.requireAuthFloor !== true;
  const localOpenMode = openMode && !requireBrowserAuth && isLoopbackRequest(req);
  const publicOrigin = trustedPublicOrigins.values().next().value;
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      tokenMode: mutableAuth.browserTokens.size > 0,
      passwordMode: mutableAuth.passwordHash !== undefined,
      totpEnabled: mutableAuth.totpSecret !== undefined,
      recoveryCodesRemaining: mutableAuth.totpRecoveryCodes?.length ?? 0,
      publicRelay: requireBrowserAuth === true || publicOrigin !== undefined,
      ...(publicOrigin !== undefined ? { publicOrigin } : {}),
      secureCookies: secureCookies === true,
      loggedIn: auth !== undefined || localOpenMode,
      authKind: isCookieAuth(auth)
        ? 'password'
        : isTokenAuth(auth)
          ? 'token'
          : localOpenMode
            ? 'open'
            : undefined,
      // What this credential may do, when it is narrower than full access
      // (absent = unrestricted). The mobile login is deliberately
      // `control.enqueue`-only; without this the dashboard could not know,
      // offered Allow/Deny buttons, and every tap came back 403.
      ...(auth?.capabilities !== undefined ? { capabilities: auth.capabilities } : {}),
    }),
  );
}

export async function handleApiLogin(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  mutableAuth: HqRouterMutableAuth,
  sessions: Map<string, HqSessionEntry>,
  loginAttempts: LoginAttemptStore,
  secureCookies: boolean | undefined,
  trustedProxyHops: number,
  /** Where `auth.json` lives — needed to persist a transparent KDF upgrade. */
  dataDir: string,
  sessionCapabilities?: string[],
): Promise<void> {
  if (!mutableAuth.passwordHash) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: {
          code: 'PASSWORD_NOT_CONFIGURED',
          message: 'Password login is not enabled on this HQ server.',
        },
      }),
    );
    return;
  }

  const clientIp = resolveClientAddress(req, trustedProxyHops);
  const writeRateLimited = (retryAfter: number): void => {
    res.writeHead(429, {
      'Content-Type': 'application/json',
      'Retry-After': String(retryAfter),
    });
    res.end(
      JSON.stringify({
        error: {
          code: 'RATE_LIMITED',
          message: `Too many failed login attempts. Retry after ${retryAfter} seconds.`,
        },
      }),
    );
  };

  const ipCheck = loginAttempts.checkBlocked(clientIp);
  if (ipCheck.blocked) {
    writeRateLimited(ipCheck.retryAfter);
    return;
  }

  const parsedBody = await readAuthJsonBody(req, res);
  if (!parsedBody) return;
  const body = parsedBody as { password?: unknown };

  if (typeof body.password !== 'string' || body.password.length === 0) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'BAD_REQUEST', message: 'password is required' } }));
    return;
  }

  const credCheck = loginAttempts.checkBlocked(clientIp, body.password);
  if (credCheck.blocked) {
    writeRateLimited(credCheck.retryAfter);
    return;
  }

  // Charge the failure BEFORE the scrypt await, not after it: the check above
  // and a post-verify record left a window in which a concurrent burst from
  // one IP all passed the check, so every guess was verified and the backoff
  // never applied. A correct password hands the prior entries back below.
  const credKey = LoginAttemptStore.credentialKey(body.password);
  const prevIpEntry = loginAttempts.get(clientIp);
  const prevCredEntry = loginAttempts.get(credKey);
  loginAttempts.recordFailure(clientIp, body.password);
  // The password can change while a check or the re-hash below runs. Only a
  // password that matches the hash in force afterwards signs in.
  const { password } = body;
  let checkedHash: string | undefined;
  const matchesCurrentHash = async (): Promise<boolean> => {
    while (checkedHash !== mutableAuth.passwordHash) {
      const current = mutableAuth.passwordHash;
      if (current === undefined || !(await verifyHqPassword(password, current))) return false;
      checkedHash = current;
    }
    return checkedHash !== undefined;
  };
  let ok = await matchesCurrentHash();
  if (ok) {
    if (prevIpEntry) loginAttempts.set(clientIp, prevIpEntry);
    else loginAttempts.delete(clientIp);
    if (prevCredEntry) loginAttempts.set(credKey, prevCredEntry);
    else loginAttempts.delete(credKey);
  }
  if (ok && checkedHash !== undefined && hqPasswordNeedsUpgrade(checkedHash)) {
    // Transparent KDF upgrade. The scrypt cost for new hashes was raised, and
    // the stored payload now carries its own parameters so an old hash still
    // verifies at the cost it was written with. Without this line that is all
    // the strengthening an existing deployment would ever get: the operator
    // would have to know to reset a password they have no reason to think is
    // weak. Re-hashing here means each account upgrades the next time it signs
    // in, with the plaintext already in hand and already proven correct.
    //
    // Deliberately best-effort: the password was verified, so a failed write
    // must not turn a valid login into a 500. It retries on the next login.
    try {
      const verified = checkedHash;
      const upgraded = await hashHqPassword(password);
      // Replace only the hash that was verified, never a newer password.
      const next = await mutateHqAuthFile(dataDir, (current) =>
        current.passwordHash === verified ? { ...current, passwordHash: upgraded } : current,
      );
      if (next.passwordHash === upgraded && mutableAuth.passwordHash === verified) {
        mutableAuth.passwordHash = upgraded;
        checkedHash = upgraded;
      }
    } catch {
      /* keep the old hash; the next successful login tries again */
    }
  }
  const charged = !ok;
  if (ok) ok = await matchesCurrentHash();
  if (!ok || !mutableAuth.cookieSecret) {
    if (!charged) loginAttempts.recordFailure(clientIp, password);
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'INVALID_PASSWORD', message: 'Invalid password.' } }));
    return;
  }

  if (mutableAuth.totpSecret) {
    const pendingSessionId = randomUUID();
    sessions.set(pendingSessionId, {
      createdAt: Date.now(),
      kind: 'password',
      pending2fa: true,
      lastSeenAt: Date.now(),
      ...(sessionCapabilities !== undefined ? { capabilities: sessionCapabilities } : {}),
    });
    setHqSessionCookie(
      res,
      serializeHqSessionCookie(pendingSessionId, mutableAuth.cookieSecret),
      secureCookies,
    );
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ loggedIn: false, totpRequired: true }));
    return;
  }

  loginAttempts.clearOnSuccess(clientIp, body.password);
  const sessionId = randomUUID();
  sessions.set(sessionId, {
    createdAt: Date.now(),
    kind: 'password',
    lastSeenAt: Date.now(),
    ...(sessionCapabilities !== undefined ? { capabilities: sessionCapabilities } : {}),
  });
  setHqSessionCookie(
    res,
    serializeHqSessionCookie(sessionId, mutableAuth.cookieSecret),
    secureCookies,
  );
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ loggedIn: true }));
}

export async function handleApiLogout(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  mutableAuth: HqRouterMutableAuth,
  sessions: Map<string, HqSessionEntry>,
  secureCookies: boolean | undefined,
): Promise<void> {
  const auth = authenticateBrowserRequest(
    req,
    new URL(req.url ?? '/', 'http://localhost'),
    mutableAuth,
    sessions,
  );
  if (isCookieAuth(auth)) {
    const raw = readHqSessionCookie(req.headers.cookie);
    if (raw) {
      const sessionId = parseHqSessionCookie(raw, mutableAuth.cookieSecret ?? '');
      if (sessionId) sessions.delete(sessionId);
    }
  }
  clearHqSessionCookie(res, secureCookies);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ loggedIn: false }));
}

export async function handleApiPassword(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  mutableAuth: HqRouterMutableAuth,
  sessions: Map<string, HqSessionEntry>,
  dataDir: string,
  secureCookies: boolean | undefined,
  requireBrowserAuth: boolean | undefined,
  applyAuthFile: ApplyHqAuthFile,
  loginAttempts: LoginAttemptStore,
  trustedProxyHops: number,
): Promise<void> {
  const auth = authenticateBrowserRequest(
    req,
    new URL(req.url ?? '/', 'http://localhost'),
    mutableAuth,
    sessions,
  );
  const localOpenBootstrap =
    auth === undefined &&
    req.method === 'POST' &&
    requireBrowserAuth !== true &&
    mutableAuth.requireAuthFloor !== true &&
    mutableAuth.browserTokens.size === 0 &&
    mutableAuth.passwordHash === undefined &&
    isLoopbackRequest(req);
  if (auth === undefined && !localOpenBootstrap) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: {
          code: 'AUTH_REQUIRED',
          message: 'A browser token or password session is required to manage the password.',
        },
      }),
    );
    return;
  }

  if (localOpenBootstrap) {
    console.warn(
      JSON.stringify({
        level: 'warn',
        event: 'hq.auth.password_claimed_unauthenticated',
        message:
          'An unauthenticated loopback request set the HQ password on an open instance. ' +
          'If this was not you, stop HQ and remove passwordHash from auth.json.',
        remoteAddress: req.socket.remoteAddress ?? 'unknown',
        dataDir,
        timestamp: new Date().toISOString(),
      }),
    );
  }

  const parsedBody = await readAuthJsonBody(req, res);
  if (!parsedBody) return;
  const body = parsedBody as { currentPassword?: unknown; newPassword?: unknown; code?: unknown };

  // WS-SEC-05: holding `auth.admin` used to skip this proof entirely, so any
  // principal with an admin browser token — a copy-pasteable string — could
  // rotate `passwordHash` and `cookieSecret` and call `sessions.clear()`,
  // locking the operator out until they edited auth.json by hand. That is a
  // full takeover from a token that was never meant to *replace* the password.
  //
  // The contract now matches `/api/auth/totp/disable`, which is the strictly
  // less damaging operation and always demanded a second factor: admin
  // capability gates *reaching* the route, and changing the password still
  // requires proving you hold one of the current factors.
  //
  // Two bypasses are deliberate and unchanged: `localOpenBootstrap` (first
  // password on a loopback instance with nothing configured yet) and the case
  // where no password is set, since there is then nothing to prove.
  if (!localOpenBootstrap && mutableAuth.passwordHash !== undefined) {
    const clientIp = resolveClientAddress(req, trustedProxyHops);
    const { blocked, retryAfter } = loginAttempts.checkBlocked(clientIp);
    if (blocked) {
      res.writeHead(429, {
        'Content-Type': 'application/json',
        'Retry-After': String(retryAfter),
      });
      res.end(
        JSON.stringify({
          error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' },
        }),
      );
      return;
    }

    // Charged before the awaits below, not after them: otherwise a concurrent
    // burst all passes the check above and every guess is verified. A
    // confirmed factor clears it (loginAttempts.delete below).
    recordVerifyFailure(loginAttempts, clientIp);
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    let confirmed =
      currentPassword.length > 0 &&
      (await verifyHqPassword(currentPassword, mutableAuth.passwordHash));
    // A TOTP code is accepted as the alternative factor, same as totp/disable —
    // an operator who rotates a forgotten password still has a way in. The
    // rate-limit above is what keeps a 6-digit code from being guessable.
    let replayed = false;
    if (!confirmed && typeof body.code === 'string' && mutableAuth.totpSecret) {
      // Single-use: without this, a code already spent at /api/login/verify
      // replays here for the rest of its ~90s window into a full rotation of
      // passwordHash and cookieSecret.
      const outcome = await consumeTotpCode(body.code, mutableAuth, dataDir, applyAuthFile);
      confirmed = outcome === 'ok';
      replayed = outcome === 'replayed';
    }
    if (!confirmed) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: {
            code: replayed ? 'TOTP_ALREADY_USED' : 'INVALID_CURRENT_PASSWORD',
            message: replayed
              ? 'That authenticator code has already been used. Wait for the next one.'
              : 'Current password or a TOTP code is required to change or remove it.',
          },
        }),
      );
      return;
    }
    loginAttempts.delete(clientIp);
  }

  if (req.method === 'DELETE') {
    if (requireBrowserAuth && mutableAuth.browserTokens.size === 0) {
      res.writeHead(409, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: {
            code: 'BROWSER_AUTH_REQUIRED',
            message:
              'Cannot remove the only browser authentication method while a public relay is active.',
          },
        }),
      );
      return;
    }
    const next = await mutateHqAuthFile(dataDir, (current) => {
      const updated = { ...current };
      delete updated.passwordHash;
      delete updated.cookieSecret;
      delete updated.totpSecret;
      delete updated.totpPendingSecret;
      delete updated.totpRecoveryCodes;
      return updated;
    });
    applyAuthFile(next);
    sessions.clear();
    clearHqSessionCookie(res, secureCookies);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        passwordMode: false,
        tokenMode: mutableAuth.browserTokens.size > 0,
        loggedIn: !isCookieAuth(auth) && isTokenAuth(auth),
      }),
    );
    return;
  }

  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  if (newPassword.length < 8 || newPassword.length > 1024) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: {
          code: 'INVALID_PASSWORD',
          message: 'New password must be between 8 and 1024 characters.',
        },
      }),
    );
    return;
  }

  const passwordHash = await hashHqPassword(newPassword);
  const cookieSecret = mintHqCookieSecret();
  const next = await mutateHqAuthFile(dataDir, (current) => ({
    ...current,
    passwordHash,
    cookieSecret,
  }));
  applyAuthFile(next);
  sessions.clear();

  if (isCookieAuth(auth) || localOpenBootstrap) {
    const sessionId = randomUUID();
    sessions.set(sessionId, { createdAt: Date.now(), kind: 'password', lastSeenAt: Date.now() });
    setHqSessionCookie(res, serializeHqSessionCookie(sessionId, cookieSecret), secureCookies);
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      passwordMode: true,
      tokenMode: mutableAuth.browserTokens.size > 0,
      loggedIn: true,
    }),
  );
}
