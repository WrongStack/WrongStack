/**
 * Card 7B-3: Batched LLM scan step extracted from orchestrator.ts.
 *
 * Owns `scanWithLLM` (file batching loop with fileConcurrency + abort
 * checks) and `scanFileBatchLLM` (per-batch fetch + LLM call + JSON parsing).
 * Pure orchestration — the orchestrator drives it via `runBatchScan()`.
 */

import * as path from 'node:path';

import type { Provider, Request } from '@wrongstack/contracts/types';
import {
  readBundledInstructionText,
  renderInstructionTemplate,
  toErrorMessage,
} from '@wrongstack/core/utils';
import type { ErrorHandler, RetryPolicy } from './_compat-types.js';
import { DEFAULT_EXCLUDE_PATTERNS, gatherFiles } from './file-gathering.js';
import { retryProviderComplete } from './llm-client.js';
import { packRequests, readFindings, readScanText, type ScanDepth } from './scan-parts.js';
import type { Finding, ScanResult } from './scanner.js';
import type { GeneratedSkill } from './skill-generator.js';
import type { TechStackInfo } from './types.js';

export interface BatchScannerOptions {
  provider: Provider;
  model: string | undefined;
  projectRoot: string;
  skill: GeneratedSkill;
  techStack: TechStackInfo;
  depth: 'quick' | 'standard' | 'deep' | undefined;
  llmBatchSize: number | undefined;
  fileConcurrency: number | undefined;
  abortController: AbortController;
  excludePatterns?: readonly string[] | undefined;
  retryPolicy?: RetryPolicy | undefined;
  errorHandler?: ErrorHandler | undefined;
}

export class BatchScanner {
  /** Run the full scan: gather → batch → per-batch LLM → sort + summarize. */
  async runBatchScan(options: BatchScannerOptions): Promise<ScanResult> {
    const startTime = Date.now();
    const findings: Finding[] = [];
    const errors: string[] = [];
    const scanStats = { readCount: 0, errors };

    if (options.abortController.signal.aborted) {
      return {
        timestamp: new Date().toISOString(),
        projectRoot: options.projectRoot,
        techStack: options.techStack,
        findings: [],
        summary: { critical: 0, high: 0, medium: 0, low: 0, total: 0 },
        scannedFiles: 0,
        scanDurationMs: Date.now() - startTime,
        errors,
      };
    }

    const targetFiles = options.skill.metadata.targetFiles;
    const fallbackExtensions: string[] = [
      '.ts',
      '.js',
      '.jsx',
      '.tsx',
      '.py',
      '.go',
      '.java',
      '.cs',
      '.rs',
    ];
    // Only a `*.ext` last segment is an extension. A named target keeps its
    // glob: reducing `**/requirements*.txt` or `**/CMakeLists.txt` to `.txt`
    // sent every text file to the model, and `**/Gemfile` (no extension) was
    // never read. An all-wildcard segment (`**/*`, `src/**`) narrows nothing.
    const extensions = new Set<string>();
    const includePatterns = new Set<string>();
    for (const target of targetFiles) {
      const normalized = target.replace(/\\/g, '/');
      const baseName = normalized.slice(normalized.lastIndexOf('/') + 1);
      if (/^(?:\*\*\/)*\*\.[a-z0-9]+$/i.test(normalized)) {
        extensions.add(baseName.slice(1).toLowerCase());
      } else if (/[^*?]/.test(baseName)) {
        includePatterns.add(normalized);
      }
    }
    const restricted = extensions.size > 0 || includePatterns.size > 0;
    const maxDepth = options.depth === 'quick' ? 2 : options.depth === 'deep' ? 20 : 5;
    const files = await gatherFiles({
      root: options.projectRoot,
      extensions: restricted ? [...extensions] : fallbackExtensions,
      includePatterns: [...includePatterns],
      maxDepth,
      excludePatterns: [...(options.excludePatterns ?? DEFAULT_EXCLUDE_PATTERNS)],
      excludeHidden: true,
    });

    const configuredBatchSize = options.llmBatchSize ?? 10;
    const batchSize = Number.isFinite(configuredBatchSize)
      ? Math.max(1, Math.floor(configuredBatchSize))
      : 10;
    const configuredConcurrency = options.fileConcurrency ?? 10;
    const fileConcurrency = Number.isFinite(configuredConcurrency)
      ? Math.max(1, Math.floor(configuredConcurrency))
      : 10;

    for (let i = 0; i < files.length; i += batchSize) {
      const batch = files.slice(i, i + batchSize);
      const batchStats = { readCount: 0, errors };
      const batchFindings = await this.scanFileBatchLLM({
        provider: options.provider,
        model: options.model,
        projectRoot: options.projectRoot,
        files: batch,
        skill: options.skill,
        techStack: options.techStack,
        fileConcurrency,
        depth: options.depth,
        abortController: options.abortController,
        retryPolicy: options.retryPolicy,
        errorHandler: options.errorHandler,
        scanStats: batchStats,
      });
      scanStats.readCount += batchStats.readCount;
      // Keep the completed batch's findings: the abort check below stops the
      // NEXT batch, but discarding work the model already produced (while its
      // reads stay counted in scannedFiles) made a cancelled scan report a
      // scanned file with no findings.
      findings.push(...batchFindings);
      if (options.abortController.signal.aborted) break;
    }

    // Sort by severity
    const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

    const summary = {
      critical: findings.filter((f) => f.severity === 'critical').length,
      high: findings.filter((f) => f.severity === 'high').length,
      medium: findings.filter((f) => f.severity === 'medium').length,
      low: findings.filter((f) => f.severity === 'low').length,
      total: findings.length,
    };

    return {
      timestamp: new Date().toISOString(),
      projectRoot: options.projectRoot,
      techStack: options.techStack,
      findings,
      summary,
      scannedFiles: scanStats.readCount,
      scanDurationMs: Date.now() - startTime,
      errors,
    };
  }

  /** Read the files with bounded concurrency, then ask the LLM about them. */
  private async scanFileBatchLLM(opts: {
    provider: Provider;
    model: string | undefined;
    projectRoot: string;
    files: string[];
    skill: GeneratedSkill;
    techStack: TechStackInfo;
    fileConcurrency: number;
    depth?: ScanDepth | undefined;
    abortController: AbortController;
    retryPolicy?: RetryPolicy | undefined;
    errorHandler?: ErrorHandler | undefined;
    scanStats?: { readCount: number; errors: string[] } | undefined;
  }): Promise<Finding[]> {
    const depth = opts.depth ?? 'standard';
    const blocks: { file: string; text: string }[] = [];
    for (let index = 0; index < opts.files.length; index += opts.fileConcurrency) {
      const readBatch = opts.files.slice(index, index + opts.fileConcurrency);
      const readResults = await Promise.allSettled(
        readBatch.map(async (file) => {
          const { parts, cutAt } = await readScanText(file, depth);
          const relativePath = path.relative(opts.projectRoot, file).replace(/\\/g, '/');
          return { relativePath, parts, cutAt };
        }),
      );
      for (const [offset, result] of readResults.entries()) {
        if (result.status === 'fulfilled') {
          const { relativePath, parts, cutAt } = result.value;
          for (const part of parts) {
            blocks.push({ file: readBatch[offset]!, text: `\n=== ${relativePath} ===\n${part}` });
          }
          if (opts.scanStats) {
            opts.scanStats.readCount++;
            if (cutAt !== undefined) {
              const more = depth === 'deep' ? '' : '; use --depth deep to read more';
              opts.scanStats.errors.push(
                `${relativePath}: only the first ${cutAt} characters were analysed${more}`,
              );
            }
          }
        } else if (opts.scanStats) {
          const file = path.relative(opts.projectRoot, readBatch[offset]!).replace(/\\/g, '/');
          opts.scanStats.errors.push(`Failed to read ${file}: ${toErrorMessage(result.reason)}`);
        }
      }
    }

    const findings: Finding[] = [];
    for (const request of packRequests(blocks)) {
      if (opts.abortController.signal.aborted) break;
      findings.push(...(await this.analyzeBlocks(request, opts)));
    }
    return findings;
  }

  /** One request: the findings in these blocks. */
  private async analyzeBlocks(
    blocks: readonly { file: string; text: string }[],
    opts: Parameters<BatchScanner['scanFileBatchLLM']>[0],
  ): Promise<Finding[]> {
    const readableFiles = [...new Set(blocks.map((block) => block.file))];
    const reportProblem = (what: string, why: string) => {
      const names = readableFiles.map((file) =>
        path.relative(opts.projectRoot, file).replace(/\\/g, '/'),
      );
      opts.scanStats?.errors.push(`${what} for ${names.join(', ')}: ${why}`);
    };

    const prompt = renderInstructionTemplate(
      readBundledInstructionText('security-scanner/analyze-batch.md'),
      {
        patterns: opts.skill.patterns
          .map((p) => `- ${p.name} (${p.severity}): ${p.description}`)
          .join('\n'),
        files: blocks.map((block) => block.text).join('\n'),
      },
    );

    const validCategories: Finding['category'][] = [
      'secrets',
      'injection',
      'config',
      'dependency',
      'filesystem',
    ];

    try {
      const request: Request = {
        model: opts.model ?? 'unknown',
        system: [
          { type: 'text', text: readBundledInstructionText('security-scanner/json-system.md') },
        ],
        messages: [{ role: 'user', content: prompt }],
        // No cap of our own: 4096 cut the list short where there was most to report.
      };

      const response = await retryProviderComplete({
        provider: opts.provider,
        request,
        abortController: opts.abortController,
        retryPolicy: opts.retryPolicy,
        errorHandler: opts.errorHandler,
      });
      const text = response.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('');

      const { items, problem } = readFindings(text, response.stopReason === 'max_tokens');
      if (problem) reportProblem('LLM analysis is incomplete', problem);
      if (items.length > 0) {
        const parsed = items as Array<{
          file: string;
          line?: number | undefined;
          severity: 'critical' | 'high' | 'medium' | 'low';
          category?: string | undefined;
          title: string;
          description: string;
          snippet?: string | undefined;
          remediation: string;
        }>;

        // Non-empty: a batch whose files all failed to read returned above.
        const defaultFile = path.relative(opts.projectRoot, readableFiles[0]!).replace(/\\/g, '/');
        const scannedFiles = new Set(
          readableFiles.map((file) =>
            path.relative(opts.projectRoot, path.resolve(file)).replace(/\\/g, '/'),
          ),
        );
        const validSeverities = ['critical', 'high', 'medium', 'low'] as const;

        return parsed.flatMap((item, idx): Finding[] => {
          let cleanedFile =
            typeof item.file === 'string'
              ? item.file
                  .trim()
                  .replace(/^===\s*(.*?)\s*===$/, '$1')
                  .trim()
              : '';
          let lineFromFileSuffix: number | undefined;
          const lineSuffixMatch = /^(.*?):(\d+)(?::\d+)?$/.exec(cleanedFile);
          if (lineSuffixMatch?.[1] && !scannedFiles.has(cleanedFile)) {
            cleanedFile = lineSuffixMatch[1].trim();
            lineFromFileSuffix = Number.parseInt(lineSuffixMatch[2]!, 10);
          }
          const rawFile = cleanedFile.length > 0 ? cleanedFile : defaultFile;
          const candidateFromAbs = path.isAbsolute(rawFile)
            ? path.posix
                .normalize(path.relative(opts.projectRoot, rawFile).replace(/\\/g, '/'))
                .replace(/^\.\//, '')
            : '';
          let normalizedFile =
            candidateFromAbs && scannedFiles.has(candidateFromAbs)
              ? candidateFromAbs
              : path.posix
                  .normalize(rawFile.replace(/\\/g, '/').replace(/^(?:\.\/|\/)+/, ''))
                  .replace(/^\.\//, '');
          if (!scannedFiles.has(normalizedFile) && !normalizedFile.includes('/')) {
            const basenameMatches = [...scannedFiles].filter(
              (f) => f === normalizedFile || f.slice(f.lastIndexOf('/') + 1) === normalizedFile,
            );
            if (basenameMatches.length === 1) {
              normalizedFile = basenameMatches[0]!;
            }
          }
          if (!scannedFiles.has(normalizedFile)) return [];
          // Normalized like severity below: "Secrets" is the secrets category,
          // not an unknown one to relabel as the 'injection' fallback (F1287).
          const rawCategory =
            typeof item.category === 'string' ? item.category.trim().toLowerCase() : '';
          const category = validCategories.includes(rawCategory as Finding['category'])
            ? (rawCategory as Finding['category'])
            : 'injection';
          const rawSeverity = typeof item.severity === 'string' ? item.severity.toLowerCase() : '';
          const severity: Finding['severity'] = validSeverities.includes(
            rawSeverity as Finding['severity'],
          )
            ? (rawSeverity as Finding['severity'])
            : 'medium';
          // The `:N` suffix passes the same F464 gate as `line` (F1285).
          const isLine = (value: unknown): value is number =>
            typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
          const resolvedLine = isLine(item.line)
            ? item.line
            : isLine(lineFromFileSuffix)
              ? lineFromFileSuffix
              : undefined;
          const finding: Finding = {
            id: `llm-analysis-${normalizedFile}-${resolvedLine ?? 0}-${idx}`,
            severity,
            category,
            title: typeof item.title === 'string' ? item.title : 'Security Finding',
            description: typeof item.description === 'string' ? item.description : '',
            file: normalizedFile,
            line: resolvedLine,
            snippet: typeof item.snippet === 'string' ? item.snippet : undefined,
            remediation:
              typeof item.remediation === 'string'
                ? item.remediation
                : 'Review and remediate this finding.',
            patternId: 'llm-analysis',
            confidence: 'high' as const,
          };
          return [finding];
        });
      }
      return [];
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'security_scanner.llm_scan_batch_failed',
          message: toErrorMessage(err),
          fileCount: readableFiles.length,
          timestamp: new Date().toISOString(),
        }),
      );
      // A batch the model never analysed is not a clean one: report it in the
      // scan's errors, as an unreadable file is. A cancelled scan is not a failure.
      if (!opts.abortController.signal.aborted) {
        reportProblem('LLM analysis failed', toErrorMessage(err));
      }
      return [];
    }
  }
}
