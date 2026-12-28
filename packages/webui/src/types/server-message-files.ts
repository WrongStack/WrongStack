import type { SessionScopedPayload } from './protocol-core.js';

/** Both sides of a changed image; a side is absent when the file was added or deleted. */
export interface GitImageDiff {
  old?: string | undefined;
  new?: string | undefined;
  oldBytes?: number | undefined;
  newBytes?: number | undefined;
}

export type WSFilesGitServerMessage =
  | {
      type: 'codebase.index.server.shutdown_result';
      payload: {
        requestId?: string | undefined;
        stopped: boolean;
        pid?: number | undefined;
        reason?: string | undefined;
      };
    }
  | {
      type: 'files.tree';
      payload: {
        root: string;
        tree: unknown[];
        error?: string | undefined;
        sessionId?: string | undefined;
      };
    }
  | {
      type: 'files.read';
      payload: {
        requestId?: string | undefined;
        filePath: string;
        content: string;
        /** Server refused content: NUL byte detected (see handleFilesRead). */
        binary?: boolean | undefined;
        /** Server refused content: file exceeds the 2 MB display cap. */
        tooLarge?: boolean | undefined;
        error?: string | undefined;
        sessionId?: string | undefined;
      };
    }
  | {
      /** A project image as a data URL (see `lib/project-image.ts`). */
      type: 'files.image';
      payload: {
        requestId?: string | undefined;
        filePath: string;
        dataUrl?: string | undefined;
        bytes?: number | undefined;
        /** The bytes are not a raster image the browser should show. */
        notImage?: boolean | undefined;
        tooLarge?: boolean | undefined;
        error?: string | undefined;
        sessionId?: string | undefined;
      };
    }
  | {
      type: 'files.skeleton_result';
      payload: {
        filePath: string;
        lang?: string | undefined;
        skeleton: string;
        stats?:
          | {
              originalLines: number;
              skeletonLines: number;
              tokenSavingsPercent: number;
              symbolCount: number;
            }
          | undefined;
        error?: string | undefined;
      };
    }
  | {
      type: 'files.written';
      payload: {
        filePath: string;
        success: boolean;
        error?: string | undefined;
        sessionId?: string | undefined;
      };
    }
  | {
      type: 'files.created';
      payload: {
        filePath: string;
        success: boolean;
        error?: string | undefined;
        sessionId?: string | undefined;
      };
    }
  | {
      type: 'files.deleted';
      payload: {
        filePath: string;
        success: boolean;
        error?: string | undefined;
        sessionId?: string | undefined;
      };
    }
  | {
      type: 'files.renamed';
      payload: {
        oldPath: string;
        newPath: string;
        success: boolean;
        error?: string | undefined;
        sessionId?: string | undefined;
      };
    }
  | {
      type: 'files.moved';
      payload: {
        srcPath: string;
        destPath: string;
        success: boolean;
        error?: string | undefined;
        sessionId?: string | undefined;
      };
    }
  | {
      type: 'git.info';
      payload: {
        branch: string;
        added: number;
        deleted: number;
        untracked: number;
        behind: number;
        ahead: number;
      };
    }
  | {
      type: 'git.action_result';
      payload: {
        action: 'stage' | 'unstage' | 'discard' | 'commit';
        ok: boolean;
        paths?: string[] | undefined;
        message?: string | undefined;
        error?: string | undefined;
      };
    }
  | {
      type: 'git.changes';
      payload: {
        files: Array<{
          path: string;
          status: string;
          added: number;
          deleted: number;
          staged: boolean;
        }>;
        /**
         * Aggregate status per directory (repo-relative keys): the
         * highest-ranked child status, computed server-side — replaces the
         * old client-side prefix-scan heuristic in FileExplorer.
         */
        dirs?: Record<string, string> | undefined;
        /** Repo→project path prefix ('' when equal) — see repoRelativePrefix. */
        repoPrefix?: string | undefined;
        error?: string | undefined;
      };
    }
  | {
      type: 'git.history';
      payload: {
        commits: Array<{
          hash: string;
          parents: string[];
          author: string;
          email: string;
          authoredAt: string;
          subject: string;
          refs: string[];
        }>;
        refs: Array<{
          name: string;
          shortName: string;
          kind: 'local' | 'remote' | 'tag';
          hash: string;
          current: boolean;
        }>;
        activity?: { today: string; counts: Record<string, number> } | null;
        currentBranch: string;
        repoRoot: string;
        hasMore: boolean;
        skip: number;
        error?: string | undefined;
      };
    }
  | {
      type: 'git.commit_detail';
      payload: {
        hash: string;
        fullHash?: string | undefined;
        parents?: string[] | undefined;
        author?: string | undefined;
        email?: string | undefined;
        authoredAt?: string | undefined;
        body?: string | undefined;
        files?:
          | Array<{
              path: string;
              previousPath?: string | undefined;
              added: number;
              deleted: number;
              binary?: boolean | undefined;
            }>
          | undefined;
        truncated?: boolean | undefined;
        error?: string | undefined;
      };
    }
  | {
      type: 'git.commit_file_diff';
      payload: {
        hash: string;
        path: string;
        previousPath?: string | undefined;
        oldText?: string | undefined;
        newText?: string | undefined;
        binary?: boolean | undefined;
        tooLarge?: boolean | undefined;
        error?: string | undefined;
      };
    }
  | {
      type: 'git.diff';
      payload: {
        path: string;
        oldText?: string | undefined;
        newText?: string | undefined;
        binary?: boolean | undefined;
        tooLarge?: boolean | undefined;
        error?: string | undefined;
        /** A changed image: HEAD and working-tree versions as data URLs. */
        image?: GitImageDiff | undefined;
      };
    }
  | {
      type: 'projects.list';
      payload: {
        projects: Array<{
          name: string;
          root: string;
          slug: string;
          lastSeen?: string | undefined;
        }>;
      };
    }
  | {
      type: 'projects.added';
      payload: { name: string; root: string; slug: string; message: string };
    }
  | { type: 'projects.selected'; payload: { root: string; name: string; message: string } }
  | { type: 'working_dir.changed'; payload: { cwd: string; projectRoot: string } }
  | { type: 'file.saved'; payload: SessionScopedPayload & { filePath: string } }
  | {
      type: 'codemap.file_event';
      payload: SessionScopedPayload & {
        filePath: string;
        operation: 'read' | 'write' | 'edit' | 'delete' | 'rename';
        phase: 'started' | 'completed' | 'changed';
        source: 'tool' | 'editor' | 'deterministic' | 'watcher' | 'external';
        at: number;
        traceId?: string | undefined;
        agentId?: string | undefined;
        agentName?: string | undefined;
        toolUseId?: string | undefined;
        toolName?: string | undefined;
        line?: number | undefined;
        endLine?: number | undefined;
      };
    }
  | {
      type: 'codemap.index_updated';
      payload: {
        at: number;
        ready: boolean;
        reason: 'index_complete';
      };
    };
