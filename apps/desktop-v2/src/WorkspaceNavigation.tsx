import {
  BookOpenText,
  ChevronDown,
  ClipboardList,
  Coins,
  FolderCode,
  Gauge,
  GitCompareArrows,
  ListChecks,
  MessageSquare,
  PanelsTopLeft,
  Settings2,
} from 'lucide-react';
import { useDesktopText } from './desktop-i18n';
import type { EngineCommand } from './engine-operations';
import type { EngineTab } from './engine-workspace-tabs';
import { GitChip } from './GitChip';
import { Button, TooltipHint } from './ui';

const OVERFLOW_TOOL_TABS: ReadonlySet<EngineTab> = new Set([
  'skills',
  'history',
  'mcp-tasks',
  'processes',
  'side-effects',
  'mailbox',
  'kanban',
]);

/** Navigation stays outside the independently scrolling leader and agent transcripts. */
export function WorkspaceNavigation({
  tab,
  pending,
  onSelect,
  onTools,
  onSettings,
  git,
}: {
  tab: EngineTab;
  pending: number;
  onSelect: (tab: EngineTab) => void;
  onTools: () => void;
  onSettings: () => void;
  /** The conversation's repository line at the strip's end; it opens the Changes view. */
  git?: { command: EngineCommand; connected: boolean } | undefined;
}) {
  const { t } = useDesktopText();
  const primaryTabs = [
    { name: 'chat', label: t('workspace.chat'), Icon: MessageSquare },
    { name: 'files', label: t('workspace.files'), Icon: FolderCode },
    { name: 'changes', label: t('workspace.changes'), Icon: GitCompareArrows },
  ] as const;
  const sessionTabs = [
    { name: 'plan', label: t('sessionTools.plan.title'), Icon: ClipboardList },
    { name: 'context', label: t('sessionTools.context.title'), Icon: Gauge },
    { name: 'activity', label: t('sessionTools.activity.title'), Icon: ListChecks },
    { name: 'usage', label: t('sessionTools.usage.title'), Icon: Coins },
    { name: 'story', label: t('sessionTools.story.title'), Icon: BookOpenText },
  ] as const;
  return (
    <nav className="workspace-tabs session-chat-navigation" aria-label={t('workspace.views')}>
      {primaryTabs.map(({ name, label, Icon }) => (
        <button
          type="button"
          data-ds="true"
          key={name}
          className={tab === name ? 'chosen-tab' : ''}
          title={label}
          aria-current={tab === name ? 'page' : undefined}
          onClick={() => onSelect(name)}
        >
          <Icon size={14} />
          {label}
          {name === 'chat' && pending > 0 && <span>{pending}</span>}
        </button>
      ))}
      <span className="workspace-tabs-divider" aria-hidden="true" />
      {sessionTabs.map(({ name, label, Icon }) => (
        <button
          type="button"
          data-ds="true"
          key={name}
          className={`session-promoted-tab ${tab === name ? 'chosen-tab' : ''}`.trim()}
          title={label}
          aria-current={tab === name ? 'page' : undefined}
          onClick={() => onSelect(name)}
        >
          <Icon size={13.5} />
          {label}
        </button>
      ))}
      <button
        type="button"
        data-ds="true"
        className={
          OVERFLOW_TOOL_TABS.has(tab) ? 'chosen-tab project-tools-button' : 'project-tools-button'
        }
        aria-current={OVERFLOW_TOOL_TABS.has(tab) ? 'page' : undefined}
        title={t('workspace.tools')}
        onClick={onTools}
      >
        <PanelsTopLeft size={13.5} />
        {t('workspace.tools')}
        <ChevronDown size={11} />
      </button>
      <TooltipHint label={t('workspace.settingsTitle')}>
        <Button
          variant="icon"
          size="icon-sm"
          className="project-tools-button"
          aria-label={t('workspace.settings')}
          onClick={onSettings}
        >
          <Settings2 size={14} />
        </Button>
      </TooltipHint>
      {git && <GitChip {...git} onOpen={() => onSelect('changes')} />}
    </nav>
  );
}
