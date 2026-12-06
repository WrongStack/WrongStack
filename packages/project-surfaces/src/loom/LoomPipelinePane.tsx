import type { LoomInputView, LoomPipelineView } from '@wrongstack/webui-protocol';
import { Pencil, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { Button } from '../ui/button';
import { LoomGraph } from './LoomGraph';
import { sendLoom } from './LoomRunView';
import { LoomTrustPanel } from './LoomTrustPanel';

/** A form value as the pipeline input expects it; a JSON value for objects and arrays. */
function inputValue(input: LoomInputView, raw: string | boolean): unknown {
  if (input.type === 'boolean') return raw === true;
  const text = String(raw);
  if (input.type === 'integer' || input.type === 'number')
    return text.trim() ? Number(text) : undefined;
  if (input.type === 'object' || input.type === 'array') {
    if (!text.trim()) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text === '' ? undefined : text;
}

function initial(input: LoomInputView): string | boolean {
  if (input.type === 'boolean') return input.default === true;
  if (input.default === undefined) return '';
  return typeof input.default === 'string' ? input.default : JSON.stringify(input.default);
}

interface Props {
  pipeline: LoomPipelineView;
  available: boolean;
  /** Project pipelines run only after `wstack loom trust`. */
  trusted: boolean;
  /** Open it in the editor. */
  onEdit?: (() => void) | undefined;
}

export function LoomPipelinePane({ pipeline, available, trusted, onEdit }: Props) {
  const { t } = useAppTranslation('activity');
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [allow, setAllow] = useState('');
  useEffect(() => {
    setValues(Object.fromEntries(pipeline.inputs.map((i) => [i.name, initial(i)])));
  }, [pipeline]);
  const missing = pipeline.inputs.filter(
    (i) => i.required && inputValue(i, values[i.name] ?? '') === undefined,
  );
  const errors = pipeline.issues.filter((i) => i.startsWith('error'));

  const start = () => {
    const inputs: Record<string, unknown> = {};
    for (const input of pipeline.inputs) {
      const value = inputValue(input, values[input.name] ?? '');
      if (value !== undefined) inputs[input.name] = value;
    }
    const grants = allow
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
    sendLoom('loom.run.start', {
      ref: pipeline.ref,
      inputs,
      ...(grants.length ? { allow: grants } : {}),
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3" data-testid="loom-pipeline">
      <header className="flex items-center gap-2">
        <h2 className="font-semibold text-base">{pipeline.ref}</h2>
        {onEdit ? (
          <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={onEdit}>
            <Pencil className="h-3.5 w-3.5" />
            {t('loom.editor.edit')}
          </Button>
        ) : null}
      </header>
      {pipeline.issues.length ? (
        <ul className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs">
          {pipeline.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      ) : null}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-h-[300px] overflow-hidden rounded-lg border border-border/60">
          <LoomGraph graph={pipeline.graph} />
        </div>
        <form
          className="flex flex-col gap-3 rounded-lg border border-border/60 p-3 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            // Only the Run button starts a run, and only when it may.
            if (!available || !trusted || missing.length > 0 || errors.length > 0) return;
            start();
          }}
        >
          {pipeline.inputs.length === 0 ? (
            <p className="text-muted-foreground text-xs">{t('loom.start.noInputs')}</p>
          ) : null}
          {pipeline.inputs.map((input) => (
            <div key={input.name} className="flex flex-col gap-1">
              <label htmlFor={`loom-input-${input.name}`} className="font-medium text-xs">
                {input.name}
                {input.required ? ' *' : ''}
                <span className="ml-1 font-normal text-muted-foreground">{input.type}</span>
              </label>
              {input.type === 'boolean' ? (
                <input
                  id={`loom-input-${input.name}`}
                  type="checkbox"
                  className="h-4 w-4"
                  checked={values[input.name] === true}
                  onChange={(e) => setValues((v) => ({ ...v, [input.name]: e.target.checked }))}
                />
              ) : input.type === 'string' && input.name === 'task' ? (
                <textarea
                  id={`loom-input-${input.name}`}
                  className="min-h-[90px] rounded-md border border-input bg-background px-2 py-1 text-sm"
                  value={String(values[input.name] ?? '')}
                  onChange={(e) => setValues((v) => ({ ...v, [input.name]: e.target.value }))}
                />
              ) : (
                <input
                  id={`loom-input-${input.name}`}
                  className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                  value={String(values[input.name] ?? '')}
                  onChange={(e) => setValues((v) => ({ ...v, [input.name]: e.target.value }))}
                />
              )}
              {input.description ? (
                <span className="text-muted-foreground text-xs">{input.description}</span>
              ) : null}
            </div>
          ))}
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground">
              {t('loom.start.advanced')}
            </summary>
            <label className="mt-2 flex flex-col gap-1">
              <span>{t('loom.start.allow')}</span>
              <input
                className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs"
                placeholder="fs.write"
                value={allow}
                onChange={(e) => setAllow(e.target.value)}
              />
              <span className="text-muted-foreground">{t('loom.start.allowHint')}</span>
            </label>
          </details>
          {!trusted ? <LoomTrustPanel pipelineRef={pipeline.ref} available={available} /> : null}
          <Button
            type="submit"
            size="sm"
            disabled={!available || !trusted || missing.length > 0 || errors.length > 0}
          >
            <Play className="h-3.5 w-3.5" />
            {t('loom.start.run')}
          </Button>
        </form>
      </div>
    </div>
  );
}
