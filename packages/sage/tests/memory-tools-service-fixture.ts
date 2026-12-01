import type { SageServiceLike } from '../src/service-contract.js';

export function createMockService(): SageServiceLike {
  return {
    async readAll() {
      return '';
    },
    async read() {
      return '';
    },
    async remember() {},
    async forget() {
      return 0;
    },
    async consolidate() {},
    async clear() {},
    async list() {
      return [];
    },
    async search() {
      return [];
    },
    async unifiedSearchService() {
      return {
        hits: [],
        suggestions: [],
        totalCandidates: 0,
        rankingApplied: 'hybrid',
        queryEcho: {},
      };
    },
    async findRelated() {
      return [];
    },
    withTraceId() {
      return this;
    },
    async retrieveForPath() {
      return [];
    },
    async searchSage() {
      return [];
    },
    async graphFor() {
      return [];
    },
    async verify() {
      return [];
    },
    async hygiene() {
      return {
        startedAt: '',
        completedAt: '',
        examined: 0,
        deduplicated: 0,
        superseded: 0,
        contradicted: 0,
        staled: 0,
        reviewCandidatesCreated: 0,
        archived: 0,
        archivedUnused: 0,
        deleted: 0,
        purgedDeleted: 0,
        verified: 0,
        transitiveMerges: 0,
      };
    },
    async listCandidates() {
      return [];
    },
    async createCandidate(input: { text: string }) {
      return { id: 'candidate_new', status: 'pending', text: input.text } as never;
    },
    async resolveCandidate(candidateId: string, decision: string) {
      return { candidateId, decision, applied: true } as never;
    },
    async acceptCandidate() {
      return undefined;
    },
    async rejectCandidate() {
      return false;
    },
    async rememberSage() {
      return { id: 'mem_new' } as never;
    },
    async updateSage() {
      return { id: 'mem_upd' } as never;
    },
    async deleteSage() {},
    async recoverSage() {
      return { id: 'mem_rec' } as never;
    },
    async backfillRecoverable() {
      return {
        startedAt: '',
        completedAt: '',
        dryRun: true,
        examined: 0,
        recoverable: 0,
        recovered: 0,
        skipped: 0,
        skippedRecords: [],
        recoverableRecords: [],
        byKind: {},
        byReason: {},
      } as never;
    },
    async findMemoriesForFile() {
      // Minimal stub shape — only fields the tool's response type requires.
      return {
        filePath: '',
        primaryMatches: [],
        symbolMatches: [],
        relatedMatches: [],
        totalCount: 0,
        activeCount: 0,
        supersededCount: 0,
        reviewPendingCount: 0,
      } as never;
    },
    async getSage() {
      return { id: 'mem_get' } as never;
    },
    async listSagePage() {
      return { memories: [], nextCursor: null, total: 0, statusCounts: {} };
    },
  };
}
