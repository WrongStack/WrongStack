import type { Config } from '@wrongstack/contracts/types/config';
import type { Logger } from '@wrongstack/contracts/types/logger';

/**
 * The calling conversation's tool context, as far as the management tools read it. A host with
 * one conversation per tab keys per-conversation state on `eventSessionId()` / `session.id`.
 */
export type ManageToolCallerContext =
  | { eventSessionId?: (() => string) | undefined; session?: { id?: string } }
  | undefined;

export interface FallbackManageToolOptions {
  /** Returns the live config (re-read each call so changes are honored). */
  getConfig: () => Config;
  /**
   * Persist config mutations and let the host mirror the result into its
   * in-memory store.
   */
  updateConfig: (
    mutate: (cfg: Record<string, unknown>) => void,
    /** For leaf updates, project only touched branches onto the layered live config. */
    livePatch?: (current: Config) => Partial<Config>,
  ) => Promise<void>;
  /** Optional secure interactive input callback for secrets such as API keys. */
  requestInput?: ((prompt: string) => Promise<string>) | undefined;
  /**
   * Optional live provider/model switch (the host's switchProviderAndModel).
   * When present, `leader_model_set` routes leader changes through it so the
   * live agent context (provider instance, model, context caps) follows the
   * config write. Returns an error string on failure, null on success —
   * mirroring cli-main's switch callback. When absent, the tool persists the
   * config and reports that the live session keeps its current model.
   */
  switchProviderAndModel?:
    | ((
        providerId: string,
        modelId: string,
        /**
         * The calling conversation's tool context. A host with one conversation per tab
         * switches the tab that called the tool (`eventSessionId()` / `session.id`).
         */
        context?: ManageToolCallerContext,
      ) => Promise<string | null>)
    | undefined;
  /** Optional logger for internal warnings. */
  logger?: Logger | undefined;
}
