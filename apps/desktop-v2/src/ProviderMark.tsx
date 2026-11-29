import { ProviderLogo } from '@wrongstack/project-surfaces/ui/ProviderLogo';
import { Bot } from 'lucide-react';
import './provider-mark.css';

/**
 * Brand mark for a provider or an ACP agent (which shows its underlying vendor logo when known,
 * plus a small bot badge so ACP agents are visually distinct from direct providers).
 */
export function ProviderMark({
  provider,
  providerType,
  model,
  agent = false,
  size = 'md',
}: {
  provider: string;
  providerType?: string | undefined;
  model?: string | undefined;
  agent?: boolean | undefined;
  size?: 'sm' | 'md' | undefined;
}) {
  const boxClass = size === 'sm' ? 'provider-mark-logo is-sm' : 'provider-mark-logo is-md';
  if (agent && model) {
    return (
      <span className={`provider-mark is-agent is-${size}`} aria-hidden="true">
        <ProviderLogo providerId={model} providerType={model.split('-')[0]} className={boxClass} />
        <Bot size={size === 'sm' ? 9 : 11} className="provider-mark-agent" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className={`provider-mark is-${size}`} aria-hidden="true">
      <ProviderLogo providerId={provider} providerType={providerType} className={boxClass} />
    </span>
  );
}
