import type React from 'react';
import { Box, Text } from '../ink.js';
import { theme } from '../theme.js';
import type { ContextPanelData } from './context-panel-types.js';
import { SectionLabel } from './monitor-shell.js';
import { fmtRatioPct } from './status-bar-format.js';

export function hasCacheData(data: ContextPanelData) {
  const cs = data.cacheStats;
  return Boolean(
    cs?.last ||
      cs?.readTokens ||
      cs?.writeTokens ||
      cs?.hitRatio ||
      data.providerCacheStats?.length ||
      data.cacheCoverageTokens,
  );
}
export function CacheSection({ data }: { data: ContextPanelData }) {
  if (!hasCacheData(data)) return null;
  const cs = data.cacheStats;
  const coverage = data.cacheCoverageTokens;
  return (
    <Box flexDirection="column">
      {cs && (cs.last || cs.readTokens || cs.writeTokens || cs.hitRatio) ? (
        <>
          <Text color={theme.textSecondary}>
            Cache <Text bold>{fmtRatioPct(cs.hitRatio)}</Text>
            {cs.last ? ' · last ' + fmtRatioPct(cs.last.hitRatio) : ''}
            {cs.savedUsd > 0 ? ' · saved ~$' + cs.savedUsd.toFixed(2) : ''}
          </Text>
          <Text color={theme.textMuted}>
            read {cs.readTokens.toLocaleString('en-US')} · write{' '}
            {cs.writeTokens.toLocaleString('en-US')}
          </Text>
          {cs.cacheWrite5m !== undefined && cs.cacheWrite1h !== undefined ? (
            <Text color={theme.textMuted}>
              Write TTL · 5m {cs.cacheWrite5m.toLocaleString('en-US')} · 1h{' '}
              {cs.cacheWrite1h.toLocaleString('en-US')}
            </Text>
          ) : null}
        </>
      ) : null}
      {coverage !== undefined && coverage > 0 ? (
        <Text color={theme.textMuted}>Cached prefix {coverage.toLocaleString('en-US')} tokens</Text>
      ) : null}
      {(data.providerCacheStats?.length ?? 0) > 0 ? (
        <Box flexDirection="column">
          <Text color={theme.textMuted}>Providers</Text>
          {data.providerCacheStats?.map((provider) => (
            <Text key={provider.provider}>
              <Text color={theme.textPrimary}> {provider.provider}</Text>
              <Text color={theme.textMuted}> · </Text>
              <Text color={provider.cacheRead > 0 ? theme.success : theme.textMuted}>
                {fmtRatioPct(provider.hitRatio)}
              </Text>
              <Text color={theme.textMuted}> · read </Text>
              <Text color={theme.textPrimary}>{provider.cacheRead.toLocaleString('en-US')}</Text>
              <Text color={theme.textMuted}> · write </Text>
              <Text color={theme.textSecondary}>{provider.cacheWrite.toLocaleString('en-US')}</Text>
              {provider.cacheWrite5m !== undefined && provider.cacheWrite1h !== undefined ? (
                <>
                  <Text color={theme.textMuted}> (</Text>
                  <Text color={theme.textPrimary}>
                    5m {provider.cacheWrite5m.toLocaleString('en-US')}
                  </Text>
                  <Text color={theme.textMuted}>, </Text>
                  <Text color={theme.textSecondary}>
                    1h {provider.cacheWrite1h.toLocaleString('en-US')}
                  </Text>
                  <Text color={theme.textMuted}>)</Text>
                </>
              ) : null}
            </Text>
          ))}
        </Box>
      ) : null}
    </Box>
  );
}
export function MemoryContextSection({ data }: { data: ContextPanelData }): React.ReactElement {
  const ctx = data.memoryContext;
  if (!ctx || (Object.keys(ctx.memories).length === 0 && ctx.transitions.length === 0)) {
    return (
      <Box flexDirection="column" marginTop={1}>
        <SectionLabel>SAGE IN CONTEXT</SectionLabel>
        <Text color={theme.textMuted}>No memory has entered this session context.</Text>
      </Box>
    );
  }
  const records = Object.values(ctx.memories)
    .slice()
    .sort((a, b) => {
      if (b.lastSeenAt !== a.lastSeenAt) return b.lastSeenAt < a.lastSeenAt ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
  let active = 0;
  let pending = 0;
  let exited = 0;
  for (const m of records) {
    if (m.state === 'active') active++;
    else if (m.state === 'injected') pending++;
    else exited++;
  }
  return (
    <Box flexDirection="column" marginTop={1}>
      <SectionLabel>SAGE IN CONTEXT</SectionLabel>
      <Text>
        <Text color={theme.success}>{`${active} ctx`}</Text>
        <Text color={theme.warn}>{` · ${pending} pending`}</Text>
        <Text color={theme.textMuted}>{` · ${exited} left · exact provider request snapshot`}</Text>
      </Text>
      {records.slice(0, 6).map((memory) => {
        const stateLabel =
          memory.state === 'active' ? 'CONTEXT' : memory.state === 'injected' ? 'PENDING' : 'LEFT';
        const arrow = memory.state === 'exited' ? '↳' : '↲';
        const stateColor =
          memory.state === 'active'
            ? theme.success
            : memory.state === 'injected'
              ? theme.warn
              : theme.textMuted;
        return (
          <Box key={memory.id} flexDirection="column" marginTop={1}>
            <Text>
              <Text color={stateColor}>{`${arrow} ${stateLabel.padEnd(7)}`}</Text>
              <Text color={theme.assistant}>{memory.id}</Text>
              <Text color={theme.textMuted}>{` [${memory.kind}] ${memory.persistence}`}</Text>
            </Text>
            <Text color={theme.textSecondary}>{memory.text}</Text>
          </Box>
        );
      })}
      {data.memoryContext.transitions.length > 0 ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={theme.textSecondary}>CAME / WENT</Text>
          {data.memoryContext.transitions.slice(0, 6).map((transition) => (
            <Text
              key={transition.id}
              color={transition.action === 'exited' ? theme.textMuted : theme.success}
            >
              {`${transition.action === 'exited' ? '↳' : '↲'} ${transition.action.padEnd(8)} ${transition.memoryId} · ${transition.reason}`}
            </Text>
          ))}
        </Box>
      ) : null}
    </Box>
  );
}
