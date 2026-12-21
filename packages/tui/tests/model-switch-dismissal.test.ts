import { describe, expect, it, vi } from 'vitest';
import { tryAuthModelPickerKeys } from '../src/hooks/use-picker-keys-auth-model.js';
import type { PickerKeysHost } from '../src/hooks/use-picker-keys-types.js';

describe('model picker activation', () => {
  it.each(['acp', 'openai'])(
    'dismisses %s before confirmation and reports failure outside the picker',
    async (provider) => {
      const result = Promise.withResolvers<string | null>();
      const dispatch = vi.fn();
      const setLiveModel = vi.fn();
      const host = {
        state: {
          authPanel: { open: false },
          modelPicker: {
            open: true,
            step: 'model',
            pickedProviderId: provider,
            providerOptions: [],
            selected: 0,
            filteredOptions: ['next'],
            purpose: 'switch',
          },
        },
        dispatch,
        inputGateRef: { current: false },
        setLiveModel,
        switchProviderAndModel: () => result.promise,
      } as unknown as PickerKeysHost;
      tryAuthModelPickerKeys(
        host,
        '',
        {
          return: true,
          upArrow: false,
          downArrow: false,
          leftArrow: false,
          rightArrow: false,
          escape: false,
          ctrl: false,
          meta: false,
          shift: false,
          tab: false,
          backspace: false,
          delete: false,
          pageUp: false,
          pageDown: false,
          home: false,
          end: false,
        },
        true,
        () => false,
      );
      expect(dispatch).toHaveBeenCalledWith({ type: 'modelPickerClose' });
      expect(setLiveModel).not.toHaveBeenCalled();
      result.resolve('unavailable');
      await result.promise;
      expect(dispatch).toHaveBeenCalledWith({
        type: 'addEntry',
        entry: { kind: 'warn', text: expect.stringContaining('unavailable') },
      });
      expect(
        dispatch.mock.calls.filter(([action]) => action.type === 'modelPickerClose'),
      ).toHaveLength(1);
      expect(setLiveModel).not.toHaveBeenCalled();
    },
  );
});
