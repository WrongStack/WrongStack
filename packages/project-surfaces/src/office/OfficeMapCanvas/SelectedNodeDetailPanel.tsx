import { isMailboxMessageUnread } from '@wrongstack/contracts/types/mailbox';
import type { Node } from '@xyflow/react';
import { Bot, Cpu, Mail, Maximize2, Monitor, Terminal } from 'lucide-react';
import type { ReactNode } from 'react';
import { displayDecimal, useAppTranslation } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { AgentRuntimeBadge } from '../../ui/AgentRuntimeBadge';
import { AgentTranscript } from '../AgentTranscript';
import { SessionWatchPanel } from '../SessionWatchPanel';
import type { AgentTranscriptEntry, MailboxMessage } from '../types';
import { agentModelLabel } from './model-label.js';
import { clampCtxPct } from './nodes.js';
import { fmtAgo, fmtCompact, fmtUptime, type OfficeNodeData, surfaceLabel } from './utils.js';

interface SelectedNodeDetailPanelProps {
  selectedNode: Node<OfficeNodeData>;
  selectedAgentTranscript: AgentTranscriptEntry[];
  mailboxMessages: MailboxMessage[];
  onClose: () => void;
  onOpenWatch: (watch: { sessionId: string; label: string }) => void;
}

function DetailRow({ k, v, accent }: { k: string; v: ReactNode; accent?: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground shrink-0">{k}</span>
      <span className={cn('font-mono truncate text-right', accent ?? 'text-foreground/80')}>
        {v}
      </span>
    </div>
  );
}

export function SelectedNodeDetailPanel({
  selectedNode,
  selectedAgentTranscript,
  mailboxMessages,
  onClose,
  onOpenWatch,
}: SelectedNodeDetailPanelProps) {
  const { t } = useAppTranslation();
  const d = selectedNode.data;
  const now = Date.now();
  const isAgent = d.kind === 'agent';
  const isClient = d.kind === 'webui' || d.kind === 'tui' || d.kind === 'repl';
  const tokTotal = (d.tokensIn || 0) + (d.tokensOut || 0);
  const ctxPct = clampCtxPct(d.ctxPct);

  return (
    <div
      className={cn(
        'office-topology__details absolute inset-x-2 top-14 max-h-[calc(100%-4rem)] overflow-y-auto bg-background border border-border rounded-lg p-4 ws-dialog z-20 sm:inset-x-auto sm:right-4 sm:top-20 sm:max-h-[calc(100%-6rem)]',
        d.kind === 'agent' ? 'sm:w-[28rem]' : d.sessionId ? 'sm:w-80' : 'sm:w-64',
      )}
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          {d.kind === 'webui' && <Monitor className="h-4 w-4 text-info" />}
          {d.kind === 'tui' && <Terminal className="h-4 w-4 text-success" />}
          {d.kind === 'coordinator' && <Cpu className="h-4 w-4 text-primary" />}
          {d.kind === 'agent' && <Bot className="h-4 w-4 text-primary" />}
          {d.kind === 'mailbox' && <Mail className="h-4 w-4 text-warning" />}
          <span className="text-sm font-bold text-foreground">{d.label}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {d.sessionId && (
            <button
              type="button"
              title={t('activity:office.openFullView')}
              onClick={() => onOpenWatch({ sessionId: d.sessionId!, label: d.label })}
              className="text-muted-foreground hover:text-primary"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('activity:agentOffice.closeDetails')}
            title={t('activity:agentOffice.closeDetails')}
            className="text-muted-foreground hover:text-foreground text-lg leading-none"
          >
            ×
          </button>
        </div>
      </div>

      <div className="space-y-1.5 text-xs">
        <DetailRow
          k={t('activity:office.rowStatus')}
          v={t(`activity:office.statusName.${d.status}`, { defaultValue: String(d.status) })}
          accent={cn(
            d.status === 'active' && 'text-success',
            d.status === 'streaming' && 'text-primary',
            d.status === 'error' && 'text-destructive',
            d.status === 'idle' && 'text-muted-foreground',
            d.status === 'offline' && 'text-muted-foreground/70',
          )}
        />

        {isAgent && (
          <>
            {agentModelLabel(d.provider, d.model) && (
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                <span className="text-muted-foreground">
                  {t('activity:officeText.providerModel')}
                </span>
                <span className="min-w-0 break-all text-right font-mono text-primary">
                  {d.provider === 'acp' ? (
                    <AgentRuntimeBadge
                      provider={d.provider}
                      model={d.model}
                      executionRole="agent"
                    />
                  ) : (
                    agentModelLabel(d.provider, d.model)
                  )}
                </span>
              </div>
            )}
            {d.currentTask && (
              <div className="pt-1">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t('activity:agentOffice.currentTask')}
                </div>
                <div className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded bg-primary/10 px-1.5 py-1 font-mono text-[10px] text-foreground">
                  {d.currentTask}
                </div>
              </div>
            )}
            <DetailRow
              k={t('activity:office.rowIterations')}
              v={d.iteration || 0}
              accent="text-primary"
            />
            <DetailRow
              k={t('activity:office.rowToolCalls')}
              v={d.toolCalls || 0}
              accent="text-warning"
            />
            <DetailRow k={t('activity:office.rowTokensIn')} v={fmtCompact(d.tokensIn)} />
            <DetailRow k={t('activity:office.rowTokensOut')} v={fmtCompact(d.tokensOut)} />
            <DetailRow k={t('activity:office.rowTokensTotal')} v={fmtCompact(tokTotal)} />
            {ctxPct > 0 && (
              <DetailRow
                k={t('activity:office.rowContext')}
                v={`${ctxPct}%`}
                accent={
                  ctxPct >= 90
                    ? 'text-destructive'
                    : ctxPct >= 70
                      ? 'text-warning'
                      : 'text-foreground/70'
                }
              />
            )}
            <DetailRow
              k={t('activity:office.rowCost')}
              v={`$${displayDecimal(d.costUsd || 0, 4)}`}
              accent="text-success"
            />
            {d.lastActivityAt && (
              <DetailRow
                k={t('activity:office.rowLastSeen')}
                v={fmtAgo(d.lastActivityAt, now, t('activity:office.never'))}
                accent="text-muted-foreground"
              />
            )}
            <div className="pt-2">
              <AgentTranscript
                entries={selectedAgentTranscript}
                agentName={d.label}
                compact
                maxHeightClassName="max-h-64"
              />
            </div>
          </>
        )}

        {isClient && (
          <>
            <DetailRow
              k={t('activity:office.rowSurface')}
              v={surfaceLabel(d.kind as 'tui' | 'webui' | 'repl')}
              accent="text-foreground/80"
            />
            {d.branch && (
              <DetailRow
                k={t('activity:office.rowBranch')}
                v={`⎇ ${d.branch}`}
                accent="text-foreground/70"
              />
            )}
            {d.pid != null && <DetailRow k={t('activity:office.rowPid')} v={d.pid} />}
            {d.workingDir && (
              <DetailRow
                k={t('activity:office.rowDir')}
                v={d.workingDir}
                accent="text-muted-foreground"
              />
            )}
            <DetailRow
              k={t('activity:office.rowAgents')}
              v={d.agentCount ?? 0}
              accent="text-primary"
            />
            {d.startedAt && (
              <DetailRow
                k={t('activity:office.rowUptime')}
                v={fmtUptime(d.startedAt, now)}
                accent="text-foreground/70"
              />
            )}
          </>
        )}

        {d.kind === 'mailbox' && (
          <>
            <DetailRow
              k={t('activity:office.rowTotalMessages')}
              v={d.messageCount || 0}
              accent="text-warning"
            />
            <DetailRow
              k={t('activity:office.rowUnread')}
              v={d.unreadCount || 0}
              accent="text-warning"
            />
            {mailboxMessages.length > 0 && (
              <div className="mt-1 space-y-1 border-t border-border pt-2">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  {t('activity:office.recent')}
                </div>
                {[...mailboxMessages]
                  .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
                  .slice(0, 6)
                  .map((m) => {
                    const unread = isMailboxMessageUnread(m);
                    return (
                      <div key={m.id} className="flex items-start gap-1.5 text-[10px]">
                        <span
                          className={cn(
                            'mt-1 h-1.5 w-1.5 shrink-0 rounded-full',
                            unread ? 'bg-warning' : m.completed ? 'bg-success' : 'bg-muted',
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-foreground/80">
                            {m.subject || t('activity:office.noSubject')}
                          </div>
                          <div className="truncate font-mono text-[9px] text-muted-foreground">
                            {m.from} → {m.to} ·{' '}
                            {fmtAgo(m.timestamp, now, t('activity:office.never'))}
                            {m.audience === 'leaders'
                              ? ` · ${t('activity:mailbox.audienceLeaders')}`
                              : ''}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </>
        )}

        {d.kind === 'coordinator' && (
          <>
            <DetailRow
              k={t('activity:office.rowConnections')}
              v={d.connections || 0}
              accent="text-primary"
            />
            <DetailRow
              k={t('activity:office.rowIterations')}
              v={d.iteration || 0}
              accent="text-primary"
            />
          </>
        )}

        {(isAgent || isClient) && d.sessionId && (
          <div className="mt-2 border-t border-border pt-2 h-72">
            <SessionWatchPanel sessionId={d.sessionId} />
          </div>
        )}
      </div>
    </div>
  );
}
