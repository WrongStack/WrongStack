import { Bell, ListPlus, Mic, MicOff, RotateCw, Send, Sparkles } from 'lucide-react';
import type React from 'react';
import { useIsFullChrome } from '@/hooks/useChromeLevel';
import { cn } from '@/lib/utils';
import { useLocalPrefs } from '@/stores/local-prefs';
import { Button } from '../ui/button.js';
import { ImageAttachControl } from './image-attach-control.js';
import type { ImageAttachment } from './image-attachments.js';
import { StopControls } from './stop-controls.js';

interface ComposerButtonBarProps {
  imagePickerRef: React.RefObject<HTMLInputElement | null>;
  disabled: boolean;
  topicCheckBusy: boolean;
  clientConnected: boolean;
  isLoading: boolean;
  chatStarted: boolean;
  input: string;
  pendingImages: ImageAttachment[];
  addImageFiles: (files: File[]) => Promise<void>;
  handleStopAndEdit: () => void;
  handleAbort: () => void;
  handleBtw: () => void;
  handleSteer: () => void;
  handleAddQueue: () => void;
  updatePrefs: (prefs: { enhanceEnabled: boolean }) => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
  isListening?: boolean;
  isSpeechSupported?: boolean;
  onToggleSpeech?: () => void;
  workflowMenu?: React.ReactNode;
}

export function ComposerButtonBar({
  imagePickerRef,
  disabled,
  topicCheckBusy,
  clientConnected,
  isLoading,
  chatStarted,
  input,
  pendingImages,
  addImageFiles,
  handleStopAndEdit,
  handleAbort,
  handleBtw,
  handleSteer,
  handleAddQueue,
  updatePrefs,
  t,
  isListening,
  isSpeechSupported,
  onToggleSpeech,
  workflowMenu,
}: ComposerButtonBarProps) {
  const enhanceEnabled = useLocalPrefs((s) => s.enhanceEnabled);
  // Calm chrome drops the send-mode buttons that duplicate Send:
  //  - btw ALWAYS submits exactly like Send/Enter (both call submitWith('btw')),
  //  - steer only differs from Send while a run is in flight (it interrupts).
  // Queue keeps its slot — holding a prompt is not something Send does.
  const fullChrome = useIsFullChrome();
  const showBtw = fullChrome;
  const showSteer = fullChrome || isLoading;

  return (
    <div className="ws-composer-actions flex w-full flex-wrap gap-1 lg:w-auto lg:max-w-[50%]">
      <div className="flex min-w-0 flex-wrap gap-1">
        {workflowMenu}
        <ImageAttachControl
          imagePickerRef={imagePickerRef}
          disabled={disabled}
          title={t('chat:input.attachImagesTitle')}
          addImageFiles={addImageFiles}
        />
        {isLoading ? (
          <StopControls
            stopEditTitle={t('chat:input.stopEditTitle')}
            abortTitle={t('chat:input.abortTitle')}
            onStopAndEdit={handleStopAndEdit}
            onAbort={handleAbort}
          />
        ) : (
          <Button
            type="button"
            size="icon"
            variant={enhanceEnabled ? 'default' : 'outline'}
            disabled={disabled}
            aria-pressed={enhanceEnabled}
            onClick={() => {
              const next = !enhanceEnabled;
              useLocalPrefs.getState().set({ enhanceEnabled: next });
              updatePrefs({ enhanceEnabled: next });
            }}
            className={cn(
              'h-[44px] w-[44px] shrink-0 rounded-md transition-colors',
              enhanceEnabled && 'bg-warning/20 hover:bg-warning/30 text-warning border-warning/50',
            )}
            title={
              enhanceEnabled
                ? t('chat:input.refineEnabledTitle')
                : t('chat:input.refineDisabledTitle')
            }
          >
            <Sparkles className="h-4 w-4" />
          </Button>
        )}

        {isSpeechSupported && (
          <Button
            type="button"
            size="icon"
            variant={isListening ? 'destructive' : 'outline'}
            disabled={disabled}
            aria-pressed={isListening === true}
            onClick={onToggleSpeech}
            className={cn(
              'h-[44px] w-[44px] shrink-0 transition-colors',
              isListening && 'animate-pulse bg-destructive text-destructive-foreground',
            )}
            title={
              isListening
                ? t('chat:input.stopListening', { defaultValue: 'Listening... (Click to stop)' })
                : t('chat:input.startListening', { defaultValue: 'Voice input (Speech to text)' })
            }
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </Button>
        )}
      </div>
      <div className="ms-auto flex min-w-0 flex-wrap justify-end gap-1">
        {(chatStarted || isLoading) && (
          <>
            {showBtw && (
              <Button
                type="button"
                size="icon"
                variant="outline"
                disabled={
                  topicCheckBusy ||
                  (!input.trim() && pendingImages.length === 0) ||
                  !clientConnected
                }
                onClick={handleBtw}
                className="h-[44px] w-[44px] shrink-0 rounded-md"
                title={isLoading ? t('chat:input.btwRunningTitle') : t('chat:input.btwIdleTitle')}
                data-testid="send-btw"
              >
                <Bell className="h-4 w-4" />
              </Button>
            )}
            {showSteer && (
              <Button
                type="button"
                size="icon"
                variant="outline"
                disabled={
                  topicCheckBusy ||
                  (!input.trim() && pendingImages.length === 0) ||
                  !clientConnected
                }
                onClick={handleSteer}
                className="h-[44px] w-[44px] shrink-0 rounded-md border-warning/50 text-warning hover:bg-warning/10"
                title={
                  isLoading ? t('chat:input.steerRunningTitle') : t('chat:input.steerIdleTitle')
                }
                data-testid="send-steer"
              >
                <RotateCw className="h-4 w-4" />
              </Button>
            )}
            <Button
              type="button"
              size="icon"
              variant="outline"
              disabled={
                topicCheckBusy || (!input.trim() && pendingImages.length === 0) || !clientConnected
              }
              onClick={handleAddQueue}
              className="h-[44px] w-[44px] shrink-0 rounded-md border-info/50 text-info hover:bg-info/10"
              title={t('chat:input.addQueueTitle')}
              data-testid="send-queue"
            >
              <ListPlus className="h-4 w-4" />
            </Button>
          </>
        )}
        <Button
          type="submit"
          size="icon"
          variant="default"
          disabled={
            topicCheckBusy || (!input.trim() && pendingImages.length === 0) || !clientConnected
          }
          className="h-[44px] w-[44px] shrink-0 rounded-md"
          title={t('chat:sendTitle')}
          data-testid="send-submit"
        >
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
