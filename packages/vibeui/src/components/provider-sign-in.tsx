'use client';
import { ExternalLink } from 'lucide-react';
import { useRef, useState } from 'react';
import { text } from '../lib/session';
import { useCopyText } from '../lib/use-copy-text';

const safeLoginUrl = (value: unknown) => {
  try {
    const url = new URL(text(value));
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : '';
  } catch {
    return '';
  }
};

export function ProviderSignIn({
  login,
  connected,
  onSubmit,
  onCancel,
}: {
  login: Record<string, unknown>;
  connected: boolean;
  onSubmit: (input: string) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState('');
  const deviceCode = login.phase === 'awaiting_code' ? text(login.userCode) : '';
  const codeField = useRef<HTMLInputElement>(null);
  const clipboard = useCopyText(deviceCode);
  const loginUrl = safeLoginUrl(
    login.phase === 'awaiting_browser'
      ? login.authorizeUrl
      : login.phase === 'awaiting_code'
        ? login.verificationUri
        : '',
  );
  return (
    <section className="oauth-progress" aria-label="Sign-in progress">
      <strong role="status">
        <span>{text(login.providerId)}</span>
        {login.phase === 'awaiting_code'
          ? 'Enter your device code'
          : login.phase === 'awaiting_browser'
            ? 'Continue in your browser'
            : login.phase === 'exchanging'
              ? 'Verifying sign-in…'
              : login.phase === 'fetching_models'
                ? 'Loading models…'
                : 'Starting sign-in…'}
      </strong>
      <p>
        {text(login.message) ||
          (login.phase === 'starting'
            ? 'Preparing the sign-in page…'
            : login.phase === 'exchanging' || login.phase === 'fetching_models'
              ? 'Keep this window open while your account connects.'
              : deviceCode
                ? 'Copy the code and enter it only on the provider’s sign-in page.'
                : 'Approve access on the provider’s website, then return here.')}
      </p>
      {deviceCode && (
        <div className="provider-toolbar">
          <input
            ref={codeField}
            aria-label="Device code"
            className="provider-device-code"
            readOnly
            value={deviceCode}
            size={deviceCode.length + 2}
          />
          <button
            type="button"
            className="secondary-button"
            onClick={() =>
              void clipboard.copy(deviceCode, () => {
                const field = codeField.current;
                if (!field) return false;
                field.focus({ preventScroll: true });
                field.select();
                return document.execCommand('copy');
              })
            }
          >
            Copy code
          </button>
          {clipboard.status !== 'idle' && (
            <span role="status">
              {clipboard.status === 'copied' ? 'Copied' : 'Copy the selected code manually.'}
            </span>
          )}
        </div>
      )}
      {loginUrl && (
        <a href={loginUrl} target="_blank" rel="noopener noreferrer">
          Open sign-in page <ExternalLink size={13} />
        </a>
      )}
      {login.phase === 'awaiting_browser' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (connected && code.trim()) onSubmit(code.trim());
          }}
        >
          <p className="panel-hint">
            If the sign-in tab cannot reach localhost, paste its full address below. Keep this
            address private.
          </p>
          <label>
            Address after sign-in
            <input
              type="password"
              aria-label="Address after sign-in"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button type="submit" className="secondary-button" disabled={!code.trim() || !connected}>
            Finish sign-in
          </button>
        </form>
      )}
      <button type="button" className="secondary-button" onClick={onCancel}>
        Cancel sign-in
      </button>
    </section>
  );
}
