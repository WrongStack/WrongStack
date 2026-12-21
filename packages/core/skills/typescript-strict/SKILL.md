---
name: typescript-strict
description: |
  TypeScript type safety: tsc errors, narrowing, any/unknown, unsafe casts, discriminated unions, generics and stricter tsconfig flags.
  Use this skill when writing, reviewing, or fixing TypeScript where type safety matters — type errors, narrowing, unsafe casts, or tightening compiler strictness.
  Triggers: user mentions "TypeScript", "type error", "tsc", "strict", "type safety", "narrowing", "any", "unknown", "discriminated union", "branded type", "noUncheckedIndexedAccess", "exactOptionalPropertyTypes".
version: 2.2.3
required-capabilities: [filesystem.read, filesystem.write]
required-tools: []
optional-capabilities: [verification.run]
trigger: "Use this skill when writing, reviewing, or fixing TypeScript where type safety matters \u2014 type errors, narrowing, unsafe casts, or tightening compiler strictness."
metadata:
  routing-group: frontend
paths: ["tsconfig*.json"]
---

# TypeScript Strict

## Selection card
- Task: TypeScript contracts and narrowing without any.
- Start: Run the project's type check and read the tsconfig strictness flags before touching types.
- Finish: The type check passes without new any, unchecked casts or suppressions, and the types match runtime behavior.
- Version gate: When selecting or changing technology versions, verify registry or upstream releases with tech-stack. Reject new targets below the documented minimum and updates below either the minimum or the installed version. Verify resolutions or stop.

## Overview

Target TypeScript 7.1.2, verified from npm on 2026-12-17. Static types protect
compile-time contracts; external data still needs runtime validation. Work
within the project strictness and module-resolution contract.

## Rules

1. **Pre-flight: Inspect repo `tsconfig.json` & live TypeScript version first.** Check `package.json`
   for the installed `typescript` version and inspect the project's `tsconfig.json`. Query
   `registry.npmjs.org/typescript/latest` before recommending modern compiler flags (e.g.
   `isolatedDeclarations` in TS 5.5+, `satisfies` in TS 4.9+) to ensure compiler compatibility.
2. Respect the project's `tsconfig`. Write code that passes the flags it has.
   Tightening flags repo-wide is a separate, requested change — it can surface
   hundreds of errors.
3. Fix type errors, don't silence them. No `as any`, no `as unknown as T`, no
   `@ts-ignore`; a `@ts-expect-error` needs a comment explaining why.
3. Choose satisfies when validating an inferred expression without replacing its
   inferred type; keep intentional annotations/widening where the contract needs them.
4. Validate at trust boundaries. JSON, network responses, environment, and user
   input arrive as `unknown` and are narrowed by Zod, TypeBox, or explicit type guards.
5. Prefer narrowing to assertion. A non-null `!` or an `as` cast is acceptable
   only where the invariant is locally obvious and a check would be noise.
6. Model finite states as discriminated unions, and end exhaustive switches with
   a `never` check so a new variant fails to compile.
7. Always handle potential `undefined` safely when `noUncheckedIndexedAccess` is active.
8. Annotate the return types of exported functions (`isolatedDeclarations` compliance);
   inference is fine inside private helpers.

## Fixing a type error

1. Read the full error, including the "Type X is not assignable to Y" chain —
   the last line usually names the real mismatch.
2. Decide which side is wrong: the value, or the declared type. Changing the
   declaration to match a buggy value hides the bug.
3. Fix at the source of the bad value, not at every use site.
4. Re-run the checker; one fix can expose or clear several errors.

## Patterns

```ts
// Exhaustive switch — adding a variant becomes a compile error here.
type Block =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string }
  | { type: 'error'; message: string };

function assertNever(value: never): never {
  throw new Error(`Unhandled variant: ${JSON.stringify(value)}`);
}

function render(block: Block): string {
  switch (block.type) {
    case 'text':
      return block.text;
    case 'image':
      return block.url; // Caller must render/escape this as data, never interpolate untrusted HTML.
    case 'error':
      return block.message;
    default:
      return assertNever(block);
  }
}

// Trust boundary — unknown in, narrowed out.
interface User {
  id: string;
  email: string;
}

function isUser(value: unknown): value is User {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>).id === 'string' &&
    typeof (value as Record<string, unknown>).email === 'string'
  );
}

const body: unknown = await response.json();
if (!isUser(body)) throw new Error('Unexpected user payload');

// Branded id — a SessionId can no longer be passed where a UserId is expected.
type UserId = string & { readonly __brand: 'UserId' };
const toUserId = (raw: string): UserId => raw as UserId; // the one sanctioned cast
```

With a schema library already in the project (zod, valibot, arktype), use it at
the boundary instead of hand-written guards.

## Strictness flags worth knowing

| Flag | What it catches | Typical fix |
|---|---|---|
| `strict` | Implicit any, unchecked null, loose function types | Annotate; narrow nullables |
| `noUncheckedIndexedAccess` | `arr[i]` and `record[key]` may be undefined | Check the value, or use `.at()` with a guard |
| `exactOptionalPropertyTypes` | `prop?: T` receiving an explicit `undefined` | Declare `prop?: T \| undefined`, or omit the key |
| `noImplicitReturns` | Code paths that fall off the end | Return on every path |
| `noImplicitOverride` | Accidental method overrides | Add `override` |

## Anti-patterns

| Anti-pattern | Why it hurts | Instead |
|---|---|---|
| `as any` / double assertion | Turns off checking for everything downstream | Narrow, or fix the declaration |
| `Function`, `Object`, `{}` as types | Accept almost anything | Specific signatures and shapes |
| `Promise<any>` | Callers lose all type information | `Promise<unknown>` or a generic |
| `a?.b?.c?.d` to dodge an unclear type | Hides which level can be absent | Establish what can be absent, then narrow |
| Optional fields for mutually exclusive states | Allows impossible combinations | Discriminated union |
| Loosening `tsconfig` to make an error go away | Reintroduces the whole class of bugs | Fix the code |

## Before returning

- [ ] Code passes the project's own `tsconfig`, checked with the type checker
- [ ] No new `any`, double assertions, or unexplained suppressions
- [ ] External data narrowed from `unknown` at the boundary
- [ ] Finite states modeled as unions with exhaustive handling
- [ ] Exported functions have explicit return types

## Current compiler and module contract

Target TypeScript 7.1.2, checked from npm on 2026-12-17. Verify compiler/migration
support in the framework and build plugins; use the repository's authoritative
checker rather than silently substituting a different implementation.
Match moduleResolution/module/exports to the emitted runtime: bundler and
NodeNext describe different consumers. Type checking does not validate network
payloads or ensure HTML strings are escaped.
satisfies checks compatibility without serving as a runtime parser or a
universal replacement for intentional annotations and widening.
Read the [resolution reference](https://www.typescriptlang.org/tsconfig/moduleResolution.html).

**TypeScript 7 transition.** TypeScript 7 is the native compiler; TypeScript 6
was the bridge that deprecated old options. Before bumping:

- Run `npm ls typescript` (or the workspace equivalent): framework compilers,
  typed lint rules, ts-morph, test transformers and declaration bundlers that
  call the JavaScript compiler API often declare `typescript` 6.x peers — the
  current Angular compiler is one. A split (6.x for tools, 7 for checking) must
  be explicit in package.json and CI, never an accident of hoisting.
- Options deprecated in 6.0 (for example ES5 targets, `outFile`, AMD/UMD/System
  modules and the old node10 resolution) stop working in 7; read the 6.0
  deprecation list and fix tsconfig first, with 6.x and its deprecation errors.
- Confirm which compiler actually runs with `npx tsc --version` in CI logs.

## Proof-driven round (/typehunt, /boundaryhunt)

In a Proof-Driven Type & Boundary Guard round, harden one unsafe cast or
unvalidated external boundary per round. First inspect the project's installed
TypeScript and schema validator versions (for example Zod 4.6.7, Valibot, or
TypeBox). Prove with a runnable test that malformed runtime data crosses the
current boundary and causes a downstream failure or state corruption while a
valid-input control passes, replace the cast with a sound runtime guard or
schema check, and promote the boundary test into the permanent suite.

## Skills in scope

- `node-modern` — for runtime patterns in Node.js TypeScript code
- `react-modern` — for component and hook typing
- `testing` — for type-safe fixtures and assertions
