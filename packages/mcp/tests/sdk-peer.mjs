import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const server = new Server(
  { name: 'sdk-test', version: '1' },
  { capabilities: { logging: {}, tools: { listChanged: true } } },
);
let revision = 0;
server.setRequestHandler(ListToolsRequestSchema, async () => {
  if (process.argv.includes('--fail-list')) throw new Error('Discovery unavailable');
  if (process.argv.includes('--empty-list')) return { tools: [] };
  return {
    tools: [
      { name: 'probe', description: `revision ${++revision}`, inputSchema: { type: 'object' } },
    ],
  };
});
server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
  await extra.sendNotification({
    method: 'notifications/message',
    params: { level: 'info', data: 'ready' },
  });
  const progressToken = params._meta?.progressToken;
  if (progressToken !== undefined)
    await extra.sendNotification({
      method: 'notifications/progress',
      params: { progressToken, progress: 1, total: 2 },
    });
  return {
    content: [{ type: 'text', text: 'received' }],
    isError: params.arguments?.fail === true,
  };
});
await server.connect(new StdioServerTransport());
