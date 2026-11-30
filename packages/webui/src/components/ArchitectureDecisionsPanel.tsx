import { AdrWorkspace } from '@wrongstack/project-surfaces/adr/AdrWorkspace';
import type { AdrClient } from '@wrongstack/project-surfaces/adr/adr-model';
import { useMemo } from 'react';
import { invokePortableCommand } from '@/lib/portable-command-rpc';
import { useSessionStore } from '@/stores';

/** `/adr` over the WebUI's WebSocket, named for the conversation whose project it reviews. */
export function useAdrClient(sessionId: string): AdrClient {
  return useMemo(
    () => ({
      async run(args: string, signal?: AbortSignal) {
        const result = await invokePortableCommand(
          'adr',
          args,
          signal ? { sessionId, signal } : { sessionId },
        );
        if (result.error) throw new Error(result.error);
        return result.message ?? '';
      },
    }),
    [sessionId],
  );
}

/** The shared Architecture Decision Records surface, on the conversation's project. */
export function ArchitectureDecisionsPanel({ sessionId }: { sessionId: string }) {
  const projectRoot = useSessionStore((state) => state.projectRoot);
  const client = useAdrClient(sessionId);
  return <AdrWorkspace client={client} scopeKey={`${projectRoot ?? ''}\u0000${sessionId}`} />;
}
