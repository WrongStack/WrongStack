import { describe, expect, it } from 'vitest';
import {
  builtinTools,
  OFF_ONLY_TOOLS,
  OPTIONAL_TOOLS,
  TIER1_TOOLS,
  TIER2_TOOLS,
  TIER3_TOOLS,
} from '../src/builtin.js';
import { TOOL_ICON_MAP } from '../src/tool-icons.js';

const CODEBASE_LIFECYCLE = ['codebase-stats', 'codebase-search', 'codebase-index'];

describe('builtin codebase tool priority', () => {
  it('classifies every built-in into exactly one provider-exposure tier', () => {
    const classified = [TIER1_TOOLS, TIER2_TOOLS, TIER3_TOOLS, OFF_ONLY_TOOLS]
      .flat()
      .map((tool) => tool.name);
    expect(new Set(classified).size).toBe(classified.length);
    expect([...classified].sort()).toEqual(builtinTools.map((tool) => tool.name).sort());
  });

  it('keeps oneOf/allOf/anyOf out of every top-level input schema', () => {
    // Anthropic's Messages API rejects a tool whose input_schema carries a
    // combinator at the top level, and a WrongForge (Claude-bound) turn sends
    // the whole registry: one offender fails every task with a 500.
    const offenders = builtinTools
      .filter((tool) => tool.inputSchema.oneOf || tool.inputSchema.allOf || tool.inputSchema.anyOf)
      .map((tool) => tool.name);
    expect(offenders).toEqual([]);
  });

  it('keeps the complete index lifecycle in Tier 1 instead of optional Tier 3', () => {
    const tier1Names = TIER1_TOOLS.map((tool) => tool.name);
    const tier3Names = TIER3_TOOLS.map((tool) => tool.name);
    const optionalNames = OPTIONAL_TOOLS.map((tool) => tool.name);

    expect(tier1Names).toEqual(expect.arrayContaining(CODEBASE_LIFECYCLE));
    for (const name of CODEBASE_LIFECYCLE) {
      expect(tier3Names).not.toContain(name);
      expect(optionalNames).not.toContain(name);
    }
  });

  it('presents index discovery before broad filesystem search tools', () => {
    const names = builtinTools.map((tool) => tool.name);
    const firstFallback = Math.min(
      names.indexOf('glob'),
      names.indexOf('grep'),
      names.indexOf('tree'),
    );

    for (const name of CODEBASE_LIFECYCLE) {
      expect(names.indexOf(name)).toBeGreaterThanOrEqual(0);
      expect(names.indexOf(name)).toBeLessThan(firstFallback);
    }
  });

  it('validates every built-in selection contract against the canonical catalog', () => {
    const knownToolNames = new Set([
      ...builtinTools.map((tool) => tool.name),
      ...Object.keys(TOOL_ICON_MAP),
    ]);
    const withSelection = builtinTools.filter((tool) => tool.selection !== undefined);
    expect(withSelection.length).toBeGreaterThanOrEqual(30);

    for (const tool of withSelection) {
      const { doNotUseWhen, useInstead = [] } = tool.selection!;
      expect(doNotUseWhen.trim().length, `${tool.name} doNotUseWhen`).toBeGreaterThan(0);
      expect(useInstead.length, `${tool.name} useInstead`).toBeGreaterThan(0);
      for (const target of useInstead) {
        expect(target, `${tool.name} must not point to itself`).not.toBe(tool.name);
        expect(
          knownToolNames.has(target),
          `${tool.name}.selection.useInstead references unknown tool "${target}"`,
        ).toBe(true);
      }
    }
  });

  it('keeps redundant or low-frequency tools in Tier 3 instead of Tier 1/2', () => {
    const directBelowOff = new Set([...TIER1_TOOLS, ...TIER2_TOOLS].map((tool) => tool.name));
    const tier3Names = new Set(TIER3_TOOLS.map((tool) => tool.name));
    for (const name of ['language_info', 'language', 'language_package', 'install', 'audit']) {
      expect(tier3Names.has(name), `${name} should be in TIER3_TOOLS`).toBe(true);
      expect(directBelowOff.has(name), `${name} should not be in TIER1/TIER2`).toBe(false);
    }
    const fetchBuiltin = builtinTools.find((tool) => tool.name === 'fetch');
    expect(fetchBuiltin?.aliases).toContain('read_url_content');
    expect(builtinTools.some((tool) => tool.name === 'read_url_content')).toBe(false);
  });
});
