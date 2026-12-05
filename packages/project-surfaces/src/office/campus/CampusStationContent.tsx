import type {
  KanbanTaskLocation,
  KanbanWorkbenchLane,
  KanbanWorkbenchSnapshot,
} from '@wrongstack/kanban';
import { ArrowUpRight, ChevronRight, FileCode2, RefreshCw, Search } from 'lucide-react';
import { type ReactNode, useEffect, useId, useMemo, useState } from 'react';
import { safeGitHubUrl } from '../../github/github-view-model';
import { useGitHubRepository } from '../../github/use-github-repository';
import { useSurfaceHost } from '../../host';
import { enumLabel, TASK_PRIORITY_KEYS, TASK_STATUS_KEYS } from '../../kanban/kanban-labels';
import { displayDecimal, useAppTranslation } from '../../lib/i18n';
import { safeId } from '../../lib/utils';
import { fetchRankedSagePage, type RankedSagePage } from '../../sage/rankedSearch';
import type { CampusAgent, CampusModel } from './campus-model';
import { type CampusFileActivity, type CampusToolReceipt, campusFiles } from './campus-operations';
import type { CampusStation } from './campus-stations';

type SelectAgent = (id: string) => void;

export function CampusStationContent({
  id,
  sample,
  model,
  receipts,
  files,
  onAgent,
  agentId,
  onClearAgent,
}: {
  id: CampusStation;
  sample: boolean;
  model: CampusModel;
  receipts: CampusToolReceipt[];
  files: CampusFileActivity[];
  onAgent: SelectAgent;
  agentId?: string;
  onClearAgent?: () => void;
}) {
  const { t } = useAppTranslation();
  const navigation = useSurfaceHost().campusNavigation;
  const open = !sample && navigation && (() => navigation.openWorkspace(id));
  const agent = agentId ? model.agents.find((entry) => entry.id === agentId) : undefined;
  const filter = agentId && (
    <div className="campus-data-row justify-between">
      <span className="min-w-0 truncate">
        {agent?.name ?? t('activity:campus.control.agentLeft')}
      </span>
      <button type="button" className="campus-agent-link" onClick={onClearAgent}>
        {t('activity:campus.control.allAgents')}
      </button>
    </div>
  );
  if (sample && (id === 'github' || id === 'kanban')) {
    return <Notice>{t('activity:campus.control.sampleOnly')}</Notice>;
  }
  switch (id) {
    case 'providers':
      return (
        <>
          {open && (
            <WorkspaceButton onClick={open}>
              {t('activity:campus.control.open.providers')}
            </WorkspaceButton>
          )}
          <ProviderList agents={model.agents} onAgent={onAgent} />
        </>
      );
    case 'memory':
      return (
        <>
          {open && (
            <WorkspaceButton onClick={open}>
              {t('activity:campus.control.open.memory')}
            </WorkspaceButton>
          )}
          {!sample && <MemorySearch />}
          <ReceiptList
            receipts={receipts.filter(({ station }) => station === 'memory')}
            onAgent={onAgent}
          />
        </>
      );
    case 'kanban':
      return (
        <>
          {open && (
            <WorkspaceButton onClick={open}>
              {t('activity:campus.control.open.kanban')}
            </WorkspaceButton>
          )}
          <QueuePreview />
        </>
      );
    case 'github':
      return (
        <>
          {open && (
            <WorkspaceButton onClick={open}>
              {t('activity:campus.control.open.github')}
            </WorkspaceButton>
          )}
          <RepositoryPreview />
        </>
      );
    case 'files':
      return (
        <>
          {open && (
            <WorkspaceButton onClick={open}>
              {t('activity:campus.control.open.files')}
            </WorkspaceButton>
          )}
          {filter}
          <FileList
            files={
              agentId
                ? campusFiles(
                    agent ? [agent] : [],
                    receipts.filter((entry) => entry.agent.id === agentId),
                  )
                : files
            }
            onAgent={onAgent}
            allowOpen={!sample}
          />
        </>
      );
    case 'tools':
      return (
        <>
          {open && (
            <WorkspaceButton onClick={open}>
              {t('activity:campus.control.open.tools')}
            </WorkspaceButton>
          )}
          {filter}
          <ToolWorkshop
            agents={agentId ? (agent ? [agent] : []) : model.agents}
            receipts={agentId ? receipts.filter((entry) => entry.agent.id === agentId) : receipts}
            onAgent={onAgent}
            sample={sample}
          />
        </>
      );
  }
}

export function WorkspaceButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="campus-workspace-button" onClick={onClick}>
      {children}
      <ArrowUpRight size={14} aria-hidden="true" />
    </button>
  );
}

function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return (
    <p role={error ? 'alert' : 'status'} className="campus-notice">
      {children}
    </p>
  );
}

function NameButton({ agent, onAgent }: { agent: CampusAgent; onAgent: SelectAgent }) {
  return (
    <button type="button" className="campus-agent-link" onClick={() => onAgent(agent.id)}>
      {agent.name}
    </button>
  );
}

export function FileList({
  files,
  onAgent,
  allowOpen,
}: {
  files: CampusFileActivity[];
  onAgent: SelectAgent;
  allowOpen: boolean;
}) {
  const { t } = useAppTranslation();
  const navigation = useSurfaceHost().campusNavigation;
  if (!files.length) return <Notice>{t('activity:campus.control.noFiles')}</Notice>;
  return (
    <ul className="campus-data-list">
      {files.slice(0, 20).map(({ path, agent, line, endLine }) => (
        <li key={path}>
          <div className="campus-data-row">
            <FileCode2 size={14} aria-hidden="true" />
            {navigation && allowOpen ? (
              <button
                type="button"
                className="campus-file-link"
                onClick={() => navigation.openFile(path, line, endLine)}
              >
                {path}
                {line ? `:${line}` : ''}
              </button>
            ) : (
              <span className="min-w-0 break-all">{path}</span>
            )}
          </div>
          <NameButton agent={agent} onAgent={onAgent} />
        </li>
      ))}
    </ul>
  );
}

function ProviderList({ agents, onAgent }: { agents: CampusAgent[]; onAgent: SelectAgent }) {
  const { t } = useAppTranslation();
  const live = agents.filter(
    (agent) => agent.activity !== 'away' && (agent.provider || agent.model),
  );
  if (!live.length) return <Notice>{t('activity:campus.control.noModels')}</Notice>;
  return (
    <ul className="campus-data-list">
      {live.map((agent) => (
        <li key={agent.id}>
          <div className="campus-data-row justify-between">
            <NameButton agent={agent} onAgent={onAgent} />
            <span className="text-muted-foreground">${displayDecimal(agent.costUsd, 2)}</span>
          </div>
          {agent.provider && (
            <span className="block break-all text-muted-foreground">{agent.provider}</span>
          )}
          {agent.model && <code className="break-all">{agent.model}</code>}
        </li>
      ))}
    </ul>
  );
}

function ReceiptList({
  receipts,
  onAgent,
}: {
  receipts: CampusToolReceipt[];
  onAgent: SelectAgent;
}) {
  const { t } = useAppTranslation();
  if (!receipts.length) return <Notice>{t('activity:campus.control.noReceipts')}</Notice>;
  return (
    <ul className="campus-data-list">
      {receipts.slice(0, 20).map(({ agent, call, hookBlocked }) => (
        <li key={JSON.stringify([agent.id, call.id])}>
          <div className="campus-data-row justify-between">
            <code className="min-w-0 break-all font-semibold">{call.toolName}</code>
            <span
              className={call.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}
            >
              {t(`activity:campus.control.receipt.${hookBlocked ? 'hook' : call.status}`)}
            </span>
          </div>
          <div className="campus-data-row text-muted-foreground">
            <NameButton agent={agent} onAgent={onAgent} />
            {call.durationMs !== undefined && <span>{Math.round(call.durationMs)} ms</span>}
          </div>
          {call.target && <div className="mt-1 break-all text-muted-foreground">{call.target}</div>}
          {hookBlocked && (
            <p className="mt-1 break-words text-destructive">{call.output?.slice(0, 600)}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

function ToolWorkshop({
  agents,
  receipts,
  sample,
  onAgent,
}: {
  agents: CampusAgent[];
  receipts: CampusToolReceipt[];
  sample: boolean;
  onAgent: SelectAgent;
}) {
  const { t } = useAppTranslation();
  const [view, setView] = useState<'activity' | 'hooks' | 'catalog'>('activity');
  const running = agents.filter((agent) => agent.activity === 'working' && agent.tool);
  return (
    <>
      <div className="campus-segments">
        {(sample
          ? (['activity', 'hooks'] as const)
          : (['activity', 'hooks', 'catalog'] as const)
        ).map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={view === item}
            onClick={() => setView(item)}
          >
            {t(`activity:campus.control.tools.${item}`)}
          </button>
        ))}
      </div>
      {view === 'catalog' && !sample ? (
        <ToolCatalog />
      ) : view === 'hooks' ? (
        <>
          <p className="campus-notice">{t('activity:campus.control.hookNote')}</p>
          <ReceiptList
            receipts={receipts.filter(({ hookBlocked }) => hookBlocked)}
            onAgent={onAgent}
          />
        </>
      ) : (
        <>
          {running.length > 0 && (
            <ul className="campus-data-list">
              {running.slice(0, 12).map((agent) => (
                <li className="campus-data-row justify-between" key={agent.id}>
                  <NameButton agent={agent} onAgent={onAgent} />
                  <code className="break-all text-success">{agent.tool}</code>
                </li>
              ))}
            </ul>
          )}
          <ReceiptList receipts={receipts} onAgent={onAgent} />
        </>
      )}
    </>
  );
}

interface ToolEntry {
  name: string;
  owner?: string;
  disabled?: boolean;
  groupDisabled?: boolean;
  operatorOnly?: boolean;
}
interface ToolReply {
  tools?: ToolEntry[];
  error?: string;
}
interface QueueReply {
  success?: boolean;
  data?: KanbanWorkbenchSnapshot;
  error?: string;
}
const useNoSession = () => null;
type CampusRequest = 'tools.list' | 'kanban.workbench' | 'kanban.task.locate';
type TaskLocationRequest = { taskId: string; boardId?: string | undefined };

function useCampusRequest<T extends { error?: string }>(
  type: CampusRequest,
  location?: TaskLocationRequest,
) {
  const { t } = useAppTranslation();
  const host = useSurfaceHost();
  const connected = host.useConnected();
  const sessionId = (host.kanban?.useSessionId ?? useNoSession)();
  const [attempt, setAttempt] = useState(0);
  const scope = JSON.stringify([sessionId, connected, attempt, location]);
  const [state, setState] = useState<{ scope: string; reply?: T; unavailable?: boolean }>();
  useEffect(() => {
    if (!connected) return;
    const client = host.getClient();
    if (!client.send) {
      setState({ scope, unavailable: true });
      return;
    }
    const requestId = `campus_${safeId()}`;
    const timer = window.setTimeout(() => setState({ scope, unavailable: true }), 12_000);
    const unsubscribe = client.on(type, ({ payload }) => {
      if (payload?.requestId !== requestId) return;
      window.clearTimeout(timer);
      setState({ scope, reply: payload as T });
    });
    client.send(
      {
        type,
        payload: {
          requestId,
          ...(sessionId ? { sessionId } : {}),
          ...(type === 'kanban.workbench' ? { limitPerLane: 3, alertLimit: 3 } : {}),
          ...location,
        },
      },
      { echoToChat: false, queueIfDisconnected: false, requestId },
    );
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [type, host, connected, scope, sessionId, location]);
  const current = state?.scope === scope ? state : undefined;
  return {
    reply: current?.reply,
    loading: connected && !current,
    error:
      !connected || current?.unavailable
        ? t('activity:campus.control.unavailable')
        : current?.reply?.error,
    refresh: () => setAttempt((value) => value + 1),
  };
}

function ToolCatalog() {
  const { t } = useAppTranslation();
  const { reply, loading, error, refresh } = useCampusRequest<ToolReply>('tools.list');
  const [filter, setFilter] = useState('');
  const query = filter.trim().toLowerCase();
  const tools =
    reply?.tools?.filter((tool) =>
      `${tool.name} ${tool.owner ?? ''}`.toLowerCase().includes(query),
    ) ?? [];
  if (!reply?.tools) return <RequestStatus loading={loading} error={error} onRetry={refresh} />;
  return (
    <>
      <input
        className="campus-search"
        aria-label={t('activity:campus.control.filterTools')}
        placeholder={t('activity:campus.control.filterTools')}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <p className="campus-notice">
        {t('activity:campus.control.showing', {
          shown: Math.min(tools.length, 30),
          total: tools.length,
        })}
      </p>
      <ul className="campus-data-list">
        {tools.slice(0, 30).map((tool) => (
          <li key={tool.name}>
            <code className="break-all font-semibold">{tool.name}</code>
            <div className="campus-data-row text-muted-foreground">
              {tool.owner && <span>{tool.owner}</span>}
              {(tool.disabled || tool.groupDisabled) && (
                <span>{t('activity:campus.control.toolDisabled')}</span>
              )}
              {tool.operatorOnly && <span>{t('activity:campus.control.operatorOnly')}</span>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function RequestStatus({
  loading,
  error,
  onRetry,
}: {
  loading: boolean;
  error?: string | undefined;
  onRetry: () => void;
}) {
  const { t } = useAppTranslation();
  if (loading) return <Notice>{t('activity:campus.control.loading')}</Notice>;
  return (
    <>
      <Notice error>{error || t('activity:campus.control.unavailable')}</Notice>
      <button type="button" className="campus-agent-link" onClick={onRetry}>
        {t('common:action.retry')}
      </button>
    </>
  );
}

export function CampusKanbanTask({
  taskId,
  title,
  boardId,
  subtitle,
}: TaskLocationRequest & { title: string; subtitle?: string | undefined }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className="campus-kanban-task"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        <span>
          <strong>{title}</strong>
          {subtitle && <small>{subtitle}</small>}
        </span>
        <ChevronRight size={14} aria-hidden="true" />
      </summary>
      {expanded && (
        <CampusKanbanTaskDetails taskId={taskId} boardId={boardId} summaryTitle={title} />
      )}
    </details>
  );
}

function CampusKanbanTaskDetails({
  taskId,
  boardId,
  summaryTitle,
}: TaskLocationRequest & { summaryTitle: string }) {
  const { t } = useAppTranslation();
  const location = useMemo(() => ({ taskId, ...(boardId ? { boardId } : {}) }), [taskId, boardId]);
  const { reply, loading, error, refresh } = useCampusRequest<{
    success?: boolean;
    data?: KanbanTaskLocation;
    error?: string;
  }>('kanban.task.locate', location);
  const entry = reply?.success && reply.data;
  if (!entry)
    return (
      <div className="campus-kanban-detail">
        <RequestStatus loading={loading} error={error} onRetry={refresh} />
      </div>
    );
  if (entry.kind !== 'found')
    return (
      <div className="campus-kanban-detail">
        <Notice>{t(`activity:campus.control.card.${entry.kind}`)}</Notice>
      </div>
    );
  const { task } = entry;
  const owner = task.assignee ?? task.assignedAgent;
  return (
    <div className="campus-kanban-detail">
      {task.title !== summaryTitle && <strong>{task.title}</strong>}
      <div className="text-muted-foreground">{entry.boardTitle}</div>
      <div className="campus-data-row flex-wrap">
        <strong>{enumLabel(t, TASK_STATUS_KEYS, task.status)}</strong>
        <span className="text-muted-foreground">
          · {enumLabel(t, TASK_PRIORITY_KEYS, task.priority)}
        </span>
        {owner && <span className="text-muted-foreground">· {owner}</span>}
      </div>
      {task.description && <p className="whitespace-pre-wrap">{task.description}</p>}
    </div>
  );
}

function QueuePreview() {
  const { t } = useAppTranslation();
  const { reply, loading, error, refresh } = useCampusRequest<QueueReply>('kanban.workbench');
  const queue = reply?.success && reply.data;
  if (!queue) return <RequestStatus loading={loading} error={error} onRetry={refresh} />;
  const lanes: KanbanWorkbenchLane[] = ['blocked', 'now', 'review', 'next'];
  return (
    <>
      <div className="campus-data-row justify-between">
        <span className="text-muted-foreground">
          {t('activity:campus.control.boardCount', { count: queue.boardCount })}
        </span>
        <button
          type="button"
          className="campus-icon-button"
          aria-label={t('activity:campus.control.refresh')}
          onClick={refresh}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {lanes.map((id) => (
        <section key={id} className="campus-lane">
          <h4>
            {t(`activity:kanban.workbench.${id}.title`)} <span>{queue.lanes[id].total}</span>
          </h4>
          <ul className="campus-data-list">
            {queue.lanes[id].items.map((task) => (
              <li className="campus-kanban-item" key={JSON.stringify([task.boardId, task.taskId])}>
                <CampusKanbanTask
                  taskId={task.taskId}
                  boardId={task.boardId}
                  title={task.title}
                  subtitle={
                    task.assignee ? `${task.boardTitle} · ${task.assignee}` : task.boardTitle
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function RepositoryPreview() {
  const { t } = useAppTranslation();
  const { view, error, loading, refresh } = useGitHubRepository();
  if (!view)
    return (
      <RequestStatus
        loading={loading || error === null}
        error={error ?? undefined}
        onRetry={refresh}
      />
    );
  if (view.status !== 'ok')
    return (
      <RequestStatus
        loading={loading}
        error={t(`activity:github.status.${view.status}`)}
        onRetry={refresh}
      />
    );
  const groups = [
    { id: 'pulls', items: view.pulls },
    { id: 'issues', items: view.issues },
  ] as const;
  return (
    <>
      <div className="campus-data-row justify-between">
        <code className="break-all">{view.repository}</code>
        <button
          type="button"
          className="campus-icon-button"
          disabled={loading}
          aria-label={t('activity:campus.control.refresh')}
          onClick={refresh}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {error !== null && <Notice error>{error || t('activity:campus.control.unavailable')}</Notice>}
      {groups.map(({ id, items }) => (
        <section key={id} className="campus-lane">
          <h4>
            {t(`activity:campus.control.${id}`)}{' '}
            <span>
              {items.length}
              {view.truncated[id] ? '+' : ''}
            </span>
          </h4>
          <ul className="campus-data-list">
            {items.slice(0, 5).map((item) => {
              const href = safeGitHubUrl(item.url);
              const label = `#${item.number} ${item.title}`;
              return (
                <li key={item.number}>
                  {href ? (
                    <a href={href} target="_blank" rel="noreferrer" className="campus-file-link">
                      {label}
                    </a>
                  ) : (
                    <span>{label}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}

function MemorySearch() {
  const { t } = useAppTranslation();
  const id = useId();
  const [draft, setDraft] = useState('');
  const [request, setRequest] = useState<{ query: string }>();
  const [result, setResult] = useState<{
    request: { query: string };
    page?: RankedSagePage;
    error?: string;
  }>();
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    void fetchRankedSagePage(request.query, { status: 'active', kind: 'all' }, controller.signal)
      .then((page) => {
        if (!controller.signal.aborted) setResult({ request, page });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setResult({ request, error: String(error) });
      });
    return () => controller.abort();
  }, [request]);
  const current = result?.request === request ? result : undefined;
  return (
    <>
      <form
        className="campus-data-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim()) setRequest({ query: draft.trim() });
        }}
      >
        <label className="sr-only" htmlFor={id}>
          {t('activity:campus.control.searchMemory')}
        </label>
        <input
          id={id}
          className="campus-search"
          placeholder={t('activity:campus.control.searchMemory')}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          type="submit"
          className="campus-icon-button"
          aria-label={t('activity:campus.control.searchMemory')}
          disabled={!draft.trim()}
        >
          <Search size={16} />
        </button>
      </form>
      {request && !current && <Notice>{t('activity:campus.control.loading')}</Notice>}
      {current?.error && <Notice error>{current.error}</Notice>}
      {current?.page &&
        (current.page.hits.length ? (
          <ul className="campus-data-list">
            {current.page.hits.slice(0, 6).map((hit) => (
              <li key={hit.id}>
                <span className="text-muted-foreground">
                  {hit.kind} · {hit.scope}
                </span>
                <p className="mt-1 line-clamp-4 break-words">{hit.text}</p>
              </li>
            ))}
          </ul>
        ) : (
          <Notice>{t('activity:campus.control.noMatches')}</Notice>
        ))}
    </>
  );
}
