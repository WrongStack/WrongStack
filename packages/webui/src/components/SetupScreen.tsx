// Moved to @wrongstack/project-surfaces, shared with the desktop app. This path keeps
// the WebUI imports and tests working.
import './MemoryManager/webui-surface-host';

import { SetupScreen as SharedSetupScreen } from '@wrongstack/project-surfaces/setup/SetupScreen';
import { useWebSocket } from '@/hooks/useWebSocket';
import { OAuthLoginSection } from './SettingsPanel/OAuthLoginSection';

export function SetupScreen() {
  const { client } = useWebSocket();
  return (
    <SharedSetupScreen
      renderSignIn={(onConnected, saved) => (
        <OAuthLoginSection
          ws={client}
          strategyId="chatgpt-api"
          onConnected={onConnected}
          savedProviders={saved.map((profile) => ({
            id: profile.id,
            family: profile.family,
            hasActiveKey: profile.apiKeys.some((key) => key.isActive),
          }))}
        />
      )}
    />
  );
}
