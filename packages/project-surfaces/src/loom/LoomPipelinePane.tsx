import type { LoomInputView, LoomPipelineView } from '@wrongstack/webui-protocol';
import { Pencil, Play } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { Button } from '../ui/button';
import { LoomGraph } from './LoomGraph';
import { sendLoom } from './LoomRunView';
import { LoomStepRoutes } from './LoomStepRoutes';
import { LoomTrustPanel } from './LoomTrustPanel';

const INVALID_INPUT = Symbol('invalid input');
const INPUT_CLASS =
  'min-w-0 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring aria-invalid:border-destructive';

/** Match the pipeline's input types before serializing a start request. */
function inputValue(input: LoomInputView, raw: string | boolean): unknown {
  if (input.type === 'boolean') return raw === true;
  const text = String(raw);
  if (input.type === 'integer' || input.type === 'number') {
    if (!text.trim()) return undefined;
    const number = Number(text);
    return Number.isFinite(number) && (input.type !== 'integer' || Number.isInteger(number))
      ? number
      : INVALID_INPUT;
  }
  if (input.type === 'object' || input.type === 'array') {
    if (!text.trim()) return undefined;
    try {
      const value: unknown = JSON.parse(text);
      const matches =
        input.type === 'array'
          ? Array.isArray(value)
          : value !== null && typeof value === 'object' && !Array.isArray(value);
      return matches ? value : INVALID_INPUT;
    } catch {
      return INVALID_INPUT;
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
  const formId = useId();
  const [picked, setPicked] = useState<{ ref: string; id: string } | null>(null);
  const step =
    picked?.ref === pipeline.ref
      ? pipeline.graph.nodes.find((node) => node.id === picked.id)
      : undefined;
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [allow, setAllow] = useState('');
  useEffect(() => {
    setValues(Object.fromEntries(pipeline.inputs.map((i) => [i.name, initial(i)])));
    setAllow('');
  }, [pipeline]);
  const fields = pipeline.inputs.map((input) => {
    const raw = values[input.name] ?? initial(input);
    return { input, raw, value: inputValue(input, raw) };
  });
  const canRun =
    available &&
    trusted &&
    !pipeline.issues.some((issue) => issue.startsWith('error')) &&
    fields.every(
      ({ input, value }) => value !== INVALID_INPUT && (!input.required || value !== undefined),
    );

  const start = () => {
    const inputs = Object.fromEntries(
      fields
        .filter(({ value }) => value !== undefined)
        .map(({ input, value }) => [input.name, value]),
    );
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
    <div
      className="@container flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain"
      data-testid="loom-pipeline"
    >
      <header className="flex shrink-0 flex-wrap items-start gap-2">
        <h2 className="min-w-0 flex-1 basis-48 wrap-anywhere text-base font-semibold">
          {pipeline.ref}
        </h2>
        {onEdit ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="ml-auto pointer-coarse:min-h-11"
            onClick={onEdit}
          >
            <Pencil className="h-3.5 w-3.5" />
            {t('loom.editor.edit')}
          </Button>
        ) : null}
      </header>
      {pipeline.issues.length ? (
        <ul className="shrink-0 rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 wrap-anywhere text-xs">
          {pipeline.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      ) : null}
      <div className="grid min-w-0 flex-1 auto-rows-max grid-cols-[minmax(0,1fr)] gap-3 @3xl:min-h-0 @3xl:auto-rows-fr @3xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border/60">
          <div className="min-h-[280px] flex-1">
            <LoomGraph
              graph={pipeline.graph}
              selected={step?.id}
              onSelect={(id) => setPicked(id ? { ref: pipeline.ref, id } : null)}
            />
          </div>
          {step ? (
            <aside
              className="max-h-48 shrink-0 space-y-2 overflow-auto border-border/60 border-t p-3 wrap-anywhere"
              data-testid="loom-preview-step"
            >
              <div>
                <h3 className="font-semibold text-sm">{step.description || step.id}</h3>
                <p className="text-muted-foreground text-xs">
                  {step.description && step.description !== step.id ? (
                    <code>{step.id} · </code>
                  ) : null}
                  {t(`loom.nodeType.${step.type}`, { defaultValue: step.type })}
                </p>
              </div>
              <LoomStepRoutes graph={pipeline.graph} id={step.id} />
            </aside>
          ) : null}
        </div>
        <form
          className="flex min-w-0 flex-col gap-3 rounded-lg border border-border/60 p-3 wrap-anywhere text-sm @3xl:min-h-0 @3xl:overflow-y-auto"
          onSubmit={(event) => {
            event.preventDefault();
            if (canRun) start();
          }}
        >
          {pipeline.inputs.length === 0 ? (
            <p className="text-muted-foreground text-xs">{t('loom.start.noInputs')}</p>
          ) : null}
          {fields.map(({ input, raw, value }, index) => {
            const id = `${formId}-input-${index}`;
            const invalid = value === INVALID_INPUT;
            const descriptionId = input.description ? `${id}-description` : undefined;
            const errorId = invalid ? `${id}-error` : undefined;
            const fieldProps = {
              id,
              'aria-invalid': invalid || undefined,
              'aria-describedby': [descriptionId, errorId].filter(Boolean).join(' ') || undefined,
            };
            const setValue = (next: string | boolean) =>
              setValues((v) => ({ ...v, [input.name]: next }));
            const structured = input.type === 'object' || input.type === 'array';
            return (
              <div key={input.name} className="flex flex-col gap-1">
                <label htmlFor={id} className="text-xs font-medium">
                  {input.name}
                  {input.required ? ' *' : ''}
                  <span className="ml-1 font-normal text-muted-foreground">{input.type}</span>
                </label>
                {input.type === 'boolean' ? (
                  <input
                    {...fieldProps}
                    type="checkbox"
                    className="h-4 w-4"
                    checked={raw === true}
                    onChange={(e) => setValue(e.target.checked)}
                  />
                ) : structured || (input.type === 'string' && input.name === 'task') ? (
                  <textarea
                    {...fieldProps}
                    aria-required={input.required || undefined}
                    className={`${INPUT_CLASS} min-h-24 py-1.5${structured ? ' font-mono' : ''}`}
                    placeholder={structured ? (input.type === 'object' ? '{}' : '[]') : undefined}
                    spellCheck={structured ? false : undefined}
                    value={String(raw)}
                    onChange={(e) => setValue(e.target.value)}
                  />
                ) : (
                  <input
                    {...fieldProps}
                    aria-required={input.required || undefined}
                    className={`${INPUT_CLASS} h-9 pointer-coarse:h-11`}
                    value={String(raw)}
                    onChange={(e) => setValue(e.target.value)}
                  />
                )}
                {input.description ? (
                  <span id={descriptionId} className="text-xs text-muted-foreground">
                    {input.description}
                  </span>
                ) : null}
                {invalid ? (
                  <p id={errorId} className="text-xs text-destructive">
                    {t('loom.start.invalidInput', { type: input.type })}
                  </p>
                ) : null}
              </div>
            );
          })}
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
            className="shrink-0 pointer-coarse:min-h-11"
            disabled={!canRun}
          >
            <Play className="h-3.5 w-3.5" />
            {t('loom.start.run')}
          </Button>
        </form>
      </div>
    </div>
  );
}
