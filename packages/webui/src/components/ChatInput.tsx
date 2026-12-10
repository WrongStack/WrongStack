import {
  useWorkflowTagSuggestions,
  WorkflowTagSuggestions,
} from '@wrongstack/project-surfaces/ui/WorkflowTagSuggestions';
import { toggleWorkflowTag, workflowDraftTextEnd } from '@wrongstack/webui-protocol';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useIsFullChrome } from '@/hooks/useChromeLevel';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useAppTranslation } from '@/i18n';
import { looseTranslate } from '@/i18n/loose-translate';
import { warmProviderWhileTyping } from '@/lib/provider-warm';
import { cn } from '@/lib/utils';
import {
  activeSessionLaneId,
  useActiveSessionId,
  useChatStore,
  useConfigStore,
  useFileReferenceStore,
  useSessionStore,
  useUIStore,
} from '@/stores';
import { useLocalPrefs } from '@/stores/local-prefs';
import { acpLeaderId, useAcpSlashCommands } from './ChatInput/acp-slash-commands.js';
import {
  FileReferencesBar,
  ModelAndPromptBar,
  PasteHintBar,
  PendingImagesBar,
} from './ChatInput/chat-input-bars.js';
import { ComposerButtonBar } from './ChatInput/composer-button-bar.js';
import { DraftTokenCounter } from './ChatInput/draft-token-counter.js';
import {
  FileMentionPicker,
  type FileMentionState,
  type FilePickerListState,
} from './ChatInput/file-mention-picker.js';
import { useGitHubMentionPicker } from './ChatInput/github-mention-picker.js';
import {
  isPdfAttachment,
  MAX_ATTACHED_IMAGES,
  MAX_ATTACHED_PDFS,
  toMessageAttachments,
} from './ChatInput/image-attachments.js';
import { handleNextList, handleNextSelect } from './ChatInput/next-steps-helpers.js';
import { QueuedMessages } from './ChatInput/queued-messages.js';
import { ChatInputRefinePanelHost } from './ChatInput/refine-panel-host.js';
import {
  clearSessionDraft,
  resolveCancelInput,
  useSessionDraft,
} from './ChatInput/session-draft.js';
import { useSkillMentionPicker } from './ChatInput/skill-mention-picker.js';
import { detectAtMention, SLASH_COMMANDS } from './ChatInput/slash-commands.js';
import { SlashCommandPopup } from './ChatInput/slash-popup.js';
import { runChatSlashCommand } from './ChatInput/slash-routing.js';
import { requestEngineCommands } from './ChatInput/slash-routing-engine.js';
import { useChatInputMcp } from './ChatInput/use-chat-input-mcp.js';
import { useChatKeyDown } from './ChatInput/use-chat-keydown.js';
import { type UseChatSubmitOptions, useChatSubmit } from './ChatInput/use-chat-submit.js';
import { usePasteDrop } from './ChatInput/use-paste-drop.js';
import { usePromptQueueView } from './ChatInput/use-prompt-queue-view.js';
import { useRefineTimeout } from './ChatInput/use-refine-timeout.js';
import { useSpeechRecognition } from './ChatInput/use-speech-recognition.js';
import { WorkflowTagsMenu } from './ChatInput/workflow-tags-menu.js';
import { toast } from './Toaster';

export { resolveCancelInput };

export function ChatInput({
  onOpenBreakdown,
  onLoomDraft,
}: {
  onOpenBreakdown?: (() => void) | undefined;
  onLoomDraft?: UseChatSubmitOptions['onLoomDraft'];
} = {}) {
  const { isLoading, setLoading, addMessage, clearMessages } = useChatStore(
    useShallow((s) => ({
      isLoading: s.isLoading,
      setLoading: s.setLoading,
      addMessage: s.addMessage,
      clearMessages: s.clearMessages,
    })),
  );
  const messages = useChatStore((s) => s.messages);
  const chatStarted = messages.length > 0;
  const { queue, remove: removeQueued, clear: clearQueue } = usePromptQueueView();
  const enqueue = useChatStore((s) => s.enqueue);
  const setCurrentView = useUIStore((s) => s.setCurrentView);
  const setPromptLibraryOpen = useUIStore((s) => s.setPromptLibraryOpen);
  const pushPrompt = useUIStore((s) => s.pushPrompt);
  const promptHistory = useUIStore((s) => s.promptHistory);
  const promptInsertRequest = useUIStore((s) => s.promptInsertRequest);
  const promptInsertImages = useUIStore((s) => s.promptInsertImages);
  const clearPromptInsert = useUIStore((s) => s.clearPromptInsert);
  const setProcessMonitorOpen = useUIStore((s) => s.setProcessMonitorOpen);
  const setQueuePanelOpen = useUIStore((s) => s.setQueuePanelOpen);

  const ws = useWebSocket();
  const { sendMessage, sendAbort, client, refineModel, updatePrefs } = ws;
  const { t } = useAppTranslation();
  const looseT = useMemo(() => looseTranslate(t), [t]);
  const fullChrome = useIsFullChrome();
  const enhanceEnabled = useLocalPrefs((s) => s.enhanceEnabled);

  const sessionProvider = useSessionStore((s) => s.session?.provider);
  const sessionModel = useSessionStore((s) => s.session?.model);
  const fallbackProvider = useConfigStore((s) => s.provider);
  const fallbackModel = useConfigStore((s) => s.model);

  const [input, setInput] = useState(() => useUIStore.getState().draftInput ?? '');
  const refineBackstopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    isListening,
    isSupported: isSpeechSupported,
    toggleListening: handleToggleSpeech,
    stopListening: stopSpeech,
  } = useSpeechRecognition({
    onTranscript: (text) => {
      setInput((prev) => (prev ? `${prev} ${text}` : text));
    },
  });

  useRefineTimeout({
    clientConnected: client?.isConnected,
    t,
    sendMessage,
    setInput,
  });

  useChatInputMcp({ client, sendMessage });

  const lastInputTokens = useSessionStore((s) => s.lastInputTokens);
  const maxContext = useSessionStore((s) => s.maxContext);
  const [atMention, setAtMention] = useState<FileMentionState | null>(null);
  // The `@` picker owns its listbox id and active option id; mirror them here
  // so the textarea can expose the relation (same contract as `$` / `#`).
  const [fileMentionList, setFileMentionList] = useState<FilePickerListState | null>(null);
  const [refinePickOpen, setRefinePickOpen] = useState(false);
  const [topicCheckBusy, setTopicCheckBusy] = useState(false);
  const topicCheckBusyRef = useRef(false);
  const topicCheckAbortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const skillMentionSessionId = useActiveSessionId();
  const [workflowCursor, setWorkflowCursor] = useState(input.length);
  const workflowMentions = useWorkflowTagSuggestions({
    draft: input,
    cursor: workflowCursor,
    scope: skillMentionSessionId,
    disabled: !client?.isConnected || topicCheckBusy,
    onInsert: (text, cursor) => {
      setInput(text);
      setWorkflowCursor(cursor);
      requestAnimationFrame(() => {
        const textarea = textareaRef.current;
        if (textarea?.value !== text) return;
        adjustTextareaHeight();
        textarea.focus();
        textarea.setSelectionRange(cursor, cursor);
      });
    },
  });
  const skillMentions = useSkillMentionPicker(
    input,
    setInput,
    textareaRef,
    client,
    skillMentionSessionId,
  );
  const githubMentions = useGitHubMentionPicker(
    input,
    setInput,
    textareaRef,
    skillMentionSessionId,
  );
  const mentionList =
    [workflowMentions, skillMentions, githubMentions].find((picker) => picker.open) ??
    (atMention ? fileMentionList : null);
  const fileRefs = useFileReferenceStore((s) => s.refs);
  const { removeRef, clearRefs } = useFileReferenceStore.getState();

  const {
    draggingOver,
    onDragEnter,
    onDragLeave,
    onDragOver,
    onDrop,
    onTextPaste,
    pasteHint,
    pendingImagesRef,
    pendingImages,
    addImageFiles,
    removeImage,
    clearPendingImages,
    setPendingImages,
    setPasteHint,
  } = usePasteDrop({
    input,
    textareaRef,
    setInput,
    errorText: {
      tooManyImages: (max) => t('chat:input.tooManyImages', { max }),
      imageProcessFailed: (name) => t('chat:input.imageProcessFailed', { name }),
      imageTooLarge: (name) => t('chat:input.imageTooLarge', { name }),
      tooManyPdfs: (max) => t('chat:input.tooManyPdfs', { max }),
      pdfTooLarge: (name, max) => t('chat:input.pdfTooLarge', { name, max }),
      pdfReadFailed: (name) => t('chat:input.pdfReadFailed', { name }),
    },
  });
  const imagePickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    useUIStore.getState().setDraftInput(input);
  }, [input]);
  // The engine's own commands complete a slash draft before it would go to the model.
  useEffect(() => requestEngineCommands(client), [client]);

  useEffect(
    () => () => {
      if (refineBackstopTimerRef.current !== null) clearTimeout(refineBackstopTimerRef.current);
    },
    [],
  );

  const sessionId = useActiveSessionId();

  // This tab's ACP agent, from the SESSION's provider — never the profile
  // default, so an agent's commands can only ever be offered in its own tab.
  const acpAgentId = acpLeaderId(sessionProvider, sessionModel);
  const externalCommands = useAcpSlashCommands({
    sessionId,
    agentId: acpAgentId,
    owned: SLASH_COMMANDS,
    menuOpen: input.startsWith('/') && !input.includes(' '),
    running: isLoading,
  });

  const clearTextarea = useCallback(() => {
    clearSessionDraft(sessionId);
    const ta = textareaRef.current;
    if (ta) {
      ta.value = '';
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
      if (!isLoading) {
        ta.focus();
      }
    }
  }, [isLoading, sessionId]);

  const handleToggleEnhance = useCallback(() => {
    const next = !enhanceEnabled;
    useLocalPrefs.getState().set({ enhanceEnabled: next });
    updatePrefs({ enhanceEnabled: next });
  }, [enhanceEnabled, updatePrefs]);

  const runSlashCommandRef = useRef<(raw: string) => boolean>(() => false);

  const {
    sendMsg,
    handleSubmit,
    handleBtw,
    handleSteer,
    handleAddQueue,
    handleAbort,
    handleStopAndEdit,
  } = useChatSubmit({
    input,
    setInput,
    sessionId,
    textareaRef,
    pendingImagesRef,
    clearPendingImages,
    isLoading,
    setLoading,
    addMessage,
    enqueue,
    ws,
    enhanceEnabled,
    pushPrompt,
    setHistoryIdx: (idx) => setHistoryIdx(idx),
    stickyDraftRef: {
      get current() {
        return stickyDraftRef.current;
      },
      set current(v) {
        stickyDraftRef.current = v;
      },
    },
    refineBackstopTimerRef,
    topicCheckBusyRef,
    topicCheckAbortRef,
    setTopicCheckBusy,
    runSlashCommand: (raw) => runSlashCommandRef.current(raw),
    onLoomDraft,
    clearTextarea,
    t: looseT,
  });

  const runSlashCommand = useCallback(
    (raw: string): boolean =>
      runChatSlashCommand({
        raw,
        addMessage,
        clearMessages,
        isLoading,
        client,
        queue,
        sendAbort,
        sendMsg,
        setLoading,
        setCurrentView,
        toggleRefineEnabled: handleToggleEnhance,
        setProcessMonitorOpen,
        setQueuePanelOpen,
        ws,
        onOpenBreakdown,
        handleNextList,
        handleNextSelect: (subInput: string) => handleNextSelect(subInput, sendMsg),
        sessionId,
        acpAgentId,
        isCurrentAcpTarget: () => {
          const current = useSessionStore.getState().session;
          return (
            activeSessionLaneId() === sessionId &&
            acpLeaderId(current?.provider, current?.model) === acpAgentId
          );
        },
      }),
    [
      addMessage,
      clearMessages,
      isLoading,
      client,
      queue,
      sendAbort,
      sendMsg,
      setLoading,
      setCurrentView,
      handleToggleEnhance,
      setProcessMonitorOpen,
      setQueuePanelOpen,
      ws,
      onOpenBreakdown,
      sessionId,
      acpAgentId,
    ],
  );
  runSlashCommandRef.current = runSlashCommand;

  const {
    slashIndex,
    setSlashIndex,
    slashSuggestions,
    historyIdx,
    setHistoryIdx,
    stickyDraftRef,
    handleKeyDown,
  } = useChatKeyDown({
    input,
    setInput,
    textareaRef,
    atMention,
    promptHistory,
    runSlashCommand,
    handleSubmit,
    externalCommands,
  });

  useSessionDraft({
    sessionId,
    input,
    setInput,
    pendingImages,
    setPendingImages,
    clearPendingImages,
    fileRefs,
    clearRefs,
    setHistoryIdx,
    stickyDraftRef,
    setAtMention,
    setPasteHint,
    stopSpeech,
    topicCheckAbortRef,
    topicCheckBusyRef,
    setTopicCheckBusy,
    refineBackstopTimerRef,
    textareaRef,
  });

  useEffect(() => {
    if (promptInsertRequest == null) return;
    setInput((prev) => (prev.trim() ? `${prev}\n${promptInsertRequest}` : promptInsertRequest));
    if (promptInsertImages.length) {
      const pending = pendingImagesRef.current;
      // Images and PDFs fill separate caps, as the paste/drop path counts them:
      // an attached PDF must not take an image's slot.
      let imageRoom = MAX_ATTACHED_IMAGES - pending.filter((a) => !isPdfAttachment(a)).length;
      let pdfRoom = MAX_ATTACHED_PDFS - pending.filter(isPdfAttachment).length;
      const admitted = promptInsertImages.filter((a) =>
        isPdfAttachment(a) ? pdfRoom-- > 0 : imageRoom-- > 0,
      );
      if (admitted.length < promptInsertImages.length)
        toast.error(t('chat:input.tooManyImages', { max: MAX_ATTACHED_IMAGES }));
      setPendingImages([...pending, ...admitted]);
    }
    clearPromptInsert();
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [
    promptInsertRequest,
    promptInsertImages,
    clearPromptInsert,
    pendingImagesRef,
    setPendingImages,
    t,
  ]);

  const adjustTextareaHeight = () => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {pasteHint && (
        <PasteHintBar pasteHint={pasteHint} onDismiss={() => setPasteHint(null)} t={looseT} />
      )}
      <PendingImagesBar
        pendingImages={pendingImages}
        onRemove={removeImage}
        onClearAll={clearPendingImages}
        t={looseT}
      />

      <QueuedMessages queue={queue} onClear={clearQueue} onRemove={removeQueued} />

      <ChatInputRefinePanelHost
        enhanceEnabled={enhanceEnabled}
        refinePickOpen={refinePickOpen}
        setRefinePickOpen={setRefinePickOpen}
        refineModel={refineModel}
        clientConnected={client?.isConnected === true}
        addUserMessage={(content, images) =>
          addMessage({
            role: 'user',
            content,
            ...(images && images.length > 0 ? { attachments: toMessageAttachments(images) } : {}),
          })
        }
        setLoading={setLoading}
        sendMessage={sendMessage}
        isLoading={isLoading}
        enqueue={enqueue}
        setInput={setInput}
        resolveCancelInput={resolveCancelInput}
        notConnectedDraftKept={() => toast.error(t('chat:input.notConnectedDraftKept'))}
      />

      <ModelAndPromptBar
        sessionProvider={sessionProvider}
        sessionModel={sessionModel}
        fallbackProvider={fallbackProvider}
        fallbackModel={fallbackModel}
        onOpenPromptLibrary={() => setPromptLibraryOpen(true)}
        onOpenModelSwitcher={() => useUIStore.getState().setModelSwitcherOpen(true)}
        t={t}
      />

      <FileReferencesBar fileRefs={fileRefs} onRemove={removeRef} onClearAll={clearRefs} t={t} />

      {topicCheckBusy && (
        <div className="px-1 text-xs text-muted-foreground" role="status">
          {t('chat:input.topicShiftChecking')}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        data-session-id={sessionId ?? undefined}
        data-running={isLoading ? 'true' : 'false'}
        data-chat-started={chatStarted ? 'true' : 'false'}
        data-has-draft={input.trim() || pendingImages.length > 0 ? 'true' : 'false'}
        className={cn(
          'ws-composer relative flex flex-col gap-2 border border-border/70 p-2 lg:flex-row lg:items-end',
          isLoading && 'border-warning/45 bg-warning/5 shadow-warning/10',
          !chatStarted && !isLoading && 'border-border/60',
          draggingOver && 'ring-2 ring-primary ring-offset-2 ring-offset-background bg-primary/5',
        )}
      >
        {draggingOver && (
          <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none rounded-lg bg-primary/10 text-primary text-sm font-medium">
            {t('chat:input.dropOverlay')}
          </div>
        )}
        <div className="relative w-full flex-1">
          <WorkflowTagSuggestions
            picker={workflowMentions}
            label={t('chat:input.workflowTags')}
            className="absolute bottom-full z-50 mb-2 w-full rounded-lg border bg-popover p-1 shadow-lg"
            optionClassName="block w-full rounded px-3 py-2 text-left text-sm hover:bg-accent/50 aria-selected:bg-accent aria-selected:text-accent-foreground"
          />
          {skillMentions.popup}
          {!skillMentions.open && githubMentions.popup}
          <FileMentionPicker
            atMention={atMention}
            input={input}
            textareaRef={textareaRef}
            setInput={setInput}
            setAtMention={setAtMention}
            onListStateChange={setFileMentionList}
          />

          {!atMention && !mentionList && (
            <SlashCommandPopup
              suggestions={slashSuggestions}
              selectedIndex={slashIndex}
              onSelectIndex={setSlashIndex}
              onRun={(name) => {
                setInput('');
                runSlashCommand(name);
              }}
            />
          )}
          <textarea
            ref={textareaRef}
            aria-label={t('activity:chatInput.composerLabel')}
            aria-controls={mentionList?.listId}
            aria-activedescendant={mentionList?.activeId}
            aria-autocomplete="list"
            data-chat-textarea
            value={input}
            onChange={(e) => {
              const v = e.target.value;
              setInput(v);
              if (!isLoading && sessionId) warmProviderWhileTyping(sessionId, v);
              adjustTextareaHeight();
              if (historyIdx >= 0) {
                setHistoryIdx(-1);
                stickyDraftRef.current = null;
              }
              const cur = e.target.selectionStart ?? v.length;
              setWorkflowCursor(cur);
              setAtMention(detectAtMention(v, cur));
              skillMentions.setCursor(cur);
              githubMentions.setCursor(cur);
            }}
            onSelect={(e) => {
              const ta = e.currentTarget;
              setWorkflowCursor(ta.selectionStart);
              setAtMention(detectAtMention(ta.value, ta.selectionStart));
              skillMentions.setCursor(ta.selectionStart);
              githubMentions.setCursor(ta.selectionStart);
            }}
            onKeyDown={(event) => {
              if (
                !event.nativeEvent.isComposing &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.altKey &&
                workflowMentions.onKey(event.key, event.shiftKey)
              ) {
                event.preventDefault();
                return;
              }
              if (!skillMentions.onKeyDown(event) && !githubMentions.onKeyDown(event))
                handleKeyDown(event);
            }}
            onPaste={onTextPaste}
            placeholder={
              !client?.isConnected
                ? t('chat:inputPlaceholderConnecting')
                : isLoading
                  ? t('chat:inputPlaceholderLoading')
                  : fullChrome
                    ? t('chat:inputPlaceholder')
                    : `${t('chat:inputPlaceholder')}  ·  $ skill · @ file`
            }
            className={cn(
              'flex min-h-[64px] w-full resize-none overflow-y-auto border-0 bg-transparent px-3 py-2.5 pr-12',
              'text-base leading-relaxed placeholder:text-muted-foreground sm:text-sm',
              'disabled:cursor-not-allowed disabled:opacity-50',
              'scrollbar-thin',
            )}
            rows={1}
            disabled={!client?.isConnected || topicCheckBusy}
          />

          {/* Calm chrome folds this hint into the placeholder. */}
          {fullChrome && (
            <div className="px-1 pt-1 text-xs text-muted-foreground">$ skill · @ file</div>
          )}
          <DraftTokenCounter
            input={input}
            lastInputTokens={lastInputTokens}
            maxContext={maxContext}
          />
        </div>

        <ComposerButtonBar
          imagePickerRef={imagePickerRef}
          workflowMenu={
            <WorkflowTagsMenu
              draft={input}
              disabled={!client?.isConnected || topicCheckBusy || /^\s*\/(?!\/)/.test(input)}
              label={t('chat:input.workflowTags')}
              onToggle={(tag) => {
                setInput((draft) => toggleWorkflowTag(draft, tag));
                requestAnimationFrame(() => {
                  adjustTextareaHeight();
                  const textarea = textareaRef.current;
                  if (!textarea) return;
                  const end = workflowDraftTextEnd(textarea.value);
                  textarea.setSelectionRange(end, end);
                });
              }}
            />
          }
          disabled={!client?.isConnected || topicCheckBusy}
          topicCheckBusy={topicCheckBusy}
          clientConnected={client?.isConnected === true}
          isLoading={isLoading}
          chatStarted={chatStarted}
          input={input}
          pendingImages={pendingImages}
          addImageFiles={addImageFiles}
          handleStopAndEdit={handleStopAndEdit}
          handleAbort={handleAbort}
          handleBtw={handleBtw}
          handleSteer={handleSteer}
          handleAddQueue={handleAddQueue}
          updatePrefs={updatePrefs}
          t={looseT}
          isListening={isListening}
          isSpeechSupported={isSpeechSupported}
          onToggleSpeech={handleToggleSpeech}
        />
      </form>
    </div>
  );
}
