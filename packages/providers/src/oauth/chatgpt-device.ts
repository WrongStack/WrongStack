import type { ProviderAuthOutcome, ProviderAuthStrategy } from '@wrongstack/contracts/types';
import { buildCodexOAuthOutcome } from './chatgpt.js';
import {
  CODEX_AUTH_BASE_URL,
  CODEX_CLIENT_ID,
  CODEX_PROVIDER_ID,
  exchangeCodexDeviceCode,
} from './codex-protocol.js';
import {
  oauthFailure,
  oauthRequest,
  oauthSignal,
  oauthSleep,
  requiredOAuthString,
} from './http.js';

const DEVICE_API = `${CODEX_AUTH_BASE_URL}/api/accounts/deviceauth`;
const CODE_LIFETIME_MS = 15 * 60_000;

function requestDevice(
  endpoint: 'usercode' | 'token',
  fields: Record<string, string>,
  signal: AbortSignal,
) {
  return oauthRequest(fetch, `${DEVICE_API}/${endpoint}`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(fields),
    signal: oauthSignal(signal),
  });
}

export const chatGPTDeviceAuthStrategy: ProviderAuthStrategy = {
  id: 'chatgpt-device',
  providerId: CODEX_PROVIDER_ID,
  label: 'ChatGPT / Codex (device code)',
  description: 'Sign in from another device or a remote browser without a localhost callback.',
  aliases: ['codex-device'],
  interactionTypes: ['device_code'],
  async begin(deps, signal) {
    const owner = new AbortController();
    const ownedSignal = signal ? AbortSignal.any([signal, owner.signal]) : owner.signal;
    const start = await requestDevice('usercode', { client_id: CODEX_CLIENT_ID }, ownedSignal);
    if (start.response.status === 404) {
      throw new Error('Codex device sign-in is unavailable. Try the ChatGPT browser sign-in.');
    }
    if (!start.response.ok) {
      throw oauthFailure('ChatGPT device', start.response.status, start.body);
    }
    const deviceId = requiredOAuthString(start.body, 'device_auth_id');
    const userCode = requiredOAuthString(
      { user_code: start.body.user_code ?? start.body.usercode },
      'user_code',
    );
    const intervalSeconds = Number(start.body.interval ?? 5);
    const intervalMs =
      Number.isFinite(intervalSeconds) && intervalSeconds > 0
        ? Math.min(CODE_LIFETIME_MS, Math.max(1000, intervalSeconds * 1000))
        : 5000;
    const deadline = Date.now() + CODE_LIFETIME_MS;
    let completion: Promise<ProviderAuthOutcome> | undefined;

    async function waitForApproval(waitSignal?: AbortSignal): Promise<ProviderAuthOutcome> {
      const active = waitSignal ? AbortSignal.any([ownedSignal, waitSignal]) : ownedSignal;
      const bounded = oauthSignal(active, Math.max(1, deadline - Date.now()));
      try {
        while (Date.now() < deadline) {
          await oauthSleep(Math.min(intervalMs, deadline - Date.now()), bounded);
          if (Date.now() >= deadline) break;
          const poll = await requestDevice(
            'token',
            { device_auth_id: deviceId, user_code: userCode },
            bounded,
          );
          if (poll.response.ok) {
            const tokens = await exchangeCodexDeviceCode(
              requiredOAuthString(poll.body, 'authorization_code'),
              requiredOAuthString(poll.body, 'code_verifier'),
              bounded,
            );
            const { apiKey, ...outcome } = await buildCodexOAuthOutcome(deps, tokens, bounded);
            bounded.throwIfAborted();
            return { ...outcome, family: 'openai-codex', credential: apiKey };
          }
          if (poll.body.error === 'authorization_declined' || poll.body.error === 'access_denied') {
            throw new Error('ChatGPT device sign-in was declined.');
          }
          // The Codex endpoint signals a pending approval with either status.
          if (poll.response.status === 403 || poll.response.status === 404) continue;
          throw oauthFailure('ChatGPT device', poll.response.status, poll.body);
        }
      } catch (error) {
        if (active.aborted || Date.now() < deadline) throw error;
      }
      throw new Error('ChatGPT device code expired. Start sign-in again.');
    }

    return {
      strategyId: 'chatgpt-device',
      providerId: CODEX_PROVIDER_ID,
      interaction: {
        type: 'device_code',
        userCode,
        verificationUri: `${CODEX_AUTH_BASE_URL}/codex/device`,
      },
      waitForCompletion(waitSignal) {
        completion ??= waitForApproval(waitSignal);
        return completion;
      },
      async completeWithCode() {
        throw new Error('Enter the device code on the ChatGPT verification page.');
      },
      close() {
        owner.abort();
      },
    };
  },
};
