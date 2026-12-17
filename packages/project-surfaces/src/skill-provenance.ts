/** `source` is the discovery layer; `sourceUrl` is the scoped install record,
 * not necessarily a URL. Only the github: form is handled by the updater. */
export function skillProvenance(sourceUrl: unknown) {
  const value = typeof sourceUrl === 'string' ? sourceUrl : '';
  const match = /^(github:|https?:\/\/github\.com\/)([\w-]+)\/([\w.-]+)$/.exec(value);
  const repository =
    match && match[3] !== '.' && match[3] !== '..'
      ? `https://github.com/${match[2]}/${match[3]}`
      : '';
  const imported = value.startsWith('import:') && value.slice('import:'.length).trim() !== '';
  return {
    repository,
    canUpdate: Boolean(repository) && value.startsWith('github:'),
    canUninstall: Boolean(repository) || imported,
  };
}

export function skillOriginTool(source: unknown, tool: unknown): string {
  if (source === 'claude-project' || source === 'claude-user') return 'Claude';
  if (source !== 'foreign' || typeof tool !== 'string') return '';
  return tool.charAt(0).toUpperCase() + tool.slice(1);
}
