import { isAbsolute, join, relative, resolve } from 'node:path';
import type { Provider, Request } from '@wrongstack/contracts/types';
import { ConfigError } from '@wrongstack/contracts/types';
import type { Context } from '@wrongstack/core/agent';
import { expectDefined } from '@wrongstack/core/utils';
import type { ErrorHandler, RetryPolicy } from './_compat-types.js';
import { BatchScanner } from './batch-scanner.js';
import { defaultTechStackDetector } from './detector.js';
import { defaultGitignoreUpdater, GitignoreUpdater } from './gitignore-updater.js';
import { retryProviderComplete } from './llm-client.js';
import { ReportGenerator, type ReportOptions, resolveReportFormat } from './report-generator.js';
import { describeGaps, generateBasicReport, ReportWriter } from './report-writer.js';
import { getTargetFilesForStack } from './scan-targets.js';
import type { ScanResult } from './scanner.js';
import { SkillGenerator } from './skill-generator.js';
import type {
  GeneratedSkill,
  GitignoreUpdateResult,
  TechStackDetectionResult,
  TechStackInfo,
} from './types.js';

/** Card 7B-5: 3-phase pipeline sequencer. All LLM-bearing phases delegate to
 *  extracted modules; this file is the orchestration glue only. */

export interface SecurityScannerOptions {
  projectRoot: string;
  scanOptions?: {
    depth?: 'quick' | 'standard' | 'deep' | undefined;
    includeSecrets?: boolean | undefined;
    includeInjection?: boolean | undefined;
    includeConfig?: boolean | undefined;
    includeDependencies?: boolean | undefined;
    llmBatchSize?: number | undefined;
    fileConcurrency?: number | undefined;
  };
  reportOptions?: Partial<ReportOptions> | undefined;
  skipGitignore?: boolean | undefined;
  model?: string | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

export type SecurityScannerContext =
  | Context
  | Provider
  | { provider: Provider; model?: string | undefined };

export interface FullScanResult {
  detectionResult: TechStackDetectionResult;
  generatedSkill: GeneratedSkill;
  scanResult: ScanResult;
  reportPath: string;
  synthesizedReport: string;
  gitignoreResult?: GitignoreUpdateResult | undefined;
  durationMs?: number;
}

export class SecurityScannerOrchestrator {
  private readonly detector = defaultTechStackDetector;
  private readonly gitignoreUpdater = defaultGitignoreUpdater;
  private readonly batchScanner = new BatchScanner();
  private readonly reportWriter = new ReportWriter({
    provider: undefined as unknown as Provider,
    completeWithRetry: (provider, request, abortController) =>
      this.completeWithRetry(provider, request, abortController),
  });
  private readonly skillGenerator = new SkillGenerator({
    provider: undefined as unknown as Provider,
    completeWithRetry: (provider, request, abortController) =>
      this.completeWithRetry(provider, request, abortController),
  });

  constructor(
    private readonly retryPolicy?: RetryPolicy,
    private readonly errorHandler?: ErrorHandler,
  ) {}

  /** LLM-retry shim — wraps provider.complete with the orchestrator's policy. */
  private completeWithRetry(
    provider: Provider,
    request: Request,
    abortController: AbortController,
    _attempt: number = 0,
  ): Promise<Awaited<ReturnType<Provider['complete']>>> {
    void _attempt;
    return retryProviderComplete({
      provider,
      request,
      abortController,
      retryPolicy: this.retryPolicy,
      errorHandler: this.errorHandler,
    });
  }

  async run(ctx: SecurityScannerContext, options: SecurityScannerOptions): Promise<FullScanResult> {
    const {
      projectRoot,
      reportOptions,
      skipGitignore,
      model: explicitModel,
      signal: externalSignal,
      timeoutMs,
    } = options;
    const provider = 'provider' in ctx && ctx.provider ? ctx.provider : (ctx as never as Provider);
    const model = explicitModel ?? ('model' in ctx ? ctx.model : undefined);

    const startMs = Date.now();
    const abortController = new AbortController();

    let timeoutId: NodeJS.Timeout | undefined;
    const onAbort = () => {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
        timeoutId = undefined;
      }
      abortController.abort();
    };

    if (externalSignal?.aborted) {
      abortController.abort();
    } else {
      if (externalSignal) {
        externalSignal.addEventListener('abort', onAbort, { once: true });
      }
      if (timeoutMs && Number.isFinite(timeoutMs) && timeoutMs > 0) {
        const MAX_TIMEOUT_CHUNK_MS = 2_147_483_647;
        let remainingMs = timeoutMs;
        const scheduleTimeoutChunk = () => {
          const chunkMs = Math.min(remainingMs, MAX_TIMEOUT_CHUNK_MS);
          remainingMs -= chunkMs;
          timeoutId = setTimeout(() => {
            if (remainingMs > 0) {
              scheduleTimeoutChunk();
            } else {
              abortController.abort();
            }
          }, chunkMs);
        };
        scheduleTimeoutChunk();
      }
    }

    try {
      if (abortController.signal.aborted) {
        throw (
          abortController.signal.reason ?? new DOMException('Security scan aborted', 'AbortError')
        );
      }
      // Phase 1: tech-stack detection (static, deterministic).
      const detectionResult = await this.detector.detect(projectRoot);
      if (detectionResult.detectedStacks.length === 0) {
        throw new ConfigError({
          message: `No supported tech stack detected in ${projectRoot}`,
          code: 'CONFIG_INVALID',
          context: { projectRoot },
        });
      }
      const techStack: TechStackInfo = expectDefined(detectionResult.detectedStacks[0]);

      // Phase 2: skill generation (LLM-rendered with static fallback).
      const generatedSkill = await this.skillGenerator.generateSkillLLM(
        provider,
        model,
        projectRoot,
        techStack,
        abortController,
      );
      // The skill is written for the first stack, but a project with several
      // (a Node toolchain next to a Python service) must have all of its code
      // read: the other stacks' files were never gathered at all.
      const otherTargets = detectionResult.detectedStacks.slice(1).flatMap(getTargetFilesForStack);
      if (otherTargets.length > 0) {
        generatedSkill.metadata.targetFiles = [
          ...new Set([...generatedSkill.metadata.targetFiles, ...otherTargets]),
        ];
      }

      // Phase 3: batch scan (LLM-per-batch with severity summary).
      const scanResult = await this.batchScanner.runBatchScan({
        provider,
        model,
        projectRoot,
        skill: generatedSkill,
        techStack,
        depth: options.scanOptions?.depth || 'standard',
        llmBatchSize: options.scanOptions?.llmBatchSize,
        fileConcurrency: options.scanOptions?.fileConcurrency,
        abortController,
        retryPolicy: this.retryPolicy,
        errorHandler: this.errorHandler,
      });

      // Phase 4: report synthesis + write (LLM-rendered markdown with fallback).
      const written = await this.reportWriter.synthesizeReportLLM(
        provider,
        model,
        projectRoot,
        techStack,
        scanResult,
        abortController,
      );
      const synthesizedReport = scanResult.errors.length
        ? `${written.trim() || generateBasicReport(projectRoot, techStack, scanResult)}\n\n${describeGaps(scanResult.errors)}`
        : written;
      const reportFormat = resolveReportFormat(reportOptions?.format);
      const configuredOutputDir = reportOptions?.outputDir || 'security-reports';
      const resolvedOutputDir = isAbsolute(configuredOutputDir)
        ? configuredOutputDir
        : join(projectRoot, configuredOutputDir);
      const reportPath =
        reportFormat === 'json' || reportFormat === 'html'
          ? await new ReportGenerator({
              ...reportOptions,
              outputDir: resolvedOutputDir,
            }).generate(scanResult)
          : await this.reportWriter.writeReport(synthesizedReport, projectRoot, reportOptions);

      let gitignoreResult: GitignoreUpdateResult | undefined;
      if (!skipGitignore) {
        if (this.gitignoreUpdater !== defaultGitignoreUpdater) {
          gitignoreResult = await this.gitignoreUpdater.update();
        } else {
          const relOutputDir = relative(resolve(projectRoot), resolve(resolvedOutputDir))
            .replace(/\\/g, '/')
            .replace(/^(\.\/|\/)+/, '')
            .replace(/\/+$/, '');
          if (
            relOutputDir &&
            relOutputDir !== '..' &&
            !relOutputDir.startsWith('../') &&
            !isAbsolute(relOutputDir)
          ) {
            const updater = new GitignoreUpdater({
              gitignorePath: join(projectRoot, '.gitignore'),
              entries: [`${relOutputDir}/`, `${relOutputDir}/*`],
            });
            gitignoreResult = await updater.update();
          }
        }
      }

      return {
        detectionResult,
        generatedSkill,
        scanResult,
        reportPath,
        synthesizedReport,
        gitignoreResult,
        durationMs: Date.now() - startMs,
      };
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onAbort);
      }
    }
  }

  /** Quick scan — legacy entry point that does not require a full LLM context. */
  async quickScan(projectRoot: string): Promise<ScanResult> {
    const detectionResult = await this.detector.detect(projectRoot);
    if (detectionResult.detectedStacks.length === 0) {
      throw new ConfigError({
        message: `No supported tech stack detected in ${projectRoot}`,
        code: 'CONFIG_INVALID',
        context: { projectRoot },
      });
    }
    const techStack = expectDefined(detectionResult.detectedStacks[0]);
    return {
      timestamp: new Date().toISOString(),
      projectRoot,
      techStack,
      findings: [],
      summary: { critical: 0, high: 0, medium: 0, low: 0, total: 0 },
      scannedFiles: 0,
      scanDurationMs: 0,
      errors: [
        'Quick scan without LLM context is not fully supported. Use run(ctx, options) for full scan.',
      ],
    };
  }

  // Backward-compat re-exports so existing callers and tests can still reach
  // helper types without importing from the inner modules directly.
  reexportForCompat = {
    ReportWriter,
    SkillGenerator,
    BatchScanner,
  } as const;
}

export const defaultOrchestrator = new SecurityScannerOrchestrator();
