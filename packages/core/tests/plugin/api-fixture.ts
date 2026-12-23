import type { Config, Tool } from '../../src/index.js';
import {
  Container,
  DefaultLogger,
  DefaultPluginAPI,
  EventBus,
  Pipeline,
  ProviderRegistry,
  ToolRegistry,
} from '../../src/index.js';

// The init contract requires a read-only surface; the host also asks for asReadonly().
function testPipeline<T>() {
  const pipeline = new Pipeline<T>();
  return { ...pipeline.asReadonly(), asReadonly: () => pipeline.asReadonly() };
}
export function makePipelines(): ConstructorParameters<typeof DefaultPluginAPI>[0]['pipelines'] {
  return {
    request: testPipeline(),
    response: testPipeline(),
    toolCall: testPipeline(),
    userInput: testPipeline(),
    assistantOutput: testPipeline(),
    contextWindow: testPipeline(),
  };
}
export const baseConfig: Config = {
  providers: {},
  log: { level: 'error' },
} as never as Config;

export const tool = (name: string): Tool => ({
  name,
  description: '',
  inputSchema: { type: 'object' },
  permission: 'auto',
  mutating: false,
  async execute() {
    return '';
  },
});

export function mkApi(): {
  api: DefaultPluginAPI;
  toolRegistry: ToolRegistry;
  providerRegistry: ProviderRegistry;
} {
  const container = new Container();
  const events = new EventBus();
  const pipelines = makePipelines();
  const toolRegistry = new ToolRegistry();
  const providerRegistry = new ProviderRegistry();
  const log = new DefaultLogger({ level: 'error' });
  const api = new DefaultPluginAPI({
    ownerName: 'plugin-x',
    container,
    events,
    pipelines,
    toolRegistry,
    providerRegistry,
    config: baseConfig,
    log,
  });
  return { api, toolRegistry, providerRegistry };
}
