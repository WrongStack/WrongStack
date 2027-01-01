import type {
  SpecAnalysis,
  Specification,
  SpecRequirement,
  SpecSection,
  SpecValidationResult,
} from '@wrongstack/contracts/types';

function headingText(line: string): string {
  return /^(?: {4}| {0,3}\t)/.test(line) ? '' : line.trim().replace(/[ \t]+#+$/, '');
}

// Keep inline examples intact when interpreting comments and requirement tags.
function codeRanges(text: string): Map<number, number> {
  const runs = [...text.matchAll(/`+/g)];
  const ends = new Map<number, number>();
  const next = new Map<number, number>();
  for (let i = runs.length - 1; i >= 0; i--) {
    const run = runs[i]!;
    const close = next.get(run[0].length);
    if (close !== undefined) ends.set(run.index, close);
    next.set(run[0].length, run.index + run[0].length);
  }
  return ends;
}

export class SpecParser {
  parse(content: string): Specification {
    // Split on every line ending: a CRLF spec left `\r` on each line, and the
    // fence matcher's `(.*)$` cannot cross it — fenced code then parsed as
    // requirements and a `##` inside the fence ended the section early.
    const lines = content.split(/\r\n?|\n/);
    // "An HTML comment is invisible content, not document structure" is the
    // parser's stated invariant (see extractRequirements), but the structural
    // extractors below matched raw lines — so a multi-line `<!-- ... -->` block
    // (a commented-out old title, a drafted-out section) was promoted to
    // structure: the title/version flow into the board, the task graph, and
    // `/sdd show`, and a ghost `## Acceptance Criteria` section silenced
    // analyze()'s gap and could clear fromSpec's completeness gate on content
    // the author had explicitly commented out. One pre-pass computes, per line,
    // the text visible outside comment regions (fence precedence identical to
    // extractRequirements: a fence region never opens or closes a comment);
    // structure matching reads this view, while content is still collected from
    // the raw lines.
    const structure = this.visibleStructureLines(lines);
    const sections = this.extractSections(lines, structure);
    const requirements = this.extractRequirements(lines);
    const now = Date.now();

    return {
      id: crypto.randomUUID(),
      title: this.extractTitle(lines, structure),
      version: this.extractVersion(lines, structure),
      status: 'draft',
      overview: this.extractOverview(lines, structure),
      sections,
      requirements,
      createdAt: now,
      updatedAt: now,
    };
  }

  private extractTitle(_lines: readonly string[], structure: readonly string[]): string {
    for (let i = 0; i < structure.length; i++) {
      const m = /^#\s+(.+)/.exec(headingText(structure[i] ?? ''));
      if (m?.[1]) return m[1];
    }
    return 'Untitled Specification';
  }

  private extractVersion(_lines: readonly string[], structure: readonly string[]): string {
    for (let i = 0; i < structure.length; i++) {
      const m = /\bversion[:\s]+(\d+\.\d+\.\d+)/i.exec((structure[i] ?? '').trim());
      if (m?.[1]) return m[1];
    }
    return '0.0.1';
  }

  /**
   * Per-line text visible outside HTML comment and fenced-code regions, for
   * structural matching only — content extraction keeps the raw lines.
   * Precedence mirrors extractRequirements: inside a comment a fence marker
   * never opens a code block, and inside a fence a comment marker never opens
   * a comment. Fenced lines map to `''` so callers match structure solely via
   * this array without re-scanning raw lines for fences.
   */
  private visibleStructureLines(lines: readonly string[]): string[] {
    const out: string[] = new Array(lines.length);
    let inComment = false;
    let fence: string | undefined;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (inComment) {
        const comment = this.stripHtmlComments(line, true);
        inComment = comment.inComment;
        out[i] = comment.visible;
        continue;
      }
      const nextFence = this.updateFence(line, fence);
      const inFence = fence !== undefined || nextFence !== undefined;
      fence = nextFence;
      if (inFence) {
        out[i] = '';
        continue;
      }
      const comment = this.stripHtmlComments(line, false);
      inComment = comment.inComment;
      out[i] = comment.hadComment ? comment.visible : line;
    }
    return out;
  }

  private updateFence(line: string, fence: string | undefined): string | undefined {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    const markerRun = marker?.[1];
    if (fence) {
      if (
        markerRun &&
        markerRun[0] === fence[0] &&
        markerRun.length >= fence.length &&
        !marker?.[2]?.trim()
      ) {
        return undefined;
      }
      return fence;
    }
    if (markerRun?.startsWith('`') && marker?.[2]?.includes('`')) return undefined;
    return markerRun;
  }

  private extractOverview(lines: readonly string[], structure: readonly string[]): string {
    const overviewLines: string[] = [];
    let inOverview = false;
    let foundHeading = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const visibleLine = headingText(structure[i] ?? '');
      if (/^##\s+Overview/i.test(visibleLine)) {
        inOverview = true;
        foundHeading = true;
        continue;
      }
      if (foundHeading && /^##\s+/.test(visibleLine)) break;
      if (inOverview) overviewLines.push(line);
    }

    return overviewLines.join('\n').trim() || 'No overview provided';
  }

  private extractSections(lines: readonly string[], structure: readonly string[]): SpecSection[] {
    const sections: SpecSection[] = [];
    let currentSection: Partial<SpecSection> | null = null;
    let currentLines: string[] = [];
    let depth = 1;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const visibleLine = headingText(structure[i] ?? '');
      const h2 = /^##\s+(.+)/.exec(visibleLine);
      const h3 = /^###\s+(.+)/.exec(visibleLine);

      if (h2) {
        if (currentSection && currentLines.length > 0) {
          sections.push({
            type: this.mapSectionType(currentSection.title!),
            title: currentSection.title!,
            level: depth,
            content: currentLines.join('\n').trim(),
          });
        }
        currentSection = { title: h2[1]! };
        currentLines = [];
        depth = 2;
        continue;
      }

      if (h3) {
        currentLines.push(line);
        continue;
      }

      if (currentSection) {
        currentLines.push(line);
      }
    }

    if (currentSection && currentLines.length > 0) {
      sections.push({
        type: this.mapSectionType(currentSection.title!),
        title: currentSection.title!,
        level: depth,
        content: currentLines.join('\n').trim(),
      });
    }

    return sections;
  }

  private extractRequirements(lines: string[]): SpecRequirement[] {
    const requirements: SpecRequirement[] = [];
    let inRequirements = false;
    let idCounter = 0;
    let fence: string | undefined;
    let inComment = false;

    for (const line of lines) {
      let visible = line;
      let hadComment = false;
      const startedInComment = inComment;

      if (inComment) {
        // Every line of an HTML comment is comment content: nothing in it can
        // be a requirement, and a fence marker inside it does not open a code
        // block. Only the text after the comment's closing marker is visible.
        const comment = this.stripHtmlComments(line, true);
        inComment = comment.inComment;
        if (inComment) continue;
        visible = comment.visible;
        hadComment = true;
      } else {
        const previousFence = fence;
        fence = this.updateFence(line, fence);
        if (previousFence || fence) continue;

        // An HTML comment is invisible content, not document structure: a
        // comment line is not a requirement, and a comment inside a requirement
        // line is not part of its description.
        const comment = this.stripHtmlComments(line, false);
        inComment = comment.inComment;
        visible = comment.visible;
        hadComment = comment.hadComment;
      }

      // The heading match keeps the ORIGINAL line, so a heading that is only
      // partly commented out is not newly promoted to document structure;
      // lines that started inside a multi-line HTML comment cannot be headings.
      if (!startedInComment) {
        if (/^##\s+Requirements/i.test(headingText(line))) {
          inRequirements = true;
          continue;
        }
        if (inRequirements && /^##\s+/.test(headingText(line))) break;
      }

      if (inRequirements) {
        // A line that carried only a comment — the `<!-- ... -->` form, or
        // the `_<!-- ... -->_` placeholder `templateToMarkdown` emits — holds
        // no requirement text and is skipped.
        if (hadComment && !/[\p{L}\p{N}]/u.test(visible)) continue;
        const req = this.parseRequirementLine(visible, `REQ-${idCounter + 1}`);
        if (req) {
          idCounter += 1;
          requirements.push(req);
        }
      }
    }

    return requirements;
  }

  /**
   * Split a line into the text visible outside HTML comments and the comment
   * state that carries into the next line.
   *
   * `<!--` opens a comment and `-->` closes it; the closing marker need not
   * be on the opening line, so the state spans lines. `hadComment` is true
   * when the line contained any part of a comment region.
   */
  private stripHtmlComments(
    line: string,
    inComment: boolean,
  ): { visible: string; inComment: boolean; hadComment: boolean } {
    let visible = '';
    const spans = codeRanges(line);
    let open = inComment;
    let hadComment = inComment;

    for (let i = 0; i < line.length; ) {
      if (open) {
        const end = line.indexOf('-->', i);
        if (end === -1) return { visible, inComment: true, hadComment: true };
        i = end + 3;
        open = false;
        hadComment = true;
        continue;
      }
      const end = spans.get(i);
      if (end !== undefined) {
        visible += line.slice(i, end);
        i = end;
        continue;
      }
      if (!line.startsWith('<!--', i)) {
        visible += line[i++];
        continue;
      }
      hadComment = true;
      i += 4;
      open = true;
    }

    return { visible, inComment: open, hadComment };
  }

  private parseRequirementLine(line: string, id: string): SpecRequirement | null {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return null;

    const spans = codeRanges(trimmed);
    let plain = '';
    let description = '';
    let from = 0;
    const tags =
      /\[(?:functional|non-functional|security|performance|ux|critical|high|medium|low|prio:high)\]/gi;
    for (const [start, end] of [...spans].reverse()) {
      if (start < from) continue;
      const chunk = trimmed.slice(from, start);
      plain += chunk + ' ';
      description += chunk.replace(tags, '') + trimmed.slice(start, end);
      from = end;
    }
    const lower = (plain + trimmed.slice(from)).toLowerCase();
    description = (description + trimmed.slice(from).replace(tags, '')).trim();
    const types: SpecRequirement['type'][] = [
      'functional',
      'non-functional',
      'security',
      'performance',
      'ux',
    ];
    let type: SpecRequirement['type'] = 'functional';
    for (const t of types) {
      if (lower.includes(`[${t}]`)) type = t;
    }

    let priority: SpecRequirement['priority'] = 'medium';
    if (lower.includes('[critical]') || lower.includes('[prio:high]')) {
      priority = 'critical';
    } else if (lower.includes('[high]')) {
      priority = 'high';
    } else if (lower.includes('[low]')) {
      priority = 'low';
    }

    if (!description || /^(?:[-+*]|\d+[.)])(?:\s+\[[ xX]\])?$/.test(description)) return null;

    return {
      id,
      type,
      priority,
      description,
      acceptanceCriteria: [],
    };
  }

  private mapSectionType(title: string): SpecSection['type'] {
    const t = title.toLowerCase();
    if (t.includes('overview')) return 'overview';
    if (t.includes('requirement')) return 'requirements';
    if (t.includes('architect')) return 'architecture';
    if (/\bapis?\b/.test(t)) return 'api';
    if (t.includes('data')) return 'data';
    if (t.includes('security')) return 'security';
    if (t.includes('acceptance')) return 'acceptance';
    return 'overview';
  }

  analyze(spec: Specification): SpecAnalysis {
    const gaps: string[] = [];
    const suggestions: string[] = [];
    const risks: SpecAnalysis['risks'] = [];

    // Check completeness
    const hasOverview = spec.sections.some((s) => s.type === 'overview');
    const hasRequirements = spec.sections.some((s) => s.type === 'requirements');
    const hasAcceptance = spec.sections.some((s) => s.type === 'acceptance');

    if (!hasOverview) gaps.push('Missing Overview section');
    if (!hasRequirements) gaps.push('Missing Requirements section');
    if (!hasAcceptance) gaps.push('Missing Acceptance Criteria section');

    if (spec.requirements.length === 0) {
      gaps.push('No requirements defined');
      suggestions.push('Add specific functional and non-functional requirements');
    }

    const unverifiedReqs = spec.requirements.filter((r) => r.acceptanceCriteria.length === 0);
    if (unverifiedReqs.length > 0) {
      gaps.push(`${unverifiedReqs.length} requirements without acceptance criteria`);
      suggestions.push('Define clear acceptance criteria for each requirement');
    }

    const criticalUnresolved = spec.requirements.filter(
      (r) => r.priority === 'critical' && r.blockedBy && r.blockedBy.length > 0,
    );
    for (const req of criticalUnresolved) {
      risks.push({
        requirement: req.id,
        risk: `Critical requirement blocked by ${req.blockedBy?.length} other requirements`,
        severity: 'high',
      });
    }

    const completeness = Math.round(
      (((hasOverview ? 1 : 0) +
        (hasRequirements ? 1 : 0) +
        (hasAcceptance ? 1 : 0) +
        (spec.requirements.length > 0 ? 1 : 0) +
        (spec.sections.length > 3 ? 1 : 0)) /
        5) *
        100,
    );

    return {
      specId: spec.id,
      completeness,
      coverage: {
        requirements: spec.requirements.length,
        apiEndpoints: spec.apiEndpoints?.length ?? 0,
        edgeCases: 0,
        errorHandling: 0,
      },
      gaps,
      risks,
      suggestions,
    };
  }

  validate(spec: Specification): SpecValidationResult {
    const errors: SpecValidationResult['errors'] = [];
    const warnings: SpecValidationResult['warnings'] = [];

    if (!spec.title.trim()) {
      errors.push({ path: 'title', message: 'Title is required' });
    }

    if (!spec.version.trim()) {
      errors.push({ path: 'version', message: 'Version is required' });
    }

    const reqIds = new Set<string>();
    for (const req of spec.requirements) {
      if (reqIds.has(req.id))
        errors.push({ path: 'requirements', message: 'Duplicate requirement ID: ' + req.id });
      reqIds.add(req.id);
      if (req.blockedBy?.includes(req.id))
        errors.push({
          path: 'requirements',
          message: 'Requirement cannot block itself: ' + req.id,
        });
      if (!req.description.trim()) {
        errors.push({ path: `requirement.${req.id}`, message: 'Requirement description is empty' });
      }
      if (req.acceptanceCriteria.length === 0) {
        warnings.push({ path: `requirement.${req.id}`, message: 'No acceptance criteria defined' });
      }
    }

    const blockedByIds = new Set(spec.requirements.flatMap((r) => r.blockedBy ?? []));
    for (const id of blockedByIds) {
      if (!reqIds.has(id)) {
        errors.push({
          path: 'requirements',
          message: `BlockedBy references non-existent requirement: ${id}`,
        });
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }
}
