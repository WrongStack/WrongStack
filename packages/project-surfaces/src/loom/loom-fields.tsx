import type { FieldSpec } from '@wrongstack/loom/edit';
import type { LoomCatalogView, LoomLibraryEntry } from '@wrongstack/webui-protocol';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { ChipMultiSelect } from '../ui/ChipMultiSelect';

/**
 * Form controls for the Loom inspector, one per field kind (`FieldKind` in
 * `@wrongstack/loom/edit`). Every control reports `undefined` for "not set",
 * which removes the key from the YAML.
 */

export interface FieldContext {
  catalog: LoomCatalogView | null;
  library: LoomLibraryEntry[];
  /** `{{ }}` names in scope: inputs.x, vars.y, node.output... */
  scope: string[];
  /** Node ids of this pipeline, for node pickers. */
  nodes: string[];
  /** The provider chosen on the same item (for the model list). */
  provider?: string | undefined;
}

export const INPUT_CLASS =
  'h-8 w-full rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring';
export const AREA_CLASS =
  'min-h-[72px] w-full rounded-md border border-input bg-background px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-ring';

export function getPath(value: Record<string, unknown>, path: string): unknown {
  let current: unknown = value;
  for (const key of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function asText(value: unknown): string {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** A text box that edits a string and reports `undefined` when emptied. */
function TextInput({
  value,
  onChange,
  mono,
  placeholder,
  id,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
  mono?: boolean | undefined;
  placeholder?: string | undefined;
  id?: string | undefined;
}) {
  return (
    <input
      id={id}
      className={cn(INPUT_CLASS, mono && 'font-mono text-xs')}
      value={asText(value)}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
    />
  );
}

/** A textarea with an "insert" menu of the `{{ }}` names in scope. */
export function TemplateArea({
  value,
  onChange,
  scope,
  mono,
  rows = 4,
  id,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
  scope: string[];
  mono?: boolean | undefined;
  rows?: number | undefined;
  id?: string | undefined;
}) {
  const { t } = useAppTranslation('activity');
  const text = asText(value);
  return (
    <div className="flex flex-col gap-1">
      <textarea
        id={id}
        rows={rows}
        className={cn(AREA_CLASS, mono && 'font-mono text-xs')}
        value={text}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      />
      {scope.length ? (
        <select
          className="h-7 w-fit rounded border border-input bg-background px-1 text-xs"
          value=""
          aria-label={t('loom.editor.insert')}
          onChange={(e) => {
            if (e.target.value) onChange(`${text}{{ ${e.target.value} }}`);
          }}
        >
          <option value="">{t('loom.editor.insert')}</option>
          {scope.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

/** JSON text, applied once it parses. */
function JsonArea({ value, onChange }: { value: unknown; onChange: (v: unknown) => void }) {
  const { t } = useAppTranslation('activity');
  const [draft, setDraft] = useState(() =>
    value === undefined ? '' : JSON.stringify(value, null, 2),
  );
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setDraft(value === undefined ? '' : JSON.stringify(value, null, 2));
  }, [value]);
  return (
    <div className="flex flex-col gap-1">
      <textarea
        rows={5}
        className={cn(AREA_CLASS, 'font-mono text-xs', bad && 'border-destructive')}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (!draft.trim()) {
            setBad(false);
            onChange(undefined);
            return;
          }
          try {
            onChange(JSON.parse(draft));
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
      />
      {bad ? <span className="text-destructive text-xs">{t('loom.editor.badJson')}</span> : null}
    </div>
  );
}

/** name → value rows; values are templates. */
function MapEditor({
  value,
  onChange,
  scope,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
  scope: string[];
}) {
  const { t } = useAppTranslation('activity');
  const entries = Object.entries(
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {},
  );
  const commit = (next: [string, unknown][]) =>
    onChange(next.length ? Object.fromEntries(next) : undefined);
  return (
    <div className="flex flex-col gap-1">
      {entries.map(([key, v], i) => (
        <div key={`${i}:${key}`} className="flex items-start gap-1">
          <input
            className={cn(INPUT_CLASS, 'w-28 shrink-0 font-mono text-xs')}
            defaultValue={key}
            aria-label={t('loom.editor.name')}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (!name || name === key) return;
              commit(entries.map(([k, val]) => (k === key ? [name, val] : [k, val])));
            }}
          />
          <input
            className={cn(INPUT_CLASS, 'font-mono text-xs')}
            value={asText(v)}
            aria-label={t('loom.editor.value')}
            list={scope.length ? 'loom-scope' : undefined}
            onChange={(e) =>
              commit(entries.map(([k, val]) => [k, k === key ? e.target.value : val]))
            }
          />
          <button
            type="button"
            className="p-1 text-muted-foreground hover:text-destructive"
            aria-label={t('loom.editor.remove')}
            onClick={() => commit(entries.filter(([k]) => k !== key))}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="flex w-fit items-center gap-1 text-primary text-xs hover:underline"
        onClick={() => {
          let n = entries.length + 1;
          while (entries.some(([k]) => k === `name${n}`)) n += 1;
          commit([...entries, [`name${n}`, '']]);
        }}
      >
        <Plus className="h-3 w-3" />
        {t('loom.editor.addRow')}
      </button>
    </div>
  );
}

type PropType = 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object' | 'enum';

interface PropRow {
  name: string;
  type: PropType;
  values: string;
  required: boolean;
}

/** The rows a schema builder can show, or null when the schema is beyond it. */
function rowsOf(schema: unknown): PropRow[] | null {
  if (schema === undefined) return [];
  if (!schema || typeof schema !== 'object') return null;
  const s = schema as Record<string, unknown>;
  if (s['type'] !== 'object') return null;
  const props = (s['properties'] ?? {}) as Record<string, Record<string, unknown>>;
  const required = new Set(Array.isArray(s['required']) ? (s['required'] as string[]) : []);
  const rows: PropRow[] = [];
  for (const [name, def] of Object.entries(props)) {
    if (!def || typeof def !== 'object') return null;
    if (Array.isArray(def['enum'])) {
      rows.push({
        name,
        type: 'enum',
        values: def['enum'].join(', '),
        required: required.has(name),
      });
    } else if (typeof def['type'] === 'string') {
      rows.push({ name, type: def['type'] as PropType, values: '', required: required.has(name) });
    } else return null;
  }
  return rows;
}

function schemaOf(rows: PropRow[]): Record<string, unknown> | undefined {
  if (!rows.length) return undefined;
  const properties: Record<string, unknown> = {};
  for (const row of rows) {
    properties[row.name] =
      row.type === 'enum'
        ? {
            enum: row.values
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean),
          }
        : row.type === 'array'
          ? { type: 'array', items: { type: 'string' } }
          : { type: row.type };
  }
  const required = rows.filter((r) => r.required).map((r) => r.name);
  return { type: 'object', ...(required.length ? { required } : {}), properties };
}

/** A JSON Schema builder for structured output: one row per property. */
export function SchemaBuilder({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const { t } = useAppTranslation('activity');
  const rows = rowsOf(value);
  const [raw, setRaw] = useState(rows === null);
  if (raw || rows === null) {
    return (
      <div className="flex flex-col gap-1">
        <JsonArea value={value} onChange={onChange} />
        {rows !== null ? (
          <button
            type="button"
            className="w-fit text-primary text-xs hover:underline"
            onClick={() => setRaw(false)}
          >
            {t('loom.editor.schemaForm')}
          </button>
        ) : null}
      </div>
    );
  }
  const commit = (next: PropRow[]) => onChange(schemaOf(next));
  const types: PropType[] = ['string', 'number', 'integer', 'boolean', 'array', 'object', 'enum'];
  return (
    <div className="flex flex-col gap-1">
      {rows.map((row, i) => (
        <div key={`${i}:${row.name}`} className="flex flex-wrap items-center gap-1">
          <input
            className={cn(INPUT_CLASS, 'w-28 font-mono text-xs')}
            defaultValue={row.name}
            aria-label={t('loom.editor.name')}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (name && name !== row.name)
                commit(rows.map((r, j) => (j === i ? { ...r, name } : r)));
            }}
          />
          <select
            className="h-8 rounded-md border border-input bg-background px-1 text-xs"
            value={row.type}
            aria-label={t('loom.editor.type')}
            onChange={(e) =>
              commit(rows.map((r, j) => (j === i ? { ...r, type: e.target.value as PropType } : r)))
            }
          >
            {types.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
          {row.type === 'enum' ? (
            <input
              className={cn(INPUT_CLASS, 'w-36 text-xs')}
              defaultValue={row.values}
              placeholder="pass, fix"
              aria-label={t('loom.editor.values')}
              onBlur={(e) =>
                commit(rows.map((r, j) => (j === i ? { ...r, values: e.target.value } : r)))
              }
            />
          ) : null}
          <label className="flex items-center gap-1 text-xs">
            <input
              type="checkbox"
              checked={row.required}
              onChange={(e) =>
                commit(rows.map((r, j) => (j === i ? { ...r, required: e.target.checked } : r)))
              }
            />
            {t('loom.editor.required')}
          </label>
          <button
            type="button"
            className="p-1 text-muted-foreground hover:text-destructive"
            aria-label={t('loom.editor.remove')}
            onClick={() => commit(rows.filter((_, j) => j !== i))}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <div className="flex gap-3">
        <button
          type="button"
          className="flex items-center gap-1 text-primary text-xs hover:underline"
          onClick={() => {
            let n = rows.length + 1;
            while (rows.some((r) => r.name === `field${n}`)) n += 1;
            commit([...rows, { name: `field${n}`, type: 'string', values: '', required: true }]);
          }}
        >
          <Plus className="h-3 w-3" />
          {t('loom.editor.addField')}
        </button>
        <button
          type="button"
          className="text-muted-foreground text-xs hover:underline"
          onClick={() => setRaw(true)}
        >
          {t('loom.editor.schemaJson')}
        </button>
      </div>
    </div>
  );
}

function refsOf(library: LoomLibraryEntry[], kind: LoomLibraryEntry['kind']): string[] {
  return library.filter((e) => e.kind === kind).map((e) => e.ref);
}

/** A library reference: pick one, or type a template. */
function RefPicker({
  value,
  onChange,
  refs,
  promptRefs,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
  refs: string[];
  /** Prompt refs are written `tier:prompts/id`. */
  promptRefs?: boolean | undefined;
}) {
  const { t } = useAppTranslation('activity');
  const options = promptRefs
    ? refs.map((r) => {
        const [tier, id] = r.split(':');
        return `${tier}:prompts/${id}`;
      })
    : refs;
  const text = asText(value);
  // A ref written without its tier still names the option with it.
  const match = options.find((o) => o === text || o.slice(o.indexOf(':') + 1) === text);
  return (
    <div className="flex flex-col gap-1">
      <select
        className={cn(INPUT_CLASS, 'text-xs')}
        value={match ?? ''}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">{t('loom.editor.pick')}</option>
        {options.map((ref) => (
          <option key={ref} value={ref}>
            {ref}
          </option>
        ))}
      </select>
      {!match ? (
        <TextInput value={value} onChange={onChange} mono placeholder="{{ inputs.profile }}" />
      ) : null}
    </div>
  );
}

/** A prompt: a library prompt, or text written here. */
function PromptField({
  value,
  onChange,
  ctx,
}: {
  value: unknown;
  onChange: (v: unknown) => void;
  ctx: FieldContext;
}) {
  const { t } = useAppTranslation('activity');
  const text = asText(value);
  const isRef = /^((bundled|user|project):)?prompts\/[a-z0-9][a-z0-9._-]*$/.test(text.trim());
  const [library, setLibrary] = useState(isRef);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-2 text-xs">
        <button
          type="button"
          className={cn('rounded px-2 py-0.5', !library ? 'bg-accent' : 'hover:bg-accent/60')}
          onClick={() => setLibrary(false)}
        >
          {t('loom.editor.inline')}
        </button>
        <button
          type="button"
          className={cn('rounded px-2 py-0.5', library ? 'bg-accent' : 'hover:bg-accent/60')}
          onClick={() => setLibrary(true)}
        >
          {t('loom.editor.fromLibrary')}
        </button>
      </div>
      {library ? (
        <RefPicker
          value={value}
          onChange={onChange}
          refs={refsOf(ctx.library, 'prompt')}
          promptRefs
        />
      ) : (
        <TemplateArea value={isRef ? '' : value} onChange={onChange} scope={ctx.scope} rows={6} />
      )}
    </div>
  );
}

function chipOptions(values: string[]) {
  return values.map((value) => ({ value, label: value }));
}

/** One inspector field: label, hint and the control for its kind. */
export function FieldEditor({
  spec,
  value,
  onChange,
  ctx,
}: {
  spec: FieldSpec;
  value: unknown;
  onChange: (v: unknown) => void;
  ctx: FieldContext;
}) {
  const { t } = useAppTranslation('activity');
  const id = `loom-field-${spec.key.replace(/\./g, '-')}`;
  const label = t(`loom.field.${spec.key.replace(/\./g, '_')}`, { defaultValue: spec.label });
  let control: React.ReactNode;
  switch (spec.kind) {
    case 'text':
      control = <TextInput id={id} value={value} onChange={onChange} />;
      break;
    case 'expression':
      control = <TextInput id={id} value={value} onChange={onChange} mono />;
      break;
    case 'template':
      control = <TemplateArea id={id} value={value} onChange={onChange} scope={ctx.scope} />;
      break;
    case 'code':
      control = <TemplateArea id={id} value={value} onChange={onChange} scope={[]} mono rows={5} />;
      break;
    case 'number':
      control = (
        <input
          id={id}
          type="number"
          className={INPUT_CLASS}
          value={typeof value === 'number' ? value : asText(value)}
          onChange={(e) => {
            const n = e.target.value === '' ? undefined : Number(e.target.value);
            onChange(n === undefined || Number.isNaN(n) ? undefined : n);
          }}
        />
      );
      break;
    case 'boolean':
      control = (
        <input
          id={id}
          type="checkbox"
          className="h-4 w-4"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked ? true : undefined)}
        />
      );
      break;
    case 'enum':
      control = (
        <select
          id={id}
          className={INPUT_CLASS}
          value={asText(value)}
          onChange={(e) => onChange(e.target.value || undefined)}
        >
          <option value="">{spec.required ? t('loom.editor.pick') : '—'}</option>
          {(spec.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
      break;
    case 'list':
      control = (
        <ChipMultiSelect
          options={chipOptions(Array.isArray(value) ? (value as string[]) : [])}
          selected={Array.isArray(value) ? (value as string[]) : []}
          onChange={(next) => onChange(next.length ? next : undefined)}
          placeholder={t('loom.editor.listPlaceholder')}
        />
      );
      break;
    case 'tools':
    case 'skills': {
      const all = spec.kind === 'tools' ? (ctx.catalog?.tools ?? []) : (ctx.catalog?.skills ?? []);
      control = (
        <ChipMultiSelect
          options={chipOptions(all)}
          selected={Array.isArray(value) ? (value as string[]) : []}
          onChange={(next) => onChange(next.length ? next : undefined)}
          emptyLabel={t('loom.editor.catalogEmpty')}
        />
      );
      break;
    }
    case 'map':
      control = <MapEditor value={value} onChange={onChange} scope={ctx.scope} />;
      break;
    case 'schema':
      control = <SchemaBuilder value={value} onChange={onChange} />;
      break;
    case 'json':
      control = <JsonArea value={value} onChange={onChange} />;
      break;
    case 'profile':
      control = (
        <RefPicker value={value} onChange={onChange} refs={refsOf(ctx.library, 'profile')} />
      );
      break;
    case 'pipeline':
      control = (
        <RefPicker value={value} onChange={onChange} refs={refsOf(ctx.library, 'pipeline')} />
      );
      break;
    case 'prompt':
      control = <PromptField value={value} onChange={onChange} ctx={ctx} />;
      break;
    case 'provider':
      // With no saved providers there is nothing to pick: type the id.
      control = !ctx.catalog?.providers.length ? (
        <TextInput id={id} value={value} onChange={onChange} mono />
      ) : (
        <select
          id={id}
          className={INPUT_CLASS}
          value={asText(value)}
          onChange={(e) => onChange(e.target.value || undefined)}
        >
          <option value="">{t('loom.editor.defaultModel')}</option>
          {(ctx.catalog?.providers ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.id}
            </option>
          ))}
        </select>
      );
      break;
    case 'model': {
      const models = ctx.catalog?.providers.find((p) => p.id === ctx.provider)?.models ?? [];
      control = models.length ? (
        <select
          id={id}
          className={INPUT_CLASS}
          value={asText(value)}
          onChange={(e) => onChange(e.target.value || undefined)}
        >
          <option value="">{t('loom.editor.defaultModel')}</option>
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      ) : (
        <TextInput id={id} value={value} onChange={onChange} mono />
      );
      break;
    }
    case 'node':
      control = (
        <select
          id={id}
          className={INPUT_CLASS}
          value={asText(value)}
          onChange={(e) => onChange(e.target.value || undefined)}
        >
          <option value="">—</option>
          {[...ctx.nodes, 'end.success', 'end.failure'].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      );
      break;
    default:
      control = <JsonArea value={value} onChange={onChange} />;
  }
  return (
    <div className="flex flex-col gap-1" data-field={spec.key}>
      <label htmlFor={id} className="font-medium text-xs">
        {label}
        {spec.required ? ' *' : ''}
      </label>
      {control}
      {spec.hint ? (
        <span className="text-[11px] text-muted-foreground">
          {t(`loom.hint.${spec.key.replace(/\./g, '_')}`, { defaultValue: spec.hint })}
        </span>
      ) : null}
    </div>
  );
}
