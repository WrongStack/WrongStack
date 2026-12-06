import { lazy, Suspense } from 'react';
import type { SurfaceCodeProps } from './surface-code-props';

/** Monaco (bundled, never a CDN), loaded only when a surface shows code. */
const Monaco = lazy(() => import('./webui-surface-monaco'));

/** The code editor project surfaces get from the WebUI (the Loom YAML tab). */
export function WebuiSurfaceCode(props: SurfaceCodeProps) {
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
