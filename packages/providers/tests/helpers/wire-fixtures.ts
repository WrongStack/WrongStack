import type { JSONSchema, Request, Tool } from '@wrongstack/contracts/types';
import type { BuildBodyContext } from '../../src/model-output-limits.js';

/**
 * Shared, correctly-typed fixtures for tests that drive a wire format's
 * `buildUrl` / `buildHeaders` / `buildBody` directly, or hand tool definitions
 * to a provider. Keeping them here means the tests track the real contract
 * types instead of casting around them.
 */

/** `buildUrl`/`buildHeaders` take (value, req); none of the presets read `req`. */
export const WIRE_REQ: Request = { model: 'wire-stub-model', messages: [] };

/** The context `buildBody` receives from `WireFormatProvider`, minus the provider id. */
export function wireCtx(format: {
  capabilities: BuildBodyContext['capabilities'];
}): BuildBodyContext {
  return { capabilities: format.capabilities };
}

/**
 * A minimal but contract-complete `Tool`. Providers only serialise
 * name/description/inputSchema; the host-side fields are set to inert values.
 */
export function stubTool(
  name: string,
  description = '',
  inputSchema: JSONSchema = { type: 'object' },
): Tool {
  return {
    name,
    description,
    inputSchema,
    permission: 'auto',
    mutating: false,
    async execute() {
      return undefined;
    },
  };
}
