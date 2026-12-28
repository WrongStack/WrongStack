import { memo, useEffect, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import { record } from './engine-values';
import type { useProjectEngine } from './useEngine';
import './project-commit-activity.css';

interface Activity {
  today: string;
  counts: Record<string, unknown>;
}

export const ProjectCommitActivity = memo(function ProjectCommitActivity({
  command,
}: {
  command: ReturnType<typeof useProjectEngine>['command'];
}) {
  const [activity, setActivity] = useState<Activity | null>(null);
  useEffect(() => {
    let current = true;
    void command('git.history', { activity: true }, ['git.history']).then(
      (result) => {
        if (!current) return;
        const data = record(result['activity']);
        const today = data['today'];
        setActivity(
          typeof today === 'string' && Number.isFinite(Date.parse(today))
            ? { today, counts: record(data['counts']) }
            : null,
        );
      },
      () => {
        if (current) setActivity(null);
      },
    );
    return () => {
      current = false;
    };
  }, [command]);
  return activity && <Calendar {...activity} />;
});

function showLatest(node: HTMLDivElement | null) {
  if (node) node.scrollLeft = node.scrollWidth;
}

function Calendar({ today, counts }: Activity) {
  const { t, i18n } = useDesktopText();
  const [detail, setDetail] = useState('');
  const locale = i18n.language;
  const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const full = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const end = Date.parse(today);
  const offset = new Date(end).getUTCDay(); // 364 days earlier is the same weekday.
  let total = 0;
  const days = Array.from({ length: 365 }, (_, index) => {
    const date = new Date(end - (364 - index) * 86_400_000);
    const key = date.toISOString().slice(0, 10);
    const value = counts[key];
    const count = typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
    total += count;
    const week = Math.floor((index + offset) / 7);
    const label = `${full.format(date)} · ${t('counts.commits', { count })}`;
    return { key, date, week, count, label };
  });
  const peak = Math.max(1, ...days.map((day) => day.count));
  return (
    <section className="commit-activity" aria-label={t('history.commits')}>
      <header>
        <strong>{t('counts.commits', { count: total })}</strong>
        <span>{detail || `${full.format(end - 364 * 86_400_000)} – ${full.format(end)}`} UTC</span>
      </header>
      <div className="commit-scroll" ref={showLatest}>
        <div className="commit-calendar">
          {days.slice(0, 7).map(({ date }) => {
            const row = date.getUTCDay();
            return (
              row % 2 === 1 && (
                <span key={row} style={{ gridRow: row + 2, gridColumn: 1 }}>
                  {weekday.format(date)}
                </span>
              )
            );
          })}
          {days.map(
            ({ key, date, week }) =>
              date.getUTCDate() === 1 &&
              week < 51 && (
                <span key={key} style={{ gridRow: 1, gridColumn: `${week + 2} / span 3` }}>
                  {month.format(date)}
                </span>
              ),
          )}
          {days.map(({ key, date, week, count, label }, index) => (
            <button
              type="button"
              key={key}
              aria-label={label}
              title={label}
              tabIndex={key === today ? 0 : -1}
              data-level={Math.ceil(4 * Math.sqrt(count / peak))}
              style={{ gridColumn: week + 2, gridRow: date.getUTCDay() + 2 }}
              onClick={() => setDetail(label)}
              onFocus={() => setDetail(label)}
              onBlur={() => setDetail('')}
              onKeyDown={(event) => {
                const moves: Record<string, number> = {
                  ArrowLeft: -7,
                  ArrowRight: 7,
                  ArrowUp: -1,
                  ArrowDown: 1,
                };
                const delta = moves[event.key];
                if (!delta) return;
                event.preventDefault();
                event.currentTarget.parentElement
                  ?.querySelectorAll('button')
                  [index + delta]?.focus();
              }}
            />
          ))}
        </div>
      </div>
      <div className="commit-scale" aria-hidden="true">
        0{' '}
        {[0, 1, 2, 3, 4].map((level) => (
          <i key={level} data-level={level} />
        ))}{' '}
        {peak}
      </div>
    </section>
  );
}
