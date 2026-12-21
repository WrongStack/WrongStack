import type { EngineCommand } from './engine-operations';
import type { backendStream } from './engine-stream';
import { RECENT_MODELS_KEY, readRecentModels, withRecentModel } from './model-recents';
import { selectableCatalogModels } from './model-visibility';
import { readProfileModelPolicy } from './profile-model-policy';

// The engine's command function is stable per conversation. A submit immediately
// after dismissal must not overtake the policy check (before model.switch is sent).
const pending = new WeakMap<EngineCommand, Promise<void>>();
export const pendingSessionSwitch = (command: EngineCommand) => pending.get(command);

export function switchSessionModel(
  profile: ReturnType<typeof backendStream>,
  command: EngineCommand,
  provider: string,
  model: string,
  disabled: string,
) {
  const active = pending.get(command);
  if (active) return active;
  // Closing the last profile view normally cancels every outstanding request.
  const release = profile.subscribe({ changed: () => {}, onError: () => {} });
  const work = readProfileModelPolicy(profile.operations.request)
    .finally(release)
    .then(async (policy) => {
      if (!selectableCatalogModels([{ id: model }], provider, policy).length) throw Error(disabled);
      await command('model.switch', { provider, model }, ['model.switch_result']);
      try {
        const recents = readRecentModels(() => localStorage.getItem(RECENT_MODELS_KEY));
        localStorage.setItem(
          RECENT_MODELS_KEY,
          JSON.stringify(withRecentModel(recents, { provider, model })),
        );
      } catch {
        // A blocked or full local store cannot invalidate a successful switch.
      }
    })
    .finally(() => {
      pending.delete(command);
    });
  pending.set(command, work);
  return work;
}
