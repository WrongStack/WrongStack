import { PencilLine } from 'lucide-react';
import { useDesktopText } from './desktop-i18n';
import type { SettingField } from './settings-fields';
import {
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
} from './ui';

/**
 * One profile setting from the field registry: a switch, a select (of words or of numbers), a
 * number in its displayed unit, or a list of lines. A field that may stay unset says what an
 * unset value means instead of reporting it missing. Its words come from the display language's
 * catalog, the registry's English when the catalog has none.
 */
export function SettingRow({
  field,
  value,
  changed = false,
  onChange,
  unavailableOptions,
}: {
  field: SettingField;
  value: unknown;
  changed?: boolean;
  onChange: (value: unknown) => void;
  /** Select options the engine cannot honor: listed, not choosable, with the reason as tooltip. */
  unavailableOptions?: ReadonlyMap<string, string> | undefined;
}) {
  const { t, i18n } = useDesktopText();
  const text = (part: string, english: string) =>
    i18n.resolvedLanguage === 'en' && (part === 'label' || part === 'description')
      ? english
      : t(`fields.${field.key}.${part}`, { defaultValue: english });
  const label = text('label', field.label);
  const optionLabel = (option: string) => {
    const own = field.optionLabels?.[option];
    return own
      ? text(`options.${option}`, own)
      : t(`options.${option}`, { defaultValue: option.charAt(0).toUpperCase() + option.slice(1) });
  };
  const id = `setting-${field.key}`;
  const options = field.options ?? [];
  // A numeric select stores a number; show the option that equals it.
  const selected = field.numeric
    ? typeof value === 'number'
      ? (options.find((option) => Number(option) === value) ?? String(value))
      : ''
    : typeof value === 'string'
      ? value
      : '';
  const unavailableReason = unavailableOptions?.get(selected);
  const description = [
    changed ? `${id}-changed` : '',
    `${id}-description`,
    value === undefined ? `${id}-unset` : '',
    unavailableReason ? `${id}-unavailable` : '',
    field.unit ? `${id}-unit` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const control = { id, 'aria-describedby': description };
  return (
    <div className={`setting-row setting-${field.kind}`} data-changed={changed}>
      <div>
        <label htmlFor={id}>{label}</label>
        {changed && (
          <span id={`${id}-changed`} className="setting-changed">
            <PencilLine size={13} aria-hidden="true" />
            {t('settings.saveBar.unsaved', { count: 1 })}
          </span>
        )}
        <p id={`${id}-description`}>{text('description', field.description)}</p>
        {value === undefined && (
          <small id={`${id}-unset`}>
            {field.unsetNote ? text('unset', field.unsetNote) : t('row.unreported')}
          </small>
        )}
        {unavailableReason && <small id={`${id}-unavailable`}>{unavailableReason}</small>}
      </div>
      <div className="setting-control">
        {field.kind === 'toggle' ? (
          <>
            {typeof value === 'boolean' && (
              <span className="setting-state" aria-hidden="true">
                {t(value ? 'options.on' : 'options.off')}
              </span>
            )}
            <Switch
              {...control}
              checked={value === true}
              aria-label={label}
              onCheckedChange={(checked) => onChange(checked)}
            />
          </>
        ) : field.kind === 'select' ? (
          // Nothing chosen shows the placeholder: Radix Select items never carry an empty value.
          <Select
            value={selected}
            onValueChange={(next) => onChange(field.numeric ? Number(next) : next)}
          >
            <SelectTrigger {...control} className="setting-select">
              <SelectValue placeholder={t('row.choose')} />
            </SelectTrigger>
            <SelectContent className="settings-choices">
              {[...new Set([...options, ...(selected ? [selected] : [])])].map((option) => (
                <SelectItem
                  key={option}
                  value={option}
                  disabled={unavailableOptions?.has(option)}
                  title={unavailableOptions?.get(option)}
                >
                  {optionLabel(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : field.kind === 'number' ? (
          <span className="settings-number">
            <Input
              {...control}
              type="number"
              min={field.min ?? 0}
              max={field.max}
              step={field.scale ? 'any' : undefined}
              required={!field.unsetNote}
              // An empty box that may stay unset reads as the engine's default, not as missing.
              placeholder={field.unsetNote ? t('limitsPolicy.engineDefault') : undefined}
              value={typeof value === 'number' ? value / (field.scale ?? 1) : ''}
              onChange={(event) =>
                onChange(
                  event.target.value === ''
                    ? undefined
                    : field.scale
                      ? Math.round(Number(event.target.value) * field.scale)
                      : Number(event.target.value),
                )
              }
            />
            {field.unit && (
              <span id={`${id}-unit`}>
                {t(`units.${field.unit}`, { defaultValue: field.unit })}
              </span>
            )}
          </span>
        ) : field.kind === 'text' || field.kind === 'secret' ? (
          <Input
            {...control}
            type={field.kind === 'secret' ? 'password' : 'text'}
            autoComplete="off"
            spellCheck={false}
            placeholder={field.placeholder && text('placeholder', field.placeholder)}
            pattern={field.pattern}
            required={field.required}
            value={typeof value === 'string' ? value : ''}
            onChange={(event) =>
              // An emptied secret means "keep the saved one": it is never read back to clear.
              onChange(
                field.kind === 'secret' && !event.target.value ? undefined : event.target.value,
              )
            }
          />
        ) : (
          <Textarea
            {...control}
            rows={5}
            value={Array.isArray(value) ? value.join('\n') : ''}
            onChange={(event) =>
              onChange(
                event.target.value
                  .split('\n')
                  .map((value) => value.trim())
                  .filter(Boolean),
              )
            }
            placeholder={t('row.lines')}
          />
        )}
      </div>
    </div>
  );
}
