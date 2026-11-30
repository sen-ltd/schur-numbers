import { describe, it, expect } from 'vitest';
import {
  conflicts,
  isSumFree,
  wouldConflict,
  colorings,
  coloringPrefixes,
  exactCounts,
  labelledCounts,
  solve,
  countSubsets,
  countSubsetsBrute,
  countSubsetsFrom,
  subsetStates,
  schurBrute,
  parseColoring,
  classesOf,
  SCHUR,
  WEAK_SCHUR,
} from '../src/schur.ts';

/** every labelled k-colouring of 1..n without a monochromatic triple, by brute force */
function labelledBrute(k: number, n: number, rule: 'strong' | 'weak'): number {
  let c = 0;
  const col = new Array(n + 1).fill(0);
  col[0] = -1;
  for (let t = 0; t < k ** n; t++) {
    let x = t;
    for (let v = 1; v <= n; v++) {
      col[v] = x % k;
      x = Math.floor(x / k);
    }
    if (conflicts(col, rule).length === 0) c++;
  }
  return c;
}

describe('sum-free checks', () => {
  it('distinguishes the two rules', () => {
    expect(isSumFree([1, 2], 'strong')).toBe(false); // 1 + 1 = 2
    expect(isSumFree([1, 2], 'weak')).toBe(true);
    expect(isSumFree([1, 2, 3], 'weak')).toBe(false);
    expect(isSumFree([1, 4, 7, 10, 13], 'strong')).toBe(true); // all = 1 mod 3
  });

  it('lists monochromatic triples', () => {
    // 1..5 all one colour: 1+1=2, 1+2=3, 1+3=4, 1+4=5, 2+2=4, 2+3=5
    expect(conflicts([-1, 0, 0, 0, 0, 0], 'strong')).toHaveLength(6);
    expect(conflicts([-1, 0, 0, 0, 0, 0], 'weak')).toHaveLength(4);
    expect(conflicts([-1, 0, 1, 1, 0], 'strong')).toEqual([]); // {1,4} {2,3}
    expect(conflicts([-1, 0, -1, 0, 0], 'strong')).toEqual([[1, 3, 4]]);
  });

  it('wouldConflict agrees with conflicts on every single addition', () => {
    for (const rule of ['strong', 'weak'] as const)
      for (let t = 0; t < 3 ** 7; t++) {
        const col = [-1];
        let x = t;
        for (let v = 1; v <= 7; v++) {
          col.push((x % 3) - 1);
          x = Math.floor(x / 3);
        }
        if (conflicts(col, rule).length) continue;
        for (let z = 1; z <= 7; z++)
          if (col[z] < 0)
            for (let c = 0; c < 2; c++) {
              const next = col.slice();
              next[z] = c;
              expect(wouldConflict(col, z, c, rule)).toBe(conflicts(next, rule).length > 0);
            }
      }
  });
});

describe('Schur numbers', () => {
  it('brute force over all colourings gives S(1), S(2), WS(1), WS(2)', () => {
    expect(schurBrute(1, 'strong')).toBe(1);
    expect(schurBrute(2, 'strong')).toBe(4);
    expect(schurBrute(1, 'weak')).toBe(2);
    expect(schurBrute(2, 'weak')).toBe(8);
  });

  it('the census finds S(3) = 13 with 3 colourings and WS(3) = 23 with 3 colourings', () => {
    const s3 = colorings(3, 'strong');
    expect(s3.counts.length - 1).toBe(SCHUR[2]);
    expect(s3.counts).toEqual([1, 1, 1, 3, 5, 11, 20, 43, 48, 91, 50, 31, 19, 3]);
    expect(s3.maximal).toHaveLength(3);
    for (const s of s3.maximal) expect(conflicts(parseColoring(s), 'strong')).toEqual([]);
    const w3 = colorings(3, 'weak');
    expect(w3.counts.length - 1).toBe(WEAK_SCHUR[2]);
    expect(w3.maximal).toHaveLength(3);
    for (const s of w3.maximal) expect(conflicts(parseColoring(s), 'weak')).toEqual([]);
  });

  it('labelled counts rebuilt from the canonical census equal brute force', () => {
    for (const rule of ['strong', 'weak'] as const) {
      const atMost = [1, 2, 3].map((k) => colorings(k, rule, 9).counts);
      for (const k of [2, 3]) {
        const lab = labelledCounts(atMost, k);
        for (let n = 1; n <= 9; n++) expect(lab[n] ?? 0).toBe(labelledBrute(k, n, rule));
      }
    }
  });

  it('exact counts never go negative and sum back to the at-most counts', () => {
    const atMost = [1, 2, 3].map((k) => colorings(k, 'weak').counts);
    const ex = exactCounts(atMost);
    for (const row of ex) for (const v of row) expect(v).toBeGreaterThanOrEqual(0);
    for (let n = 0; n < atMost[2].length; n++)
      expect((ex[0][n] ?? 0) + (ex[1][n] ?? 0) + (ex[2][n] ?? 0)).toBe(atMost[2][n]);
  });

  it('splitting the tree on prefixes loses nothing', () => {
    const whole = colorings(3, 'weak');
    const d = 8;
    const sum = new Array(whole.counts.length).fill(0);
    for (const p of coloringPrefixes(3, 'weak', d)) {
      const r = colorings(3, 'weak', 200, p);
      r.counts.forEach((v, n) => n >= d && (sum[n] += v));
    }
    for (let n = d; n < whole.counts.length; n++) expect(sum[n]).toBe(whole.counts[n]);
  });

  it('a truncated census stops at maxN', () => {
    const r = colorings(4, 'weak', 12);
    expect(r.counts).toHaveLength(13);
  });
});

describe('solver', () => {
  it('fills 1..13 with three colours and proves 1..14 impossible', () => {
    const r = solve(new Array(14).fill(-1), 3, 'strong');
    expect(r.status).toBe('found');
    expect(conflicts(r.col!, 'strong')).toEqual([]);
    expect(solve(new Array(15).fill(-1), 3, 'strong').status).toBe('none');
  });

  it('keeps the numbers the player fixed', () => {
    const p = new Array(24).fill(-1);
    p[1] = 2;
    p[23] = 0;
    const r = solve(p, 3, 'weak');
    expect(r.status).toBe('found');
    expect(r.col![1]).toBe(2);
    expect(r.col![23]).toBe(0);
    expect(conflicts(r.col!, 'weak')).toEqual([]);
  });

  it('rejects a start that already has a triple', () => {
    expect(solve([-1, 0, 0, -1], 2, 'strong').status).toBe('none');
  });

  it('finds a four-colouring of 1..44 (Schur number S(4) = 44)', () => {
    const r = solve(new Array(45).fill(-1), 4, "strong");
    expect(r.status).toBe('found');
    expect(conflicts(r.col!, 'strong')).toEqual([]);
    expect(classesOf(r.col!, 4).flat()).toHaveLength(44);
  });

  it('reports the budget instead of hanging', () => {
    expect(solve(new Array(45).fill(-1), 4, 'strong', 50).status).toBe('budget');
  });
});

describe('sum-free subsets', () => {
  it('agree with brute force for n <= 16', () => {
    for (const rule of ['strong', 'weak'] as const) {
      const c = countSubsets(16, rule);
      for (let n = 0; n <= 16; n++) expect(c[n]).toBe(countSubsetsBrute(n, rule));
    }
  });

  it('start of OEIS A007865 and A085489', () => {
    expect(countSubsets(15, 'strong')).toEqual([1, 2, 3, 6, 9, 16, 24, 42, 61, 108, 151, 253, 369, 607, 847, 1400]);
    expect(countSubsets(10, 'weak')).toEqual([1, 2, 4, 7, 13, 22, 37, 61, 102, 162, 261]);
  });

  it('the 64-bit state survives crossing bit 32 (n up to 40 vs. a BigInt split)', () => {
    for (const rule of ['strong', 'weak'] as const) {
      const N = 40;
      const cnt = new Float64Array(N + 2);
      for (const [m, a, b, c, d] of subsetStates(N, rule, cnt, 18)) countSubsetsFrom(m, a, b, c, d, N, rule === 'weak', cnt);
      expect(Array.from(cnt.slice(0, N + 1))).toEqual(countSubsets(N, rule));
    }
    expect(countSubsets(40, 'strong')[40]).toBe(14158720);
  });
});
