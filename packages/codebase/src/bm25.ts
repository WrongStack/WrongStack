/**
 * BM25 ranking implementation — no external dependencies.
 *
 * Algorithm: Okapi BM25 with standard parameters (k1=1.5, b=0.75).
 */

import { MODULE_OWNER_NAME } from './schema.js';

const K1 = 1.5;
const B = 0.75;

/**
 * Precompiled tokeniser regex. Hoisted to module scope so `tokenise` does not
 * recompile it on every call — it runs once per query term AND once per
 * indexed document, so per-call allocation is wasteful.
 *
 * Preserves Unicode letters, digits, dollar signs, and apostrophes; everything
 * else (including underscores) becomes a separator. Built via the RegExp
 * constructor to avoid quoting fragility in automated edit tooling.
 */
// The constructor form is deliberate: a literal here embeds a bare apostrophe
// that automated edit tooling has repeatedly mangled.
// biome-ignore lint/complexity/useRegexLiterals: keep the escaped-string form
const TOKENISE_RE = new RegExp("[^\\p{L}\\p{N}$']", 'gu');

interface Bm25Doc {
  id: number;
  tokens: string[];
  raw: string;
  len: number;
}

/**
 * Tokenise a string into lowercase word tokens.
 *
 * Preserves apostrophes so that identifiers like `can't` or `user's`
 * remain a single token. Underscores are treated as separators (they
 * conventionally split words in snake_case identifiers).
 */
export function tokenise(text: string): string[] {
  if (!text) return [];
  const cleaned = text.replace(TOKENISE_RE, ' ').toLowerCase().trim();
  if (!cleaned) return [];
  return cleaned.split(/\s+/);
}

interface IndexableDoc {
  id: number;
  text: string;
}

/**
 * Split a camelCase/SnakeCase identifier into its constituent words.
 * e.g. "complexOperation" → "complex Operation"
 *      "foo_bar_baz"       → "foo bar baz"
 * This allows a query for "complex" to match "complexOperation"
 * via the shared "complex" token.
 */
const SPLIT_CANDIDATE_RE = /[A-Z_\d-]/;

function splitName(name: string): string {
  if (!name || !SPLIT_CANDIDATE_RE.test(name)) return name;
  return (
    name
      // Split an acronym from the word that follows it: HTTPServer → HTTP Server.
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      // Identifiers commonly encode versions/algorithms with digits.
      .replace(/([\p{L}])(\d)/gu, '$1 $2')
      .replace(/(\d)([\p{L}])/gu, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .trim()
  );
}

/**
 * Max chars of `signature` fed to the FTS index (P1, 2026-08-30).
 *
 * `signature` stores the full printed declaration — often including the whole
 * function body, because `ts-parser`'s getSignature uses `printer.printNode`
 * (capped at 500 chars). Measured on the live 131k-row index: ts+tsx signature
 * text was ~70% of all trigram FTS input, and capping to the declaration
 * header cut FTS size 47% and insert time 20-32%. Only the FTS *input* is
 * capped; the stored `signature` column (display, embeddings fallback) is
 * untouched.
 */
export const FTS_SIGNATURE_MAX_CHARS = 300;

/**
 * Reduce a signature to its declaration header for indexing purposes.
 * The body boundary is syntax-aware (see {@link declarationBodyStart}) so that
 * destructured parameters and object-shaped declarations keep their searchable
 * terms; everything from the detected body `{` onward is dropped. Signatures
 * without a body brace pass through, still bounded by
 * {@link FTS_SIGNATURE_MAX_CHARS}.
 */
function ftsSignature(signature: string): string {
  if (!signature) return '';
  const bodyStart = declarationBodyStart(signature);
  const header = bodyStart === -1 ? signature : signature.slice(0, bodyStart);
  return header.slice(0, FTS_SIGNATURE_MAX_CHARS);
}

/**
 * Index of the body `{` of a callable declaration, or -1 when none is found.
 *
 * Phase 1 tracks the parameter list: only after its closing `)` (paren-depth
 * back to 0) can a body brace appear — so destructured parameters
 * (`function f({ userId }: Args) {`) stay in the header. Phase 2 takes the
 * next depth-0 `{` as the body, skipping any balanced `{...}` pair that opens
 * directly after `:` (an object-shaped return type: `): { v: string } {`).
 * Declarations with no parameter list (`type T = { ... }`, `interface I { … }`,
 * `class C extends B { … }`, JSON `"key": { ... }`) never satisfy phase 1 and
 * are kept whole — bounded upstream by the 500-char signature cap. Miscounts
 * (e.g. paren characters inside string-literal defaults) degrade to keeping
 * the whole signature, never to over-truncation.
 */
function declarationBodyStart(s: string): number {
  let parenDepth = 0;
  let angleDepth = 0;
  let paramsClosed = false;
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (!paramsClosed) {
      if (ch === '(') parenDepth++;
      else if (ch === ')') {
        parenDepth = Math.max(0, parenDepth - 1);
        if (parenDepth === 0) paramsClosed = true;
      }
      i++;
      continue;
    }
    if (ch === '<') {
      angleDepth++;
      i++;
      continue;
    }
    if (ch === '>' && s[i - 1] !== '=') {
      angleDepth = Math.max(0, angleDepth - 1);
      i++;
      continue;
    }
    if (ch === '{') {
      let j = i - 1;
      while (j >= 0 && /\s/.test(s[j] ?? '')) j--;
      const prev = s[j];
      if (angleDepth > 0 || prev === ':' || prev === '|' || prev === '&') {
        // Object-shaped return type: skip the balanced pair, keep searching.
        let braceDepth = 1;
        i++;
        while (i < s.length && braceDepth > 0) {
          if (s[i] === '{') braceDepth++;
          else if (s[i] === '}') braceDepth--;
          i++;
        }
        continue;
      }
      return i;
    }
    i++;
  }
  return -1;
}

/**
 * Build indexable text for BM25 from a symbol's fields.
 * The name is split into camelCase/SnakeCase words so that queries
 * like "complex" match "complexOperation". The verbatim name is
 * also included for exact-match queries. The signature contributes
 * only its declaration header (see {@link ftsSignature}).
 */
export function buildIndexableText(name: string, signature: string, docComment: string): string {
  // A file's synthetic ref owner is not a declaration: nothing to find it by
  // (FTS, BM25 and vectors all index this text).
  if (name === MODULE_OWNER_NAME && !signature && !docComment) return '';
  return [splitName(name), name, ftsSignature(signature), docComment].filter(Boolean).join(' ');
}

export function buildBm25Index(docs: IndexableDoc[]): Bm25Index {
  const documents: Bm25Doc[] = docs.map((d) => {
    const tokens = tokenise(d.text);
    return { id: d.id, tokens, raw: d.text, len: tokens.length };
  });

  const N = documents.length;
  const totalLen = documents.reduce((sum, d) => sum + d.len, 0);
  const avgLen = N === 0 ? 0 : totalLen / N;

  return new Bm25Index(documents, N, avgLen);
}

/** The `raw` range whose lowercase form covers `[lowStart, lowEnd)` of `raw.toLowerCase()`. */
function rawRangeOfLowered(raw: string, lowStart: number, lowEnd: number): [number, number] {
  let start = 0;
  let low = 0;
  let i = 0;
  while (i < raw.length) {
    if (low <= lowStart) start = i;
    if (low >= lowEnd) return [start, i];
    const ch = String.fromCodePoint(raw.codePointAt(i) ?? 0);
    low += ch.toLowerCase().length;
    i += ch.length;
  }
  return [start, raw.length];
}

export class Bm25Index {
  private readonly safeAvgLen: number;
  /** Lazily-built id→doc index so getDoc is O(1) instead of an O(D) linear find. */
  private _byId: Map<number, Bm25Doc> | undefined;

  constructor(
    private documents: Bm25Doc[],
    private N: number,
    avgLen: number,
  ) {
    this.safeAvgLen = avgLen === 0 ? 1 : avgLen;
  }

  score(query: string, filter?: (id: number) => boolean): Array<{ id: number; score: number }> {
    const qTokens = tokenise(query);
    if (qTokens.length === 0) return [];

    // Precompute document frequency per query term once, outside the
    // per-document loop. The SQLite FTS path uses token-prefix matching;
    // we mirror that contract here so fallback ranking has identical recall.
    // Previously this was recomputed for every (document, term) pair —
    // O(D²QT) — making large indexes (5500+ symbols) hit the 30s search
    // watchdog on every query.
    const dfByTerm = new Map<string, number>();
    for (const qTerm of qTokens) {
      let dfVal = 0;
      for (const candidate of this.documents) {
        if (candidate.tokens.some((t) => t.startsWith(qTerm))) dfVal++;
      }
      dfByTerm.set(qTerm, dfVal);
    }

    const results: Array<{ id: number; score: number }> = [];

    for (const doc of this.documents) {
      if (filter && !filter(doc.id)) continue;

      let docScore = 0;
      for (const qTerm of qTokens) {
        let tf = 0;
        for (const t of doc.tokens) {
          if (t.startsWith(qTerm)) tf++;
        }
        if (tf === 0) continue;

        const dfVal = dfByTerm.get(qTerm) ?? 0;
        if (dfVal === 0) continue;

        const idf = Math.log((this.N - dfVal + 0.5) / (dfVal + 0.5) + 1);
        const lenRatio = B * (doc.len / this.safeAvgLen);
        const tfComponent = (tf * (K1 + 1)) / (tf + K1 * (1 - B + lenRatio));

        docScore += idf * tfComponent;
      }

      if (docScore > 0) results.push({ id: doc.id, score: docScore });
    }

    return results;
  }

  getDoc(id: number): Bm25Doc | undefined {
    if (!this._byId) {
      this._byId = new Map(this.documents.map((d) => [d.id, d]));
    }
    return this._byId.get(id);
  }

  extractSnippet(docId: number, queryTokens: string[], radius = 40): string {
    const doc = this.getDoc(docId);
    if (!doc) return '';
    const safeRadius = Number.isFinite(radius) ? Math.max(0, Math.floor(radius)) : 40;

    const lower = doc.raw.toLowerCase();
    for (const tok of queryTokens) {
      const lowIdx = lower.indexOf(tok);
      if (lowIdx !== -1) {
        // Offsets found in `lower` index `raw` only when lowercasing kept the
        // length ('İ' becomes two UTF-16 units); otherwise map them back.
        const [idx, matchEnd] =
          lower.length === doc.raw.length
            ? [lowIdx, lowIdx + tok.length]
            : rawRangeOfLowered(doc.raw, lowIdx, lowIdx + tok.length);
        const start = Math.max(0, idx - safeRadius);
        const end = Math.min(doc.raw.length, matchEnd + safeRadius);
        const excerpt = doc.raw.slice(start, end);
        const ellipsis = '\u2026';
        return (start > 0 ? ellipsis : '') + excerpt + (end < doc.raw.length ? ellipsis : '');
      }
    }
    return (
      doc.raw.slice(0, safeRadius * 2).replace(/[\uD800-\uDBFF]$/, '') +
      (doc.raw.length > safeRadius * 2 ? '\u2026' : '')
    );
  }
}
