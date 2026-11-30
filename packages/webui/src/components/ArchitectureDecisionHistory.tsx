import type { ArchitectureDecision } from '@wrongstack/core/storage';
import { AdrHistory } from '@wrongstack/project-surfaces/adr/AdrHistory';
import { useAdrClient } from './ArchitectureDecisionsPanel';

/** A decision's revision history (the shared surface), on the conversation's project. */
export function ArchitectureDecisionHistory({
  record,
  sessionId,
}: {
  record: ArchitectureDecision;
  sessionId: string;
}) {
  return <AdrHistory record={record} client={useAdrClient(sessionId)} />;
}
