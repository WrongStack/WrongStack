import {
  type EditEdge,
  type EditModel,
  INPUT_TYPES,
  type InputDef,
  type InputType,
  NODE_TYPES,
  type NodeType,
  nodeFields,
} from '@wrongstack/loom/edit';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { type FieldContext, FieldEditor, getPath, INPUT_CLASS, TemplateArea } from './loom-fields';

/** One change to the pipeline the inspector asks for; LoomEditor applies it to the YAML. */
export type EditOp =
  | { op: 'node.field'; id: string; key: string; value: unknown }
  | { op: 'node.rename'; from: string; to: string }
  | { op: 'node.remove'; id: string }
  | { op: 'edge.set'; index: number; patch: Partial<Omit<EditEdge, 'index'>> }
  | { op: 'edge.remove'; index: number }
  | { op: 'edge.move'; index: number; to: number }
  | { op: 'meta'; key: 'id' | 'title' | 'description' | 'tags' | 'entry'; value: unknown }
  | { op: 'input.set'; name: string; def: InputDef | undefined }
  | { op: 'input.rename'; from: string; to: string }
  | { op: 'var.set'; name: string; value: unknown };

const NODE_ID = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-border/60 border-b pb-3 last:border-b-0">
      <h3 className="font-semibold text-muted-foreground text-xs uppercase tracking-wide">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Issues the validator reported under `prefix` (e.g. `nodes.review`). */
function IssueList({ issues }: { issues: { severity: string; path: string; message: string }[] }) {
  if (!issues.length) return null;
  const onlyWarnings = issues.every((issue) => issue.severity === 'warning');
  return (
    <ul
      className={cn(
        'flex flex-col gap-0.5 rounded-md border px-2 py-1 text-xs',
        onlyWarnings ? 'border-amber-500/40 bg-amber-500/5' : 'border-red-500/40 bg-red-500/5',
      )}
    >
      {issues.map((issue) => (
        <li
          key={`${issue.path}:${issue.message}`}
          className={issue.severity === 'warning' ? 'text-amber-700 dark:text-amber-300' : ''}
        >
          <span className="font-mono">{issue.path}</span> {issue.message}
        </li>
      ))}
    </ul>
  );
}

export function NodeInspector({
  id,
  model,
  ctx,
  issues,
  apply,
  readOnly,
}: {
  id: string;
  model: EditModel;
  ctx: FieldContext;
  issues: { severity: string; path: string; message: string }[];
  apply: (op: EditOp) => void;
  readOnly: boolean;
}) {
  const { t } = useAppTranslation('activity');
  const node = model.nodes[id] ?? {};
  const type = (NODE_TYPES as readonly string[]).includes(String(node['type']))
    ? (node['type'] as NodeType)
    : null;
  const [name, setName] = useState(id);
  const rename = () => {
    const next = name.trim();
    if (next && next !== id && NODE_ID.test(next) && !model.nodes[next]) {
      apply({ op: 'node.rename', from: id, to: next });
    } else setName(id);
  };
  const outgoing = model.edges.filter((e) => e.from === id);
  return (
    <fieldset disabled={readOnly} className="flex flex-col gap-3">
      <Section title={t('loom.editor.node')}>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium">{t('loom.editor.nodeId')}</span>
          <input
            className={cn(INPUT_CLASS, 'font-mono text-xs')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={rename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') rename();
            }}
          />
        </label>
        <div className="text-muted-foreground text-xs">
          {t('loom.editor.type')}: <span className="font-mono">{String(node['type'])}</span>
        </div>
        <IssueList issues={issues} />
      </Section>
      {type ? (
        <Section title={t('loom.editor.settings')}>
          {nodeFields(type).map((spec) => (
            <FieldEditor
              key={spec.key}
              spec={spec}
              value={getPath(node, spec.key)}
              ctx={{ ...ctx, provider: String(node['provider'] ?? '') }}
              onChange={(value) => apply({ op: 'node.field', id, key: spec.key, value })}
            />
          ))}
        </Section>
      ) : null}
      {outgoing.length ? (
        <Section title={t('loom.editor.routes')}>
          <p className="text-[11px] text-muted-foreground">{t('loom.editor.routesHint')}</p>
          {outgoing.map((edge) => (
            <EdgeRow key={edge.index} edge={edge} model={model} apply={apply} />
          ))}
        </Section>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit text-red-600"
        onClick={() => apply({ op: 'node.remove', id })}
      >
        <Trash2 className="h-3.5 w-3.5" />
        {t('loom.editor.removeNode')}
      </Button>
    </fieldset>
  );
}

/** One outgoing route: its guard, order and loop bound. */
function EdgeRow({
  edge,
  model,
  apply,
}: {
  edge: EditEdge;
  model: EditModel;
  apply: (op: EditOp) => void;
}) {
  const { t } = useAppTranslation('activity');
  const total = model.edges.length;
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border/60 p-2">
      <div className="flex items-center gap-1 text-xs">
        <span className="font-mono">→ {edge.to}</span>
        <span className="ml-auto flex gap-0.5">
          <button
            type="button"
            className="p-0.5 hover:text-primary disabled:opacity-40"
            disabled={edge.index === 0}
            aria-label={t('loom.editor.moveUp')}
            onClick={() => apply({ op: 'edge.move', index: edge.index, to: edge.index - 1 })}
          >
            <ArrowUp className="h-3 w-3" />
          </button>
          <button
            type="button"
            className="p-0.5 hover:text-primary disabled:opacity-40"
            disabled={edge.index >= total - 1}
            aria-label={t('loom.editor.moveDown')}
            onClick={() => apply({ op: 'edge.move', index: edge.index, to: edge.index + 1 })}
          >
            <ArrowDown className="h-3 w-3" />
          </button>
          <button
            type="button"
            className="p-0.5 hover:text-red-600"
            aria-label={t('loom.editor.remove')}
            onClick={() => apply({ op: 'edge.remove', index: edge.index })}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </span>
      </div>
      <EdgeFields edge={edge} model={model} apply={apply} />
    </div>
  );
}

function EdgeFields({
  edge,
  model,
  apply,
}: {
  edge: EditEdge;
  model: EditModel;
  apply: (op: EditOp) => void;
}) {
  const { t } = useAppTranslation('activity');
  const targets = [...Object.keys(model.nodes), 'end.success', 'end.failure'];
  const loop = edge.loop;
  return (
    <div className="flex flex-col gap-1 text-xs">
      <label className="flex flex-col gap-0.5">
        <span>{t('loom.editor.when')}</span>
        <input
          className={cn(INPUT_CLASS, 'font-mono text-xs')}
          defaultValue={edge.when ?? ''}
          key={`${edge.index}:${edge.when ?? ''}`}
          placeholder={t('loom.editor.always')}
          onBlur={(e) =>
            apply({ op: 'edge.set', index: edge.index, patch: { when: e.target.value.trim() } })
          }
        />
      </label>
      <label className="flex items-center gap-1">
        <input
          type="checkbox"
          checked={loop !== undefined}
          onChange={(e) =>
            apply({
              op: 'edge.set',
              index: edge.index,
              patch: { loop: e.target.checked ? { max: 3 } : undefined },
            })
          }
        />
        {t('loom.editor.loop')}
      </label>
      {loop ? (
        <div className="grid grid-cols-3 gap-1">
          <label className="flex flex-col gap-0.5">
            <span>{t('loom.editor.loopMax')}</span>
            <input
              className={cn(INPUT_CLASS, 'text-xs')}
              defaultValue={String(loop.max)}
              key={`${edge.index}:max:${loop.max}`}
              onBlur={(e) => {
                const raw = e.target.value.trim();
                const max = /^\d+$/.test(raw) ? Number(raw) : raw;
                if (raw)
                  apply({ op: 'edge.set', index: edge.index, patch: { loop: { ...loop, max } } });
              }}
            />
          </label>
          {(['onExhausted', 'onStall'] as const).map((key) => (
            <label key={key} className="flex flex-col gap-0.5">
              <span>{t(`loom.editor.${key}`)}</span>
              <select
                className={cn(INPUT_CLASS, 'text-xs')}
                value={loop[key] ?? ''}
                onChange={(e) => {
                  const next = { ...loop };
                  if (e.target.value) next[key] = e.target.value;
                  else delete next[key];
                  apply({ op: 'edge.set', index: edge.index, patch: { loop: next } });
                }}
              >
                <option value="">end.failure</option>
                {targets.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A selected edge, alone (clicked on the canvas). */
export function EdgeInspector({
  edge,
  model,
  apply,
  readOnly,
}: {
  edge: EditEdge;
  model: EditModel;
  apply: (op: EditOp) => void;
  readOnly: boolean;
}) {
  const { t } = useAppTranslation('activity');
  return (
    <fieldset disabled={readOnly} className="flex flex-col gap-3">
      <Section title={t('loom.editor.edge')}>
        <div className="font-mono text-xs">
          {edge.from} → {edge.to}
        </div>
        <EdgeFields edge={edge} model={model} apply={apply} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit text-red-600"
          onClick={() => apply({ op: 'edge.remove', index: edge.index })}
        >
          <Trash2 className="h-3.5 w-3.5" />
          {t('loom.editor.removeEdge')}
        </Button>
      </Section>
    </fieldset>
  );
}

/** The pipeline itself: title, description, tags, entry, inputs and variables. */
export function PipelineInspector({
  model,
  ctx,
  issues,
  apply,
  readOnly,
}: {
  model: EditModel;
  ctx: FieldContext;
  issues: { severity: string; path: string; message: string }[];
  apply: (op: EditOp) => void;
  readOnly: boolean;
}) {
  const { t } = useAppTranslation('activity');
  const [newInput, setNewInput] = useState('');
  return (
    <fieldset disabled={readOnly} className="flex flex-col gap-3">
      <Section title={t('loom.editor.pipeline')}>
        <IssueList issues={issues} />
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium">{t('loom.editor.pipelineId')}</span>
          <input
            className={cn(INPUT_CLASS, 'font-mono text-xs')}
            defaultValue={model.id}
            key={model.id}
            onBlur={(e) => {
              const id = e.target.value.trim();
              if (id && id !== model.id) apply({ op: 'meta', key: 'id', value: id });
            }}
          />
        </label>
        {(['title', 'description'] as const).map((key) => (
          <div key={key} className="flex flex-col gap-1 text-xs">
            <span className="font-medium">{t(`loom.editor.${key}`)}</span>
            {key === 'title' ? (
              <input
                className={INPUT_CLASS}
                value={model[key] ?? ''}
                onChange={(e) => apply({ op: 'meta', key, value: e.target.value || undefined })}
              />
            ) : (
              <TemplateArea
                value={model[key]}
                scope={[]}
                rows={2}
                onChange={(value) => apply({ op: 'meta', key, value })}
              />
            )}
          </div>
        ))}
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium">{t('loom.editor.tags')}</span>
          <input
            className={INPUT_CLASS}
            defaultValue={model.tags.join(', ')}
            key={model.tags.join(',')}
            onBlur={(e) =>
              apply({
                op: 'meta',
                key: 'tags',
                value: e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium">{t('loom.editor.entry')}</span>
          <select
            className={INPUT_CLASS}
            value={model.entry ?? ''}
            onChange={(e) =>
              apply({ op: 'meta', key: 'entry', value: e.target.value || undefined })
            }
          >
            <option value="">{t('loom.editor.entryFirst')}</option>
            {ctx.nodes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </Section>
      <Section title={t('loom.editor.inputs')}>
        <p className="text-[11px] text-muted-foreground">{t('loom.editor.inputsHint')}</p>
        {Object.entries(model.inputs).map(([name, def]) => (
          <InputRow key={name} name={name} def={def} apply={apply} />
        ))}
        <div className="flex gap-1">
          <input
            className={cn(INPUT_CLASS, 'font-mono text-xs')}
            placeholder={t('loom.editor.inputName')}
            value={newInput}
            onChange={(e) => setNewInput(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!NODE_ID.test(newInput.trim()) || newInput.trim() in model.inputs}
            onClick={() => {
              apply({ op: 'input.set', name: newInput.trim(), def: { type: 'string' } });
              setNewInput('');
            }}
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </div>
      </Section>
    </fieldset>
  );
}

function InputRow({
  name,
  def,
  apply,
}: {
  name: string;
  def: InputDef;
  apply: (op: EditOp) => void;
}) {
  const { t } = useAppTranslation('activity');
  const set = (patch: Partial<InputDef>) => {
    const next = { ...def, ...patch } as InputDef & Record<string, unknown>;
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    apply({ op: 'input.set', name, def: next });
  };
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border/60 p-2 text-xs">
      <div className="flex items-center gap-1">
        <input
          className={cn(INPUT_CLASS, 'font-mono text-xs')}
          defaultValue={name}
          aria-label={t('loom.editor.inputName')}
          onBlur={(e) => {
            const next = e.target.value.trim();
            if (next && next !== name && NODE_ID.test(next)) {
              apply({ op: 'input.rename', from: name, to: next });
            }
          }}
        />
        <select
          className={cn(INPUT_CLASS, 'w-28 text-xs')}
          value={def.type}
          aria-label={t('loom.editor.type')}
          onChange={(e) => set({ type: e.target.value as InputType, default: undefined })}
        >
          {INPUT_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="p-1 text-muted-foreground hover:text-red-600"
          aria-label={t('loom.editor.remove')}
          onClick={() => apply({ op: 'input.set', name, def: undefined })}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <label className="flex items-center gap-1">
        <input
          type="checkbox"
          checked={def.required === true}
          onChange={(e) => set({ required: e.target.checked ? true : undefined })}
        />
        {t('loom.editor.required')}
      </label>
      <input
        className={cn(INPUT_CLASS, 'text-xs')}
        placeholder={t('loom.editor.default')}
        defaultValue={
          def.default === undefined
            ? ''
            : typeof def.default === 'string'
              ? def.default
              : JSON.stringify(def.default)
        }
        key={`${name}:${JSON.stringify(def.default)}:${def.type}`}
        onBlur={(e) => {
          const raw = e.target.value;
          if (!raw) return set({ default: undefined });
          if (def.type === 'string' || def.type === 'profile') return set({ default: raw });
          try {
            set({ default: JSON.parse(raw) });
          } catch {
            set({ default: raw });
          }
        }}
      />
      <input
        className={cn(INPUT_CLASS, 'text-xs')}
        placeholder={t('loom.editor.inputDescription')}
        defaultValue={def.description ?? ''}
        key={`${name}:d:${def.description ?? ''}`}
        onBlur={(e) => set({ description: e.target.value || undefined })}
      />
    </div>
  );
}
