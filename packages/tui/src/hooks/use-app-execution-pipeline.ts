import { toErrorMessage } from '@wrongstack/core/utils';
import { createAppKeyHandler } from '../app-key-handler.js';
import { createRunBlocksController } from '../run-blocks-controller.js';
import { createSubmitController } from '../submit-controller.js';
import { useStableKeyHandler } from './use-stable-key-handler.js';

export type KeyHandlerParams = Parameters<typeof createAppKeyHandler>[0];
export type RunBlocksParams = Parameters<typeof createRunBlocksController>[0];
export type SubmitParams = Parameters<typeof createSubmitController>[0];

export interface AppExecutionPipelineArgs {
  keyHandlerParams: KeyHandlerParams;
  runBlocksParams: RunBlocksParams;
  submitParams: SubmitParams;
  runBlocksRef: { current: ReturnType<typeof createRunBlocksController> };
  submitRef: { current: (text?: string) => void };
  openAcpPicker?: ((agentId: string) => void) | undefined;
  clearDraft?: (() => void) | undefined;
}

export function useAppExecutionPipeline(args: AppExecutionPipelineArgs) {
  const {
    keyHandlerParams,
    runBlocksParams,
    submitParams,
    runBlocksRef,
    submitRef,
    openAcpPicker,
    clearDraft,
  } = args;

  const handleKey = createAppKeyHandler(keyHandlerParams);
  const runBlocks = createRunBlocksController(runBlocksParams);
  runBlocksRef.current = runBlocks;

  const rawSubmit = createSubmitController(submitParams);
  const submit = (overrideText?: string) => {
    const text = (overrideText ?? submitParams.state.buffer).trim();
    const acpUiMatch = /^\/acp\s+(?:ui|picker)(?:\s+(\S+))?$/i.exec(text);
    if (acpUiMatch && openAcpPicker) {
      const ctx = submitParams.capabilities.agent.ctx;
      const requested = acpUiMatch[1]?.replace(/^acp\//, '');
      const activeAcp = ctx.provider?.configureNativeRuntime ? ctx.model : undefined;
      const target = requested || activeAcp;
      clearDraft?.();
      if (target) {
        openAcpPicker(target);
      } else {
        keyHandlerParams.dispatch({
          type: 'addEntry',
          entry: {
            kind: 'info',
            text: 'Usage: /acp ui [agent-id]  (or press Tab on an ACP agent in /model)',
          },
        });
      }
      return;
    }
    rawSubmit(overrideText);
  };
  submitRef.current = submit;

  const { dispatch } = keyHandlerParams;
  const stableOnKey = useStableKeyHandler(handleKey, (err) => {
    dispatch({
      type: 'addEntry',
      entry: { kind: 'error', text: `Key handling failed: ${toErrorMessage(err)}` },
    });
  });

  return { handleKey, runBlocks, submit, stableOnKey };
}
