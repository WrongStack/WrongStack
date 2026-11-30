import type { ArchitectureDecisionCheck } from '@wrongstack/core/storage';
import { Plus, Trash2 } from 'lucide-react';
import { useAppTranslation } from '../lib/i18n';

const KINDS = ['file_exists', 'contains_text', 'excludes_text', 'json_equals'] as const;
const VALUE_TYPES = ['string', 'number', 'boolean', 'null'] as const;
/** The engine keeps at most this many checks per decision. */
const MAX_CHECKS = 16;

const field =
  'w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * The read-only checks a decision declares: a file that must exist, text it must or must not
 * contain, or a JSON value it must hold. They run against accepted decisions only.
 */
export function AdrChecksEditor({
  checks,
  onChange,
  disabled,
}: {
  checks: ArchitectureDecisionCheck[];
  onChange: (checks: ArchitectureDecisionCheck[]) => void;
  disabled: boolean;
}) {
  const { t } = useAppTranslation();
  const update = (index: number, check: ArchitectureDecisionCheck) =>
    onChange(checks.map((current, i) => (i === index ? check : current)));
  const add = () => {
    let number = 1;
    while (checks.some((check) => check.id === `check_${number}`)) number++;
    onChange([...checks, { id: `check_${number}`, path: '', kind: 'file_exists' }]);
  };
  return (
    <fieldset
      className="space-y-3 rounded-xl border border-border bg-card/40 p-4"
      disabled={disabled}
    >
      <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {t('activity:adr.checks.title')}
      </legend>
      <p className="text-xs text-muted-foreground">{t('activity:adr.checks.help')}</p>
      {checks.map((check, index) => (
        <div
          key={index}
          className="grid gap-2 rounded-lg border border-border/70 bg-background/60 p-3 @md:grid-cols-2"
        >
          <label className="block space-y-1 text-xs">
            <span>{t('activity:adr.checks.name')}</span>
            <input
              className={field}
              value={check.id}
              maxLength={80}
              required
              onChange={(event) => update(index, { ...check, id: event.target.value })}
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span>{t('activity:adr.checks.kind')}</span>
            <select
              aria-label={t('activity:adr.checks.kind')}
              className={field}
              value={check.kind}
              onChange={(event) => {
                const base = { id: check.id, path: check.path };
                const kind = event.target.value as ArchitectureDecisionCheck['kind'];
                update(
                  index,
                  kind === 'file_exists'
                    ? { ...base, kind }
                    : kind === 'json_equals'
                      ? { ...base, kind, pointer: '', value: '' }
                      : { ...base, kind, text: '' },
                );
              }}
            >
              {KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`activity:adr.checks.kinds.${kind}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-xs @md:col-span-2">
            <span>{t('activity:adr.checks.path')}</span>
            <input
              className={`${field} font-mono`}
              value={check.path}
              maxLength={500}
              required
              onChange={(event) => update(index, { ...check, path: event.target.value })}
            />
          </label>
          {(check.kind === 'contains_text' || check.kind === 'excludes_text') && (
            <label className="block space-y-1 text-xs @md:col-span-2">
              <span>{t('activity:adr.checks.text')}</span>
              <textarea
                className={`${field} font-mono`}
                required
                maxLength={2000}
                value={check.text}
                onChange={(event) => update(index, { ...check, text: event.target.value })}
              />
            </label>
          )}
          {check.kind === 'json_equals' && (
            <>
              <label className="block space-y-1 text-xs">
                <span>{t('activity:adr.checks.pointer')}</span>
                <input
                  className={`${field} font-mono`}
                  maxLength={500}
                  value={check.pointer}
                  placeholder="/packageManager"
                  onChange={(event) => update(index, { ...check, pointer: event.target.value })}
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span>{t('activity:adr.checks.valueType')}</span>
                <select
                  aria-label={t('activity:adr.checks.valueType')}
                  className={field}
                  value={check.value === null ? 'null' : typeof check.value}
                  onChange={(event) =>
                    update(index, {
                      ...check,
                      value:
                        event.target.value === 'null'
                          ? null
                          : event.target.value === 'boolean'
                            ? false
                            : event.target.value === 'number'
                              ? 0
                              : '',
                    })
                  }
                >
                  {VALUE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`activity:adr.checks.types.${type}`)}
                    </option>
                  ))}
                </select>
              </label>
              {check.value !== null &&
                (typeof check.value === 'boolean' ? (
                  <label className="block space-y-1 text-xs @md:col-span-2">
                    <span>{t('activity:adr.checks.value')}</span>
                    <select
                      aria-label={t('activity:adr.checks.value')}
                      className={field}
                      value={String(check.value)}
                      onChange={(event) =>
                        update(index, { ...check, value: event.target.value === 'true' })
                      }
                    >
                      <option value="true">true</option>
                      <option value="false">false</option>
                    </select>
                  </label>
                ) : (
                  <label className="block space-y-1 text-xs @md:col-span-2">
                    <span>{t('activity:adr.checks.value')}</span>
                    <input
                      key={typeof check.value}
                      className={`${field} font-mono`}
                      type={typeof check.value === 'number' ? 'number' : 'text'}
                      step="any"
                      maxLength={2000}
                      required={typeof check.value === 'number'}
                      value={typeof check.value === 'number' ? undefined : check.value}
                      defaultValue={typeof check.value === 'number' ? check.value : undefined}
                      onChange={(event) => {
                        if (typeof check.value === 'number') {
                          // An emptied number stays as it was until a number is typed again.
                          if (
                            event.target.value !== '' &&
                            Number.isFinite(event.target.valueAsNumber)
                          )
                            update(index, { ...check, value: event.target.valueAsNumber });
                        } else update(index, { ...check, value: event.target.value });
                      }}
                    />
                  </label>
                ))}
            </>
          )}
          <div className="@md:col-span-2">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              onClick={() => onChange(checks.filter((_, i) => i !== index))}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              {t('activity:adr.checks.remove')}
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-border px-3 py-2 text-xs hover:border-primary/40 hover:bg-accent/60 disabled:opacity-50"
        disabled={checks.length >= MAX_CHECKS}
        onClick={add}
      >
        <Plus className="size-3.5" aria-hidden="true" />
        {t('activity:adr.checks.add')}
      </button>
    </fieldset>
  );
}
