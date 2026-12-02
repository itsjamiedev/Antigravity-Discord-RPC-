import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SkillUsageStat } from '../shared/types.js';
import { computeSkillTokenShares, TokenStore } from '../tracker/token-store.js';

function makeSkill(
  skillName: string,
  totalTokens: number,
  invocationCount: number,
  lastUsedAt: string = '2026-12-02T00:00:00.000Z'
): SkillUsageStat {
  const inputTokens = Math.floor(totalTokens * 0.6);
  const cacheReadTokens = Math.floor(totalTokens * 0.2);
  const outputTokens = totalTokens - inputTokens - cacheReadTokens;
  return {
    skillName,
    invocationCount,
    tokens: {
      inputTokens,
      cacheReadTokens,
      outputTokens,
      totalTokens,
      estimated: false,
      source: totalTokens > 0 ? 'transcript_exact' : 'unavailable',
    },
    lastUsedAt,
  };
}

describe('computeSkillTokenShares', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns an empty array for empty input', () => {
    expect(computeSkillTokenShares([])).toEqual([]);
  });

  it('computes accurate percentageOfTotal and avgTokensPerRun rounded to 2 decimal places', () => {
    const skills = [
      makeSkill('skill-a', 3000, 3),
      makeSkill('skill-b', 1000, 2),
    ];

    const shares = computeSkillTokenShares(skills);
    expect(shares).toHaveLength(2);
    expect(shares[0]).toMatchObject({
      skillName: 'skill-a',
      percentageOfTotal: 75,
      invocations: 3,
      avgTokensPerRun: 1000,
    });
    expect(shares[1]).toMatchObject({
      skillName: 'skill-b',
      percentageOfTotal: 25,
      invocations: 2,
      avgTokensPerRun: 500,
    });
  });

  it('handles repeating decimals and totalTokensOverride cleanly', () => {
    const skills = [
      makeSkill('alpha', 1000, 1),
      makeSkill('beta', 2000, 4),
    ];

    const shares = computeSkillTokenShares(skills);
    expect(shares[0]?.skillName).toBe('beta');
    expect(shares[0]?.percentageOfTotal).toBe(66.67);
    expect(shares[1]?.skillName).toBe('alpha');
    expect(shares[1]?.percentageOfTotal).toBe(33.33);

    const overridden = computeSkillTokenShares(skills, 10000);
    expect(overridden[0]?.percentageOfTotal).toBe(20);
    expect(overridden[1]?.percentageOfTotal).toBe(10);
  });

  it('sorts descending by tokens, then invocations, then alphabetically by skillName', () => {
    const skills = [
      makeSkill('zeta', 500, 2),
      makeSkill('alpha', 500, 2),
      makeSkill('gamma', 500, 5),
      makeSkill('top', 2500, 1),
    ];

    const shares = computeSkillTokenShares(skills);
    expect(shares.map((s) => s.skillName)).toEqual(['top', 'gamma', 'alpha', 'zeta']);
  });

  it('handles zero-token and zero-invocation edge cases without NaN or Infinity', () => {
    const skills = [
      makeSkill('zero-both', 0, 0),
      makeSkill('zero-tokens-with-runs', 0, 4),
    ];

    const shares = computeSkillTokenShares(skills);
    expect(shares).toHaveLength(2);
    for (const share of shares) {
      expect(share.percentageOfTotal).toBe(0);
      expect(share.avgTokensPerRun).toBe(0);
      expect(Number.isFinite(share.percentageOfTotal)).toBe(true);
      expect(Number.isFinite(share.avgTokensPerRun)).toBe(true);
      expect(share.tokens.source).toBe('unavailable');
    }
    expect(shares[0]?.skillName).toBe('zero-tokens-with-runs');
    expect(shares[1]?.skillName).toBe('zero-both');
  });

  it('integrates with TokenStore.getSkillTokenShares()', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-skill-shares-'));
    tempDirs.push(dir);
    const storePath = path.join(dir, 'tokens.json');
    const store = new TokenStore(storePath);

    try {
      store.recordSkillUsage('engineering', {
        inputTokens: 600,
        cacheReadTokens: 0,
        outputTokens: 400,
        totalTokens: 1000,
        estimated: false,
        source: 'transcript_exact',
      });
      store.recordSkillUsage('tdd', {
        inputTokens: 1800,
        cacheReadTokens: 0,
        outputTokens: 1200,
        totalTokens: 3000,
        estimated: false,
        source: 'transcript_exact',
      });

      const shares = store.getSkillTokenShares();
      expect(shares).toHaveLength(2);
      expect(shares[0]?.skillName).toBe('tdd');
      expect(shares[0]?.percentageOfTotal).toBe(75);
      expect(shares[1]?.skillName).toBe('engineering');
      expect(shares[1]?.percentageOfTotal).toBe(25);
    } finally {
      store.close();
    }
  });
});
