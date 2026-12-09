import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  Clock,
  Info,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { type MouseEvent, useCallback, useId, useMemo, useRef, useState } from 'react';
import { useAppTranslation } from '@/i18n';
import { looseTranslate } from '@/i18n/loose-translate';
import { cn } from '@/lib/utils';
import {
  type AppNotification,
  matchesNotificationFilter,
  type NotificationFilter,
  type NotificationVariant,
  useNotificationStore,
} from '@/stores/notification-store';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu';

function formatRelativeTime(
  timestamp: number,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  const diff = Math.max(0, Date.now() - timestamp);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 10) {
    return t('toasts:menu.justNow', { defaultValue: 'Just now' });
  }
  if (seconds < 60) {
    return t('toasts:menu.secondsAgo', { count: seconds, defaultValue: `${seconds}s ago` });
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return t('toasts:menu.minutesAgo', { count: minutes, defaultValue: `${minutes}m ago` });
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return t('toasts:menu.hoursAgo', { count: hours, defaultValue: `${hours}h ago` });
  }
  const days = Math.floor(hours / 24);
  return t('toasts:menu.daysAgo', { count: days, defaultValue: `${days}d ago` });
}

function NotificationIcon({ variant }: { variant: NotificationVariant }) {
  if (variant === 'success') {
    return <Check className="h-4 w-4 text-success shrink-0" />;
  }
  if (variant === 'error') {
    return <XCircle className="h-4 w-4 text-destructive shrink-0" />;
  }
  if (variant === 'warn') {
    return <AlertTriangle className="h-4 w-4 text-warning shrink-0" />;
  }
  return <Info className="h-4 w-4 text-info shrink-0" />;
}

const itemActionClass =
  'inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors focus-visible:outline-ring pointer-coarse:size-11';

function restoreNotificationFocus(control: HTMLElement, removesRow: boolean) {
  if (document.activeElement !== control) return;
  const row = control.closest<HTMLElement>('[role="menuitem"]');
  if (!row) return;
  const target = removesRow ? (row.nextElementSibling ?? row.previousElementSibling) : row;
  if (target instanceof HTMLElement) target.focus();
  else row.closest('[role="menu"]')?.querySelector('select')?.focus();
}

function NotificationItem({
  item,
  unreadOnly,
  onMarkAsRead,
  onRemove,
}: {
  item: AppNotification;
  unreadOnly: boolean;
  onMarkAsRead: () => void;
  onRemove: () => void;
}) {
  const { t } = useAppTranslation();
  const timeFormatted = useMemo(
    () => formatRelativeTime(item.timestamp, looseTranslate(t)),
    [item.timestamp, t],
  );
  const dateFormatted = useMemo(() => new Date(item.timestamp).toLocaleString(), [item.timestamp]);
  const markAsRead = (control: HTMLElement) => {
    if (item.read) return;
    restoreNotificationFocus(control, unreadOnly);
    onMarkAsRead();
  };

  return (
    <div
      role="menuitem"
      data-unread={!item.read}
      tabIndex={0}
      onClick={(e) => markAsRead(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          markAsRead(e.currentTarget);
        }
      }}
      className={cn(
        'ws-notification-item group relative grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2.5 gap-y-1 px-3 py-2.5 text-xs transition-colors select-none focus-visible:-outline-offset-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]',
        'hover:bg-accent/50 focus-visible:bg-accent/60',
        item.read ? 'opacity-85' : 'bg-primary/[0.04]',
      )}
    >
      <div className="mt-0.5 shrink-0">
        <NotificationIcon variant={item.variant} />
      </div>

      <div className="flex-1 min-w-0 pr-1">
        <div
          className={cn(
            'whitespace-pre-wrap wrap-anywhere leading-relaxed text-foreground',
            !item.read && 'font-medium',
          )}
        >
          {item.message}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
          <span className="inline-flex items-center gap-0.5" title={dateFormatted}>
            <Clock className="h-3 w-3 opacity-70" />
            {timeFormatted}
          </span>

          {item.action && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                item.action?.onClick();
                markAsRead(e.currentTarget);
              }}
              className="min-w-0 wrap-anywhere text-left font-medium text-primary hover:underline"
            >
              {item.action.label}
            </button>
          )}
        </div>
      </div>

      <div className="col-start-2 flex items-center justify-end gap-1 sm:col-start-3">
        {!item.read && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              markAsRead(e.currentTarget);
            }}
            className={cn(itemActionClass, 'hover:bg-accent hover:text-foreground')}
            title={t('toasts:menu.markAsRead', { defaultValue: 'Mark as read' })}
            aria-label={t('toasts:menu.markAsRead', { defaultValue: 'Mark as read' })}
          >
            <Check className="h-3 w-3" />
          </button>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            restoreNotificationFocus(e.currentTarget, true);
            onRemove();
          }}
          className={cn(itemActionClass, 'hover:bg-destructive/10 hover:text-destructive')}
          title={t('toasts:menu.remove', { defaultValue: 'Remove notification' })}
          aria-label={t('toasts:menu.remove', { defaultValue: 'Remove notification' })}
        >
          <X className="h-3 w-3" />
        </button>

        {!item.read && (
          <span
            // A bare <span> supports no aria-label, so this dot announced
            // nothing to a screen reader. It carries meaning (unread), so it
            // gets the role that makes its label part of the a11y tree.
            role="img"
            className="h-1.5 w-1.5 rounded-full bg-primary shrink-0"
            aria-label={t('toasts:menu.unreadIndicator', { defaultValue: 'Unread indicator' })}
          />
        )}
      </div>
    </div>
  );
}

export function NotificationMenu({
  defaultOpen,
  open,
  onOpenChange,
}: {
  defaultOpen?: boolean | undefined;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
} = {}) {
  const { t } = useAppTranslation();
  const notifications = useNotificationStore((s) => s.notifications);
  const markAsRead = useNotificationStore((s) => s.markAsRead);
  const markAllAsRead = useNotificationStore((s) => s.markAllAsRead);
  const clearAll = useNotificationStore((s) => s.clearAll);
  const removeNotification = useNotificationStore((s) => s.removeNotification);
  const filter = useNotificationStore((s) => s.filter);
  const setFilter = useNotificationStore((s) => s.setFilter);

  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const filterRef = useRef<HTMLSelectElement>(null);
  const unreadDescriptionId = useId();

  const scopedNotifications = useMemo(
    () => notifications.filter((n) => matchesNotificationFilter(n, filter)),
    [notifications, filter],
  );
  const unreadCount = useMemo(
    () => scopedNotifications.filter((n) => !n.read).length,
    [scopedNotifications],
  );

  const filteredNotifications = useMemo(() => {
    if (tab === 'unread') {
      return scopedNotifications.filter((n) => !n.read);
    }
    return scopedNotifications;
  }, [scopedNotifications, tab]);

  const handleMarkAllRead = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      if (document.activeElement === event.currentTarget) filterRef.current?.focus();
      markAllAsRead();
    },
    [markAllAsRead],
  );

  const handleClearAll = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      if (document.activeElement === event.currentTarget) filterRef.current?.focus();
      clearAll();
    },
    [clearAll],
  );
  const title = t('toasts:menu.title', { defaultValue: 'Notifications' });
  const unreadLabel =
    unreadCount > 0
      ? t('toasts:menu.unreadCount', { count: unreadCount, defaultValue: `${unreadCount} unread` })
      : null;

  return (
    <DropdownMenu defaultOpen={defaultOpen} open={open} onOpenChange={onOpenChange}>
      {unreadLabel && (
        <span id={unreadDescriptionId} hidden>
          {unreadLabel}
        </span>
      )}
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="notification-menu-trigger"
          className={cn(
            'relative inline-flex h-8 w-8 items-center justify-center rounded-md border border-border/70 bg-background/60 text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground',
            unreadCount > 0 && 'text-foreground',
          )}
          title={unreadLabel ? `${title} (${unreadLabel})` : title}
          aria-label={title}
          aria-describedby={unreadLabel ? unreadDescriptionId : undefined}
        >
          {unreadCount > 0 ? (
            <BellRing className="h-3.5 w-3.5 text-primary" />
          ) : (
            <Bell className="h-3.5 w-3.5" />
          )}

          {unreadCount > 0 && (
            <span
              data-testid="notification-badge"
              className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground shadow-sm"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="flex min-h-0 w-80 sm:w-96 max-w-[calc(100vw-1rem)] flex-col p-0 rounded-xl border border-border/80 bg-card/95 backdrop-blur-xl ws-dialog overflow-hidden text-card-foreground"
      >
        {/* Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5 bg-muted/30">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-xs text-foreground">{title}</span>
            {unreadCount > 0 ? (
              <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-foreground tabular-nums">
                {unreadLabel}
              </span>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={!notifications.some((n) => !n.read)}
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:outline-ring disabled:opacity-40 disabled:pointer-events-none pointer-coarse:min-h-11"
              title={t('toasts:menu.markAllRead', { defaultValue: 'Mark all as read' })}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>{t('toasts:menu.markAllRead', { defaultValue: 'Mark all as read' })}</span>
            </button>

            <button
              type="button"
              disabled={notifications.length === 0}
              onClick={handleClearAll}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-ring disabled:opacity-40 disabled:pointer-events-none pointer-coarse:min-h-11"
              title={t('toasts:menu.clearAll', { defaultValue: 'Clear all' })}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('toasts:menu.clearAll', { defaultValue: 'Clear all' })}</span>
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 border-b border-border/50 bg-background/50 px-3 py-1.5 text-xs">
          <span className="shrink-0 text-muted-foreground">
            {t('toasts:menu.filterType', { defaultValue: 'Show' })}
          </span>
          <select
            ref={filterRef}
            aria-label={t('toasts:menu.filterType', { defaultValue: 'Show' })}
            value={filter}
            onChange={(event) => setFilter(event.target.value as NotificationFilter)}
            className="min-w-0 flex-1 rounded-md border border-border/70 bg-card px-2 py-1 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/50 pointer-coarse:min-h-11"
          >
            <option value="important">
              {t('toasts:menu.filterImportant', { defaultValue: 'Warnings and errors' })}
            </option>
            <option value="all">
              {t('toasts:menu.filterAll', { defaultValue: 'Every type' })}
            </option>
            <option value="error">
              {t('toasts:menu.filterErrors', { defaultValue: 'Errors' })}
            </option>
            <option value="warn">
              {t('toasts:menu.filterWarnings', { defaultValue: 'Warnings' })}
            </option>
            <option value="success">
              {t('toasts:menu.filterSuccess', { defaultValue: 'Success' })}
            </option>
            <option value="info">
              {t('toasts:menu.filterInfo', { defaultValue: 'Information' })}
            </option>
          </select>
        </div>

        {/* Read-status tabs apply within the selected type. */}
        {/* WCAG 4.1.2: a named group publishes the active filter state. */}
        {/* biome-ignore lint/a11y/useSemanticElements: native fieldset border/padding would change this styled segmented control. */}
        <div
          role="group"
          aria-label={t('toasts:menu.filterType', { defaultValue: 'Show' })}
          className="flex shrink-0 border-b border-border/50 bg-background/50 px-3 py-1.5 gap-1.5 text-xs"
        >
          <button
            type="button"
            aria-pressed={tab === 'all'}
            onClick={() => setTab('all')}
            className={cn(
              'flex-1 rounded-md px-2.5 py-1 text-center font-medium transition-all focus-visible:outline-ring pointer-coarse:min-h-11',
              tab === 'all'
                ? 'bg-accent text-accent-foreground shadow-xs'
                : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
            )}
          >
            {t('toasts:menu.tabAll', { defaultValue: 'All' })} ({scopedNotifications.length})
          </button>
          <button
            type="button"
            aria-pressed={tab === 'unread'}
            onClick={() => setTab('unread')}
            className={cn(
              'flex-1 rounded-md px-2.5 py-1 text-center font-medium transition-all focus-visible:outline-ring pointer-coarse:min-h-11',
              tab === 'unread'
                ? 'bg-accent text-accent-foreground shadow-xs'
                : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
            )}
          >
            {t('toasts:menu.tabUnread', { defaultValue: 'Unread' })} ({unreadCount})
          </button>
        </div>

        {/* Notification list — a `group` rather than a `list`: the rows are
            `role="menuitem"`, and ARIA 1.2 only lets `menu`/`menubar`/`group`
            own a menuitem. `role="list"` would demand `listitem` children and
            leave assistive tech with a contradictory tree (WCAG 4.1.2). */}
        {/* biome-ignore lint/a11y/useSemanticElements: rows are role="menuitem" divs; a <ul> would require <li> children. */}
        <div
          role="group"
          className="min-h-0 max-h-[340px] overflow-y-auto divide-y divide-border/30"
          aria-label={t('toasts:menu.title', { defaultValue: 'Notifications' })}
        >
          {filteredNotifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-8 text-center text-muted-foreground">
              <BellOff className="h-7 w-7 text-muted-foreground/40 mb-2" />
              <p className="text-xs font-medium text-foreground">
                {tab === 'unread' && scopedNotifications.length > 0
                  ? t('toasts:menu.allRead', { defaultValue: 'All caught up' })
                  : notifications.length === 0
                    ? t('toasts:menu.empty', { defaultValue: 'No notifications' })
                    : t('toasts:menu.emptyFiltered', { defaultValue: 'No matching notifications' })}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 max-w-[220px]">
                {tab === 'unread' && scopedNotifications.length > 0
                  ? t('toasts:menu.allRead', { defaultValue: 'All caught up' })
                  : notifications.length === 0
                    ? t('toasts:menu.emptyHint', {
                        defaultValue: 'Toasts and system notifications will appear here.',
                      })
                    : t('toasts:menu.emptyFilteredHint', {
                        defaultValue: 'Choose another type to see more notifications.',
                      })}
              </p>
            </div>
          ) : (
            filteredNotifications.map((item) => (
              <NotificationItem
                key={item.id}
                item={item}
                unreadOnly={tab === 'unread'}
                onMarkAsRead={() => markAsRead(item.id)}
                onRemove={() => removeNotification(item.id)}
              />
            ))
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
