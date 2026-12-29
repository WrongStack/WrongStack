import { useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import { techVersion } from './techstack-model';
import { techTitle, techWord } from './techstack-text';

/** A lockfile holds thousands of packages; drawing them all made every key press wait. */
const ROWS_PER_STEP = 200;
/** Distance to the end of the list, in pixels, at which the next rows are added. */
const NEAR_END = 400;

/** Mount it with a key of the list it shows: a new search starts from the top. */
export function TechDependencyTable({
  rows,
  selected,
  onSelect,
}: {
  rows: Record<string, unknown>[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const { t, i18n } = useDesktopText();
  const [shown, setShown] = useState(ROWS_PER_STEP);
  return (
    <div
      className="tech-table-scroll"
      onScroll={(event) => {
        const box = event.currentTarget;
        if (shown < rows.length && box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END)
          setShown(shown + ROWS_PER_STEP);
      }}
    >
      <table className="tech-dependencies-table">
        <thead>
          <tr>
            <th>{t('techStack.col.package')}</th>
            <th>{t('techStack.col.observed')}</th>
            <th>{t('techStack.col.latest')}</th>
            <th>{t('techStack.col.status')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, shown).map((item) => (
            <tr key={String(item['id'])} aria-selected={selected === item['id']}>
              <td>
                <button type="button" onClick={() => onSelect(String(item['id']))}>
                  <strong>{String(item['name'])}</strong>
                  <small>
                    {String(item['ecosystem'])} ·{' '}
                    {item['direct'] === true
                      ? t('techStack.directWord')
                      : techWord('transitive', t)}{' '}
                    · {techWord(item['scope'], t)}
                  </small>
                </button>
              </td>
              <td>{techVersion(item)}</td>
              <td>{String(item['latestStable'] ?? t('techStack.notReported'))}</td>
              <td>
                <span className={`tech-status status-${item['status']}`}>
                  {techTitle(item['status'], t, i18n.language)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>{t('techStack.noMatch')}</p>}
    </div>
  );
}
