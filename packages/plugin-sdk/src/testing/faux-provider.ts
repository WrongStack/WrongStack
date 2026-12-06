import type {
  Capabilities,
  ContentBlock,
  Provider,
  Request,
  Response,
  StopReason,
  StreamEvent,
  Usage,
} from '@wrongstack/contracts/types';

export interface FauxTurn {
  content: ContentBlock[];
  stopReason?: StopReason | undefined;
  usage?: Usage | undefined;
  model?: string | undefined;
}

export type FauxTurnHandler = (req: Request, callIndex: number) => FauxTurn | Promise<FauxTurn>;

export interface FauxProviderOptions {
  id?: string | undefined;
  model?: string | undefined;
  capabilities?: Partial<Capabilities> | undefined;
  /** Scripted turns served in FIFO order, or a dynamic handler function. */
  turns?: readonly FauxTurn[] | FauxTurnHandler | undefined;
}

const DEFAULT_CAPABILITIES: Capabilities = {
  tools: true,
  parallelTools: true,
  vision: false,
  reasoning: false,
  streaming: false,
  promptCache: false,
  systemPrompt: true,
  jsonMode: true,
  maxContext: 200_000,
  cacheControl: 'none',
};

let fauxToolUseCounter = 0;

/** Shorthand for a plain text assistant turn (`stopReason: 'end_turn'`). */
export function fauxText(text: string, usage?: Usage): FauxTurn {
  return {
    content: [{ type: 'text', text }],
    stopReason: 'end_turn',
    ...(usage ? { usage } : {}),
  };
}

/** Shorthand for an assistant turn that invokes one tool (`stopReason: 'tool_use'`). */
export function fauxToolUse(
  name: string,
  input: Record<string, unknown> = {},
  id?: string,
): FauxTurn {
  fauxToolUseCounter += 1;
  return {
    content: [
      {
        type: 'tool_use',
        id: id ?? `faux_call_${fauxToolUseCounter}`,
        name,
        input,
      },
    ],
    stopReason: 'tool_use',
  };
}

/**
 * Deterministic, zero-network Provider implementation for testing WrongStack
 * plugins end-to-end against the real Agent loop, ToolExecutor, hooks, and
 * `api.llm`.
 *
 * Records every {@link Request} the model receives so tests can assert exact
 * system prompt sections, tool catalogs, and conversation history.
 */
export class FauxProvider implements Provider {
  readonly id: string;
  readonly capabilities: Capabilities;
  readonly defaultModel: string;
  readonly requests: Request[] = [];

  private readonly queue: FauxTurn[] = [];
  private handler: FauxTurnHandler | undefined;
  private callCount = 0;

  constructor(opts: FauxProviderOptions = {}) {
    this.id = opts.id ?? 'faux';
    this.defaultModel = opts.model ?? 'faux-model';
    this.capabilities = { ...DEFAULT_CAPABILITIES, ...opts.capabilities };
    if (typeof opts.turns === 'function') {
      this.handler = opts.turns;
    } else if (Array.isArray(opts.turns)) {
      this.queue.push(...opts.turns);
    }
  }

  /** Append one or more scripted turns to the FIFO queue. */
  enqueue(...turns: FauxTurn[]): this {
    this.queue.push(...turns);
    return this;
  }

  /** Replace the dynamic turn handler (used when the FIFO queue is empty). */
  setHandler(handler: FauxTurnHandler | undefined): this {
    this.handler = handler;
    return this;
  }

  private async nextResponse(req: Request, signal: AbortSignal): Promise<Response> {
    if (signal.aborted) {
      throw new Error('FauxProvider request aborted.');
    }
    const index = this.callCount++;
    this.requests.push(req);

    let turn: FauxTurn;
    if (this.queue.length > 0) {
      turn = this.queue.shift()!;
    } else if (this.handler) {
      turn = await this.handler(req, index);
    } else {
      throw new Error(
        `FauxProvider exhausted: received unexpected request #${index + 1} with no queued turns or handler.`,
      );
    }

    const stopReason: StopReason =
      turn.stopReason ??
      (turn.content.some((block) => block.type === 'tool_use') ? 'tool_use' : 'end_turn');
    return {
      content: turn.content,
      stopReason,
      usage: turn.usage ?? { input: 10, output: 10 },
      model: turn.model ?? req.model ?? this.defaultModel,
    };
  }

  async complete(req: Request, opts: { signal: AbortSignal }): Promise<Response> {
    return this.nextResponse(req, opts.signal);
  }

  async *stream(req: Request, opts: { signal: AbortSignal }): AsyncIterable<StreamEvent> {
    const response = await this.nextResponse(req, opts.signal);
    for (const block of response.content) {
      if (block.type === 'text') {
        yield { type: 'text_delta', text: block.text };
      } else if (block.type === 'thinking') {
        yield { type: 'thinking_delta', text: block.thinking };
      } else if (block.type === 'tool_use') {
        yield { type: 'tool_use_start', id: block.id, name: block.name };
        yield { type: 'tool_use_stop', id: block.id, input: block.input };
      }
    }
    yield { type: 'message_stop', stopReason: response.stopReason, usage: response.usage };
  }
}
