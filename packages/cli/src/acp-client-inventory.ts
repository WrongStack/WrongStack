import type { AcpClientInventory } from '@wrongstack/contracts/types/acp-runtime';
import { color } from '@wrongstack/core/utils';
import { detectInstalledAcpClients } from '@wrongstack/runtime/host';
import type { TerminalRenderer } from './renderer.js';

export function writeAcpClients(renderer: TerminalRenderer, inventory: AcpClientInventory): void {
  const status = {
    'custom-agent': 'can add WrongStack as a custom ACP agent',
    'extension-needed': 'install the ACP Client extension to connect',
    'ai-assistant': 'add a custom ACP agent in AI Assistant',
    terminal: 'run WrongStack in an Orca worktree terminal',
  };
  renderer.write(`\n  ${color.bold('ACP clients on this computer')}\n`);
  if (inventory.command) renderer.write(`  WrongStack ACP command: ${inventory.command} acp\n`);
  else renderer.write('  Install the WrongStack CLI to make wstack available to your editor.\n');
  if (!inventory.clients.length) renderer.write('  No supported clients detected.\n');
  for (const client of inventory.clients) {
    renderer.write(`\n  ${color.bold(client.name)} — ${status[client.status]}\n`);
    if (client.config) renderer.write(`    ${client.config.replaceAll('\n', '\n    ')}\n`);
    renderer.write(`    ${client.guide}\n`);
  }
  renderer.write('\n  Any ACP client that accepts a custom stdio command can use wstack acp.\n\n');
}

export async function listAcpClients(renderer: TerminalRenderer, json: boolean): Promise<number> {
  const inventory = await detectInstalledAcpClients();
  if (json) renderer.write(JSON.stringify(inventory) + '\n');
  else writeAcpClients(renderer, inventory);
  return 0;
}
