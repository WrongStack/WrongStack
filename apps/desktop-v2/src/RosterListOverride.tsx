import { useState } from 'react';
import { useDesktopText } from './desktop-i18n';
export function RosterListOverride({
  kind,
  value,
  choices,
  required = [],
  onChange,
}: {
  kind: 'tools' | 'skills' | 'capabilities';
  value: unknown;
  choices: string[];
  required?: string[];
  onChange: (value: string[] | undefined) => void;
}) {
  const { t } = useDesktopText();
  const [query, setQuery] = useState(''),
    [limit, setLimit] = useState(100);
  const selected = Array.isArray(value)
    ? value.map(String).filter((n) => !required.includes(n))
    : [];
  const items = [...new Set([...selected, ...choices])]
    .filter((name) => !required.includes(name) && name.toLowerCase().includes(query.toLowerCase()))
    .sort();
  return (
    <section className="roster-list-override">
      <h3>{t(`rosterEdit.list.${kind}`)}</h3>
      {required.length > 0 && (
        <p className="field-help">
          Required (always applied): {required.join(', ')}. Overrides below apply to optional skills
          only.
        </p>
      )}
      <label className="roster-checkbox">
        <input
          type="checkbox"
          checked={Array.isArray(value)}
          onChange={(event) => onChange(event.target.checked ? [] : undefined)}
        />
        {t(`rosterEdit.override.${kind}`)}
      </label>
      <p className="field-help">
        {Array.isArray(value)
          ? t('rosterEdit.explicitNames', { count: selected.length })
          : t('rosterEdit.catalogDefaults')}
      </p>
      {Array.isArray(value) && (
        <>
          <label>
            {t('rosterEdit.findName')}
            <input
              aria-label={t(`rosterEdit.search.${kind}`)}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setLimit(100);
              }}
            />
          </label>
          {query.trim() && !required.includes(query.trim()) && !items.includes(query.trim()) && (
            <button
              type="button"
              className="button secondary small"
              onClick={() => {
                onChange([...selected, query.trim()]);
                setQuery('');
              }}
            >
              {t('rosterEdit.addName', { name: query.trim() })}
            </button>
          )}
          <div className="roster-grant-options">
            {items.slice(0, limit).map((name) => (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={selected.includes(name)}
                  onChange={(event) =>
                    onChange(
                      event.target.checked
                        ? [...selected, name]
                        : selected.filter((entry) => entry !== name),
                    )
                  }
                />
                <span>{name}</span>
                {!choices.includes(name) && <small>{t('rosterEdit.storedCustom')}</small>}
              </label>
            ))}
          </div>
          {items.length > limit && (
            <button
              type="button"
              className="button secondary small"
              onClick={() => setLimit(limit + 100)}
            >
              {t('rosterEdit.showMore', { count: items.length - limit })}
            </button>
          )}
        </>
      )}
    </section>
  );
}
