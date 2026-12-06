import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import '../monaco-theme';
import { getMonacoTheme } from '../monaco-theme';
import type { SurfaceCodeProps } from './surface-code-props';

loader.config({ monaco });

export default function WebuiSurfaceMonaco({
  value,
  onChange,
  language,
  readOnly,
}: SurfaceCodeProps) {
  return (
    <div className="h-full min-h-[320px] w-full">
      <Editor
        height="100%"
        language={language}
        value={value}
        theme={getMonacoTheme()}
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
