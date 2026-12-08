/**
 * MonacoDiffView — full Monaco side-by-side diff with an editable "modified"
 * pane. Lets the user tweak the working-tree version inline and Apply it back
 * to disk via the `files.write` WS message. Complements the lightweight,
 * read-only unified `DiffView` (ChangesView toggles between the two).
 */

import { DiffEditor, loader } from '@monaco-editor/react';
import { Check, Loader2, Save } from 'lucide-react';
import * as monaco from 'monaco-editor';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useFontSettings } from '@/hooks/use-font-settings';
import { useAppTranslation } from '@/i18n';
import { subscribeFontLoads } from '@/lib/fonts';
import { getWSClient } from '@/lib/ws-client';
import { useConfigStore } from '@/stores';
import type { WSServerMessage } from '@/types';
import './monaco-theme';
import { getMonacoTheme } from './monaco-theme';

loader.config({ monaco });

const LANG_MAP: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  json: 'json',
  css: 'css',
  scss: 'scss',
  html: 'html',
  md: 'markdown',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  sh: 'shell',
  bash: 'shell',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'toml',
  sql: 'sql',
};

function guessLanguage(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return LANG_MAP[ext] ?? 'plaintext';
}

export function MonacoDiffView({
  path,
  oldText,
  newText,
}: {
  path: string;
  oldText: string;
  newText: string;
}) {
  const { t } = useAppTranslation();
  const editorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const stopWrite = useRef<(() => void) | null>(null);
  const { editor: editorFont } = useFontSettings();
  useEffect(() => subscribeFontLoads(() => monaco.editor.remeasureFonts()), []);
  useLayoutEffect(
    () => () => {
      stopWrite.current?.();
      const editor = editorRef.current;
      const model = editor?.getModel();
      // Detach before the React wrapper's passive cleanup disposes its models.
      editor?.setModel(null);
      model?.original.dispose();
      model?.modified.dispose();
      editorRef.current = null;
    },
    [],
  );

  // Reset transient state when switching files.
  useEffect(() => {
    setDirty(false);
    setSaving(false);
    setSavedAt(null);
  }, []);

  const handleMount = useCallback((editor: monaco.editor.IStandaloneDiffEditor) => {
    editorRef.current = editor;
    monaco.editor.setTheme(getMonacoTheme());
    const modified = editor.getModifiedEditor();
    modified.onDidChangeModelContent(() => setDirty(true));
  }, []);

  const apply = useCallback(() => {
    const modified = editorRef.current?.getModifiedEditor();
    if (!modified || stopWrite.current) return;
    const content = modified.getValue();
    setSaving(true);
    setSaveError(null);
    const ws = getWSClient(useConfigStore.getState().wsUrl);
    const { sessionId } = ws.withSession({});

    // Resolve when the server acknowledges the write (or time out).
    const off = ws.on('files.written', (msg: WSServerMessage) => {
      if (
        msg.type === 'files.written' &&
        msg.payload.filePath === path &&
        (!msg.payload.sessionId || msg.payload.sessionId === sessionId)
      ) {
        stopWrite.current?.();
        setSaving(false);
        if (msg.payload.success) {
          setDirty(modified.getValue() !== content);
          setSavedAt(Date.now());
        } else setSaveError(msg.payload.error || t('activity:monacoDiff.saveFailed'));
      }
    });
    const timer = setTimeout(() => {
      stopWrite.current?.();
      setSaving(false);
      setSaveError(t('activity:monacoDiff.saveFailed'));
    }, 5000);
    stopWrite.current = () => {
      off();
      clearTimeout(timer);
      stopWrite.current = null;
    };
    if (!ws.send({ type: 'files.write', payload: { filePath: path, content, sessionId } })) {
      stopWrite.current?.();
      setSaving(false);
      setSaveError(t('common:status.notConnectedRetry'));
    }
  }, [path, t]);

  const language = guessLanguage(path);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 border-b border-border/40 px-2 py-1.5">
        {saveError && (
          <p role="alert" className="min-w-0 flex-1 wrap-anywhere text-xs text-destructive">
            {saveError}
          </p>
        )}
        <button
          type="button"
          onClick={apply}
          disabled={!dirty || saving}
          className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium transition-colors enabled:hover:bg-muted disabled:opacity-40 pointer-coarse:min-h-11"
          title={t('activity:monacoDiff.applyTitle')}
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : savedAt && !dirty ? (
            <Check className="h-3.5 w-3.5 text-success" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          {saving
            ? t('activity:monacoDiff.applying')
            : savedAt && !dirty
              ? t('activity:monacoDiff.applied')
              : t('activity:monacoDiff.apply')}
        </button>
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        <DiffEditor
          original={oldText}
          modified={newText}
          language={language}
          theme={getMonacoTheme()}
          onMount={handleMount}
          options={{
            renderSideBySide: true,
            useInlineViewWhenSpaceIsLimited: true,
            renderSideBySideInlineBreakpoint: 560,
            diffWordWrap: 'on',
            readOnly: false,
            originalEditable: false,
            minimap: { enabled: false },
            fontSize: editorFont.fontSize,
            fontFamily: editorFont.fontFamily,
            lineHeight: editorFont.lineHeight,
            fontLigatures: editorFont.fontLigatures,
            scrollBeyondLastLine: false,
            automaticLayout: true,
          }}
        />
      </div>
    </div>
  );
}
