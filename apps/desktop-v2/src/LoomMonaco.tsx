import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import './monaco-workers';
import type { LoomCodeProps } from './loom-code-props';
import { useEditorTheme } from './MonacoFileEditor';

// The bundled Monaco, never a CDN copy: the desktop's content policy only allows its own scripts.
loader.config({ monaco });

export default function LoomMonaco({ value, onChange, language, readOnly }: LoomCodeProps) {
  const theme = useEditorTheme();
  return (
    <div className="h-full min-h-[320px] w-full">
      <Editor
        height="100%"
        language={language}
        value={value}
        theme={theme}
        onChange={(next) => onChange(next ?? '')}
        options={{
          readOnly: readOnly === true,
          minimap: { enabled: false },
          fontSize: 12,
          wordWrap: 'on',
          scrollBeyondLastLine: false,
          tabSize: 2,
        }}
      />
    </div>
  );
}
