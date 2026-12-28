export interface GitHubFilters {
  mention?: string | undefined;
  label?: string | undefined;
  branch?: string | undefined;
  draft?: boolean | undefined;
  conclusion?: string | undefined;
  excludeBots?: boolean | undefined;
  /**
   * Let anyone start a run by writing a comment, review, issue or pull request.
   * Without it only the repository's owner, members and collaborators can: on a
   * public repository everybody else can write too, and the text becomes part of
   * the agent's task.
   */
  anyAuthor?: boolean | undefined;
}

const TRUSTED_ASSOCIATIONS: readonly unknown[] = ['OWNER', 'MEMBER', 'COLLABORATOR'];
const BOOLEAN_FILTERS = ['draft', 'excludeBots', 'anyAuthor'];

export function validateGitHubFilters(filters: GitHubFilters): void {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters))
    throw new Error('Invalid GitHub filters');
  for (const [key, value] of Object.entries(filters)) {
    if (![...BOOLEAN_FILTERS, 'mention', 'label', 'branch', 'conclusion'].includes(key))
      throw new Error('Unknown GitHub filter');
    if (value === undefined) continue;
    if (BOOLEAN_FILTERS.includes(key)) {
      if (typeof value !== 'boolean') throw new Error(`Invalid GitHub ${key} filter`);
    } else if (['mention', 'label', 'branch', 'conclusion'].includes(key)) {
      if (
        typeof value !== 'string' ||
        !value.trim() ||
        value.length > 256 ||
        /[\x00-\x1f]/.test(value)
      )
        throw new Error(`Invalid GitHub ${key} filter`);
    } else throw new Error('Unknown GitHub filter');
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Did someone without repository access cause this event with their own text?
 * An outsider's issue that a maintainer labels, assigns or closes is the
 * maintainer's decision, so then the sender is not the author.
 */
function isOutsiderText(data: Record<string, unknown>): boolean {
  const reply = data['comment'] ?? data['review'];
  const post = data['pull_request'] ?? data['issue'];
  if (reply === undefined) {
    if (post === undefined) return false;
    const author = record(record(post)['user'])['login'];
    const sender = record(data['sender'])['login'];
    if (typeof author === 'string' && typeof sender === 'string' && author !== sender) return false;
  }
  return !TRUSTED_ASSOCIATIONS.includes(record(reply ?? post)['author_association']);
}

/** Used by signed ingestion and read-only preview; missing fields never satisfy a filter. */
export function evaluateGitHubFilters(
  filters: GitHubFilters | undefined,
  payload: unknown,
): { matches: boolean; reasons: string[] } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    throw new Error('Invalid GitHub event');
  const data = record(payload);
  const reasons: string[] = [];
  if (filters?.anyAuthor !== true && isOutsiderText(data)) reasons.push('author');
  if (!filters) return { matches: reasons.length === 0, reasons };
  validateGitHubFilters(filters);
  const issue = record(data['pull_request'] ?? data['issue']);
  const comment = record(data['comment']);
  const check = record(data['check_run'] ?? data['check_suite']);
  if (
    filters.mention &&
    (typeof comment['body'] !== 'string' || !comment['body'].includes(filters.mention))
  )
    reasons.push('mention');
  if (
    filters.label &&
    (!Array.isArray(issue['labels']) ||
      !issue['labels'].some((label) =>
        typeof label === 'string'
          ? label === filters.label
          : record(label)['name'] === filters.label,
      ))
  )
    reasons.push('label');
  if (filters.branch) {
    const branch =
      record(issue['base'])['ref'] ??
      check['head_branch'] ??
      record(check['check_suite'])['head_branch'] ??
      (typeof data['ref'] === 'string' &&
      (data['ref_type'] === undefined || data['ref_type'] === 'branch')
        ? data['ref'].replace(/^refs\/heads\//, '')
        : undefined);
    if (branch !== filters.branch) reasons.push('branch');
  }
  if (filters.draft !== undefined && issue['draft'] !== filters.draft) reasons.push('draft');
  if (filters.conclusion && check['conclusion'] !== filters.conclusion) reasons.push('conclusion');
  const sender = record(data['sender']);
  if (
    filters.excludeBots &&
    (typeof sender['type'] !== 'string' ||
      !['User', 'Organization'].includes(sender['type']) ||
      typeof sender['login'] !== 'string' ||
      sender['login'].endsWith('[bot]'))
  )
    reasons.push('bot');
  return { matches: reasons.length === 0, reasons };
}
