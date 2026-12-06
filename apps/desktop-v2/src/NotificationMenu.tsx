import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  Info,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import { displayDateTime } from './display-dates';
import {
  type DesktopNotification,
  NOTIFICATION_FILTERS,
  type NotificationFilter,
  notificationAge,
  notificationStore,
  notificationView,
  useNotifications,
} from './notification-center';
import {
  Badge,
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tabs,
  TabsList,
  TabsTrigger,
} from './ui';
import './notification-center.css';

function VariantIcon({ variant }: { variant: DesktopNotification['variant'] }) {
  if (variant === 'success') return <Check size={14} className="mt-0.5 shrink-0 text-ds-success" />;
  if (variant === 'error') return <XCircle size={14} className="mt-0.5 shrink-0 text-ds-danger" />;
  if (variant === 'warn')
    return <AlertTriangle size={14} className="mt-0.5 shrink-0 text-ds-warning" />;
  return <Info size={14} className="mt-0.5 shrink-0 text-ds-info" />;
}

/**
 * The top bar's bell: a Radix Popover housing the notification history with a type filter,
 * Radix Tabs (All / Unread), mark-read and clear, plus direct jump to conversations needing
 * attention.
 */
export function NotificationMenu({
  attention,
  onAttention,
}: {
  /** Conversations that failed or were interrupted. */
  attention: number;
  onAttention: () => void;
}) {
  const { t } = useDesktopText();
  const state = useNotifications();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const { scoped, unread, rows } = notificationView(state, tab);
  const title = t('notificationCenter.title');

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="icon"
          size="icon-sm"
          className="relative"
          data-testid="notification-menu-trigger"
          title={unread ? t('notificationCenter.unreadTitle', { count: unread }) : title}
          aria-label={title}
        >
          {unread ? <BellRing size={15} /> : <Bell size={15} />}
          {unread > 0 ? (
            <span
              className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-[14px] min-w-[14px] items-center justify-center rounded-ds-pill bg-ds-danger px-1 text-[9px] font-semibold leading-none text-white tabular-nums ring-2 ring-ds-canvas"
              data-testid="notification-badge"
            >
              {unread > 99 ? '99+' : unread}
            </span>
          ) : (
            attention > 0 && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-1 top-1 size-2 rounded-ds-pill bg-ds-warning ring-2 ring-ds-canvas"
              />
            )
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="notification-panel flex max-h-[min(560px,calc(100dvh-76px))] w-[min(392px,calc(100vw-24px))] flex-col overflow-hidden p-0 text-[12px]"
      >
        <header className="flex items-center justify-between gap-2 border-b border-ds-border-subtle bg-ds-raised/80 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <strong className="truncate text-[13px] font-semibold text-ds-ink">{title}</strong>
            {unread > 0 && (
              <Badge tone="accent" className="shrink-0">
                {t('notificationCenter.unread', { count: unread })}
              </Badge>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              variant="ghost"
              size="xs"
              className="h-6 gap-1 px-1.5 text-[11px]"
              disabled={!state.notifications.some((n) => !n.read)}
              onClick={() => notificationStore.markAllRead()}
            >
              <CheckCheck size={12.5} />
              {t('notificationCenter.markAllRead')}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="h-6 gap-1 px-1.5 text-[11px]"
              disabled={!state.notifications.length}
              onClick={() => notificationStore.clear()}
            >
              <Trash2 size={12.5} />
              {t('notificationCenter.clearAll')}
            </Button>
          </div>
        </header>

        <label className="flex items-center gap-2.5 border-b border-ds-border-subtle px-3.5 py-2 text-ds-muted">
          <span className="shrink-0 text-[11.5px] font-medium">{t('notificationCenter.show')}</span>
          <select
            className="min-h-[30px] flex-1 py-1 text-[12px]"
            aria-label={t('notificationCenter.show')}
            value={state.filter}
            onChange={(event) =>
              notificationStore.setFilter(event.target.value as NotificationFilter)
            }
          >
            {NOTIFICATION_FILTERS.map((filter) => (
              <option key={filter} value={filter}>
                {t(`notificationCenter.filter.${filter}`)}
              </option>
            ))}
          </select>
        </label>

        <div className="border-b border-ds-border-subtle px-3.5 py-2">
          <Tabs value={tab} onValueChange={(next) => setTab(next as 'all' | 'unread')}>
            <TabsList className="grid w-full grid-cols-2" aria-label={t('notificationCenter.tabs')}>
              {(['all', 'unread'] as const).map((name) => (
                <TabsTrigger key={name} value={name} className="w-full text-[12px]">
                  {t(`notificationCenter.tab.${name}`, {
                    n: name === 'all' ? scoped.length : unread,
                  })}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        {attention > 0 && (
          <div className="px-3 pt-2.5">
            <Button
              variant="danger"
              size="xs"
              className="w-full justify-start"
              onClick={() => {
                setOpen(false);
                onAttention();
              }}
            >
              <AlertTriangle size={13} />
              {t('notificationCenter.attention', { count: attention })}
            </Button>
          </div>
        )}

        <ul
          className="m-0 flex-1 list-none divide-y divide-ds-border-subtle/70 overflow-y-auto overscroll-contain py-1"
          aria-label={title}
        >
          {rows.length === 0 ? (
            <li className="flex flex-col items-center justify-center gap-1.5 px-5 py-8 text-center text-ds-muted">
              <span className="mb-1 flex size-10 items-center justify-center rounded-ds-pill bg-ds-raised text-ds-muted">
                <BellOff size={18} />
              </span>
              <strong className="text-[13px] font-medium text-ds-ink">
                {tab === 'unread' && scoped.length
                  ? t('notificationCenter.allRead')
                  : state.notifications.length
                    ? t('notificationCenter.emptyFiltered')
                    : t('notificationCenter.empty')}
              </strong>
              <small className="max-w-[26ch] text-[11.5px] leading-relaxed text-ds-muted">
                {tab === 'unread' && scoped.length
                  ? t('notificationCenter.allReadHint')
                  : state.notifications.length
                    ? t('notificationCenter.emptyFilteredHint')
                    : t('notificationCenter.emptyHint')}
              </small>
            </li>
          ) : (
            rows.map((item) => (
              <li
                key={item.id}
                className={`flex items-start gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-ds-hover ${
                  item.read ? '' : 'bg-ds-accent-soft/35'
                }`}
                data-unread={!item.read}
              >
                <VariantIcon variant={item.variant} />
                <div className="min-w-0 flex-1">
                  <p
                    className={`m-0 whitespace-pre-wrap break-words leading-relaxed text-ds-ink ${
                      item.read ? 'font-normal' : 'font-medium'
                    }`}
                  >
                    {item.message}
                  </p>
                  <time
                    className="mt-1 block text-[10.5px] text-ds-muted tabular-nums"
                    dateTime={new Date(item.timestamp).toISOString()}
                  >
                    <span title={displayDateTime(item.timestamp)}>
                      {notificationAge(item.timestamp, (key, count) =>
                        count === undefined ? t(key) : t(key, { count }),
                      )}
                    </span>
                  </time>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  {!item.read && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title={t('notificationCenter.markRead')}
                      aria-label={t('notificationCenter.markRead')}
                      onClick={() => notificationStore.markRead(item.id)}
                    >
                      <Check size={12} />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    title={t('notificationCenter.remove')}
                    aria-label={t('notificationCenter.remove')}
                    onClick={() => notificationStore.remove(item.id)}
                  >
                    <X size={12} />
                  </Button>
                </div>
              </li>
            ))
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
