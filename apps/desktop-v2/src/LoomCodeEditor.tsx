import { lazy, Suspense } from 'react';
import type { LoomCodeProps } from './loom-code-props';

const Monaco = lazy(() => import('./LoomMonaco'));

/** The code editor the Loom surface uses for YAML and prompts (Monaco, loaded on first use). */
export function LoomCodeEditor(props: LoomCodeProps) {
  return (
    <Suspense
      fallback={
        <textarea
          className="h-full min-h-[320px] w-full resize-none rounded-md border border-input bg-background p-2 font-mono text-xs"
          value={props.value}
          readOnly
        />
      }
    >
      <Monaco {...props} />
    </Suspense>
  );
}
