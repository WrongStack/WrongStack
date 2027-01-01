import { describe, expect, it } from 'vitest';
import {
  type AutonomyEnvelope,
  applyGovernanceEvent,
  decideGovernanceCommand,
  decideOperationAutonomy,
  type GovernedOperation,
  PLAN_VERSION_SCHEMA_VERSION,
  type PlanVersionV1,
  TASK_CONTRACT_SCHEMA_VERSION,
  type TaskContractV1,
  type TransitionFacts,
  validateTaskContractV1,
} from '../src/index.js';

const facts: TransitionFacts = {
  contractApproved: true,
  planApproved: true,
  withinAutonomyEnvelope: true,
  authorization: 'automatic',
  executionGrantValid: true,
  snapshotCurrent: true,
  requiredEvidenceSatisfied: true,
  blockingFindings: 0,
  rollbackVerified: true,
};

function makeContract(
  allowedOperations: readonly GovernedOperation[] = [
    'repository_read',
    'file_edit',
    'focused_check',
  ],
  humanApprovalRequiredFor: readonly GovernedOperation[] = [],
): TaskContractV1 {
  return {
    schemaVersion: TASK_CONTRACT_SCHEMA_VERSION,
    taskId: 'task-1',
    contractVersion: 1,
    projectId: 'project-1',
    sourceRequest: 'Wave 14 governance regression fixture.',
    policyVersion: 'policy-1',
    repository: { rootIdentity: 'repo-hash', baselinePolicy: 'required' },
    requirements: [
      { id: 'req-1', text: 'Keep state deterministic.', acceptanceCriteriaIds: ['ac-1'] },
    ],
    acceptanceCriteria: [
      { id: 'ac-1', statement: 'Replay is deterministic.', evidenceKinds: ['test'] },
    ],
    autonomy: {
      tier: 'A2',
      allowedOperations,
      humanApprovalRequiredFor,
      allowedPaths: ['packages/governance/**'],
      deniedPaths: [],
      budget: {
        maxChangedFiles: 10,
        maxChangedLines: 1_000,
        maxNewDependencies: 0,
        maxRetries: 3,
        maxReplans: 2,
        maxSubagents: 2,
        maxWallClockMs: 900_000,
      },
      autoAuthorizePlan: true,
      autoReplanLimit: 2,
      autoResolveReviewFixes: true,
    },
    requiredChecks: [{ id: 'check-1', kind: 'test', required: true, requirementIds: ['req-1'] }],
    requiredReviewDimensions: ['correctness'],
    rollbackClass: 'git_revert',
    assumptions: [],
    sources: {
      requirements: 'explicit_user',
      scope: 'project_policy',
      checks: 'deterministic_inference',
      autonomy: 'project_policy',
    },
  };
}

function makePlan(version: number, parentPlanVersion: number | null): PlanVersionV1 {
  return {
    schemaVersion: PLAN_VERSION_SCHEMA_VERSION,
    planId: 'plan-1',
    taskId: 'task-1',
    planVersion: version,
    parentPlanVersion,
    contractVersion: 1,
    createdBy: 'model',
    createdAt: `2026-08-01T00:00:0${version}.000Z`,
    changeReason: version === 1 ? 'Initial plan.' : 'Bounded replan.',
    steps: [
      {
        id: 'implement',
        title: 'Implement',
        description: 'Implement the bounded change.',
        operations: ['file_edit'],
        expectedPaths: ['packages/governance/src/task-aggregate.ts'],
        requirementIds: ['req-1'],
        acceptanceCriteriaIds: ['ac-1'],
        requiredCheckIds: ['check-1'],
      },
    ],
    edges: [],
  };
}

describe('Wave 14 Governance regressions (F1222-F1224)', () => {
  it('F1222: decideOperationAutonomy fails closed for unknown and prototype-key operations at tier A4', () => {
    const envelope: AutonomyEnvelope = {
      ...makeContract().autonomy,
      tier: 'A4',
      allowedOperations: [
        'file_edit',
        'constructor' as unknown as GovernedOperation,
        'unknown_op' as unknown as GovernedOperation,
      ],
      humanApprovalRequiredFor: [],
    };

    expect(decideOperationAutonomy(envelope, 'file_edit').allowed).toBe(true);
    for (const op of ['constructor', 'toString', 'unknown_op']) {
      const decision = decideOperationAutonomy(envelope, op as unknown as GovernedOperation);
      expect(decision.allowed).toBe(false);
      expect(decision.requiresHumanApproval).toBe(true);
      expect(decision.reason).toBe('operation_not_allowed');
    }
  });

  it('F1223: validateTaskContractV1 rejects unknown/prototype-key operations even when listed in humanApprovalRequiredFor', () => {
    const protoOp = 'constructor' as unknown as GovernedOperation;
    const result = validateTaskContractV1(
      makeContract(['repository_read', 'file_edit', protoOp], [protoOp]),
    );
    expect(result.valid).toBe(false);
  });

  it('F1224: initial attach_plan_version rejects planVersion !== 1 with dangling parent', () => {
    const created = decideGovernanceCommand(null, {
      type: 'create_task',
      commandId: 'cmd-1',
      taskId: 'task-1',
      projectId: 'project-1',
      expectedRevision: 0,
      actor: 'model',
      issuedAt: '2026-08-01T00:01:00.000Z',
      contract: makeContract(),
    });
    expect(created.accepted).toBe(true);
    if (!created.accepted) return;

    const agg1 = applyGovernanceEvent(null, created.event);
    expect(agg1.applied).toBe(true);
    if (!agg1.applied) return;

    const scoped = decideGovernanceCommand(
      agg1.aggregate,
      {
        type: 'transition_task',
        commandId: 'cmd-2',
        taskId: 'task-1',
        expectedRevision: 1,
        actor: 'model',
        issuedAt: '2026-08-01T00:01:01.000Z',
        to: 'scoped',
      },
      { transitionFacts: facts },
    );
    expect(scoped.accepted).toBe(true);
    if (!scoped.accepted) return;

    const agg2 = applyGovernanceEvent(agg1.aggregate, scoped.event);
    expect(agg2.applied).toBe(true);
    if (!agg2.applied) return;

    const bad = decideGovernanceCommand(agg2.aggregate, {
      type: 'attach_plan_version',
      commandId: 'cmd-3',
      taskId: 'task-1',
      expectedRevision: 2,
      actor: 'model',
      issuedAt: '2026-08-01T00:01:02.000Z',
      plan: makePlan(2, 1),
    });
    expect(bad.accepted).toBe(false);
    if (!bad.accepted) {
      expect(bad.code).toBe('plan_supersession_invalid');
    }

    const good = decideGovernanceCommand(agg2.aggregate, {
      type: 'attach_plan_version',
      commandId: 'cmd-4',
      taskId: 'task-1',
      expectedRevision: 2,
      actor: 'model',
      issuedAt: '2026-08-01T00:01:02.000Z',
      plan: makePlan(1, null),
    });
    expect(good.accepted).toBe(true);
  });
});
