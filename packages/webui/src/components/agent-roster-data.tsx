import type { RosterMetadata } from '@wrongstack/webui-protocol';
import { Activity, Bookmark, BookOpen, BrainCircuit, Building2, Settings } from 'lucide-react';

export const ROSTER_UPDATE_DEBOUNCE_MS = 300;

// ── Types ──────────────────────────────────────────────────────────────

export interface RosterAgentEntry extends RosterMetadata {
  role: string;
  name: string;
  summary: string;
  tools: number;
  budget: {
    timeoutMs?: number;
    maxIterations?: number;
    maxToolCalls?: number;
  };
  /** Customization status — loaded from server-side agent-roster handler. */
  customized?: boolean;
  hasIdentity?: boolean;
  entryCount?: number;
  totalBytes?: number;
  lastCapture?: string | null;
  sessionCaptureCount?: number;
  needsSummarization?: boolean;
  custom?: boolean;
  systemProtected?: boolean;
  baseRole?: string;
  taskTypes?: string[];
}

export interface CustomRosterStats {
  role: string;
  exists: boolean;
  entryCount: number;
  totalBytes: number;
  lastCapture: string | null;
  cooldownRemainingMs: number;
  sessionCaptureCount: number;
  needsSummarization: boolean;
  hasIdentity: boolean;
  hasConfig: boolean;
  hasKnowledge: boolean;
  conflictCount?: number;
  sharedLearnedExists?: boolean;
  sharedIdentityExists?: boolean;
  learningEnabled: boolean;
  lifetimeCaptureCount: number;
  lastCaptureSource: 'automatic' | 'manual' | 'taught' | null;
  isConsolidated?: boolean;
  consolidation?: {
    consolidatedAt: string;
    sourceEntryCount: number;
    sourceBytes: number;
    consolidatedBytes: number;
    trigger: 'manual' | 'automatic';
    model?: string;
    /** Raw buffer archived and reset after the pass. */
    pruned?: boolean;
    archivePath?: string;
    /** Skill addenda refreshed by the pass. */
    skills?: string[];
  } | null;
  /** Skills this project has written a dedicated addendum for. */
  skills?: string[];
  /** Captured directives already routed to a skill, awaiting distillation. */
  skilledEntryCount?: number;
  /**
   * How the buffer is performing rather than how big it is.
   *
   * `lifetimeCaptureCount` measures volume, which says nothing about whether the
   * agent is learning the right things. These do: how many directives have
   * actually been exercised on a task, how many never have, and what share of
   * those applications ended in a successful task. `directiveHitRate` is null
   * until at least one directive has been exercised.
   */
  appliedEntryCount?: number;
  deadEntryCount?: number;
  directiveHitRate?: number | null;
}

// ── Tab definitions ────────────────────────────────────────────────────

export type RosterTab = 'live' | 'officemap' | 'catalog' | 'learning' | 'memory' | 'customize';

interface TabDef {
  id: RosterTab;
  icon: React.ReactNode;
  /** i18n key resolved at render time — this module is hook-free by design. */
  labelKey: string;
}

export const TABS: TabDef[] = [
  { id: 'live', icon: <Activity className="h-4 w-4" />, labelKey: 'activity:agentRoster.tabLive' },
  {
    id: 'officemap',
    icon: <Building2 className="h-4 w-4" />,
    labelKey: 'activity:agentRoster.tabOfficeMap',
  },
  {
    id: 'catalog',
    icon: <Bookmark className="h-4 w-4" />,
    labelKey: 'activity:agentRoster.tabCatalog',
  },
  {
    id: 'learning',
    icon: <BookOpen className="h-4 w-4" />,
    labelKey: 'activity:agentRoster.tabLearning',
  },
  {
    id: 'memory',
    icon: <BrainCircuit className="h-4 w-4" />,
    labelKey: 'activity:agentRoster.tabMemory',
  },
  {
    id: 'customize',
    icon: <Settings className="h-4 w-4" />,
    labelKey: 'activity:agentRoster.tabCustomize',
  },
];

// ── Helpers for fleet agent displays ───────────────────────────────────
