// Schur numbers, weak Schur numbers and sum-free sets.
//
// A set of positive integers is *sum-free* when it contains no x, y, z with x + y = z. Two versions:
//   - Schur ("strong")  : x = y is allowed, so {1, 2} is not sum-free (1 + 1 = 2).
//   - weak Schur        : x and y must be distinct, so {1, 2} is fine but {1, 2, 3} is not.
// Schur's theorem (1916): for every k there is a largest n such that 1..n can be split into k
// sum-free colours. That n is the Schur number S(k) = 1, 4, 13, 44, 160 (OEIS A045652); the weak
// version is WS(k) = 2, 8, 23, 66 (A072842).
//
// Everything here is plain TypeScript with no dependencies so that the page, the tests and the
// worker-thread census (tools/) share one implementation.

export type Rule = 'strong' | 'weak';

/** Published values, used by the page and checked by tests / tools/verify.mts. */
export const SCHUR = [1, 4, 13, 44, 160]; // S(1..5), A045652
export const WEAK_SCHUR = [2, 8, 23, 66]; // WS(1..4), A072842

// ------------------------------------------------------------------ checking a colouring

/** Monochromatic triples x + y = z (x <= y, x < y for the weak rule) of a colouring.
 *  col[v] is the colour of v (index 0 unused), or -1 when v is not coloured yet. */
export function conflicts(col: ArrayLike<number>, rule: Rule): [number, number, number][] {
  const n = col.length - 1;
  const out: [number, number, number][] = [];
  for (let x = 1; x <= n; x++) {
    if (col[x] < 0) continue;
    for (let y = rule === 'weak' ? x + 1 : x; x + y <= n; y++) {
      if (col[y] === col[x] && col[x + y] === col[x]) out.push([x, y, x + y]);
    }
  }
  return out;
}

export function isSumFree(set: Iterable<number>, rule: Rule): boolean {
  const s = new Set(set);
  for (const x of s) for (const y of s) if ((rule === 'strong' || x !== y) && s.has(x + y)) return false;
  return true;
}

/** Would giving z colour c create a monochromatic triple with what is already coloured? */
export function wouldConflict(col: ArrayLike<number>, z: number, c: number, rule: Rule): boolean {
  const n = col.length - 1;
  const strong = rule === 'strong';
  if (strong && ((2 * z <= n && col[2 * z] === c) || (z % 2 === 0 && col[z / 2] === c))) return true;
  for (let x = 1; x <= n; x++) {
    if (x === z || col[x] !== c) continue;
    // z as the sum: x + (z - x) = z
    if (x < z && 2 * x !== z && col[z - x] === c) return true;
    // z as a summand: x + z = x + z
    if (x + z <= n && col[x + z] === c) return true;
  }
  return false;
}

// ------------------------------------------------------------------ census of colourings

export type ColoringCensus = {
  k: number;
  rule: Rule;
  /** counts[n] = number of colourings of 1..n with at most k sum-free colours, up to renaming
   *  the colours (colours are numbered in order of first appearance). counts[0] = 1. */
  counts: number[];
  /** the colourings of maximal length (each a string of digits, colour of 1 first) */
  maximal: string[];
  nodes: number;
};

/**
 * Every sum-free colouring of 1..n for every n, by backtracking on n = 1, 2, 3, ...
 * forb[c][z] counts the pairs in colour c that sum to z, so a number may take colour c iff
 * forb[c][z] = 0. Colours are used in order of first appearance, which divides by k! exactly.
 * `prefix` fixes the colours of 1..prefix.length (must itself be canonical and sum-free).
 */
export function colorings(k: number, rule: Rule, maxN = 200, prefix: number[] = [], keep = 20000): ColoringCensus {
  const weak = rule === 'weak';
  const M = 2 * maxN + 2;
  const forb = new Int32Array(k * M);
  const mem: Int32Array[] = [];
  for (let c = 0; c < k; c++) mem.push(new Int32Array(maxN + 1));
  const sz = new Int32Array(k);
  const col = new Int8Array(maxN + 2);
  const counts = new Float64Array(maxN + 2);
  let nodes = 0;
  let best = -1;
  let maximal: string[] = [];

  const add = (m: number, c: number, d: number) => {
    const b = c * M;
    const L = mem[c];
    if (d > 0) {
      for (let i = 0; i < sz[c]; i++) forb[b + L[i] + m]++;
      if (!weak) forb[b + 2 * m]++;
      L[sz[c]++] = m;
    } else {
      sz[c]--;
      for (let i = 0; i < sz[c]; i++) forb[b + L[i] + m]--;
      if (!weak) forb[b + 2 * m]--;
    }
    col[m] = c;
  };

  const rec = (m: number, used: number) => {
    nodes++;
    const len = m - 1;
    counts[len]++;
    if (len > best) {
      best = len;
      maximal = [];
    }
    if (len === best && maximal.length < keep) {
      let s = '';
      for (let i = 1; i <= len; i++) s += col[i];
      maximal.push(s);
    }
    if (m > maxN) return;
    const top = Math.min(used + 1, k);
    for (let c = 0; c < top; c++) {
      if (forb[c * M + m]) continue;
      add(m, c, 1);
      rec(m + 1, c === used ? used + 1 : used);
      add(m, c, -1);
    }
  };

  let used = 0;
  for (let i = 0; i < prefix.length; i++) {
    const m = i + 1;
    const c = prefix[i];
    if (c > used || c >= k || forb[c * M + m]) throw new Error('bad prefix ' + prefix.join(''));
    add(m, c, 1);
    if (c === used) used++;
  }
  rec(prefix.length + 1, used);
  let last = maxN + 1;
  while (last > 0 && counts[last] === 0) last--;
  const out = Array.from(counts.slice(0, last + 1));
  return { k, rule, counts: out, maximal, nodes };
}

/** All canonical sum-free prefixes of length d (used to split the census across threads). */
export function coloringPrefixes(k: number, rule: Rule, d: number): number[][] {
  const out: number[][] = [];
  const col: number[] = [-1];
  const rec = (m: number, used: number) => {
    if (m > d) {
      out.push(col.slice(1));
      return;
    }
    for (let c = 0; c < Math.min(used + 1, k); c++) {
      if (wouldConflict([...col, -1], m, c, rule)) continue;
      col.push(c);
      rec(m + 1, c === used ? used + 1 : used);
      col.pop();
    }
  };
  rec(1, 0);
  return out;
}

/** Colourings using exactly j colours, from the "at most" counts: exact_j = atMost_j - atMost_{j-1}. */
export function exactCounts(atMost: number[][]): number[][] {
  return atMost.map((row, j) => row.map((v, n) => v - (j > 0 ? (atMost[j - 1][n] ?? 0) : 0)));
}

/** Labelled colourings with k named colours: sum over j of exact_j * k!/(k-j)!. */
export function labelledCounts(atMost: number[][], k: number): number[] {
  const ex = exactCounts(atMost.slice(0, k));
  const len = atMost[k - 1].length;
  const out: number[] = [];
  for (let n = 0; n < len; n++) {
    let s = 0;
    let f = 1;
    for (let j = 1; j <= k; j++) {
      f *= k - j + 1; // k!/(k-j)!
      s += (ex[j - 1][n] ?? 0) * f;
    }
    out.push(n === 0 ? 1 : s);
  }
  return out;
}

// ------------------------------------------------------------------ solver for the puzzle

export type SolveResult = { status: 'found' | 'none' | 'budget'; col: number[] | null; nodes: number };

/**
 * Complete a partial colouring of 1..n (col[v] = -1 for blank) with k sum-free colours.
 * Depth-first search on 1, 2, 3, ... with the same pair counters as the census (forb[c][z] = number
 * of pairs in colour c summing to z), so a step costs O(size of the colour). Two prunings:
 *  - a number the player fixed must keep its colour, and the search backs up as soon as some fixed
 *    number z in colour c gets forb[c][z] > 0 (it can never be coloured any more);
 *  - colours that no fixed number uses and that are not used yet are interchangeable, so only the
 *    first of them is tried.
 */
export function solve(partial: ArrayLike<number>, k: number, rule: Rule, budget = 50_000_000): SolveResult {
  const n = partial.length - 1;
  const weak = rule === 'weak';
  const fixed = Int8Array.from({ length: n + 1 }, (_, v) => (v === 0 ? -1 : partial[v]));
  const named = new Uint8Array(k);
  for (let v = 1; v <= n; v++) {
    if (fixed[v] >= k) return { status: 'none', col: null, nodes: 0 };
    if (fixed[v] >= 0) named[fixed[v]] = 1;
  }
  const check = Array.from(fixed, (c) => (c < 0 ? -1 : c));
  if (conflicts(check, rule).length) return { status: 'none', col: null, nodes: 0 };
  const M = 2 * n + 2;
  const forb = new Int32Array(k * M);
  const mem: Int32Array[] = Array.from({ length: k }, () => new Int32Array(n + 1));
  const sz = new Int32Array(k);
  const col = new Array<number>(n + 1).fill(-1);
  const usedFresh = new Uint8Array(k); // non-named colours in use
  let dead = 0; // fixed numbers that have become impossible
  let nodes = 0;
  const bump = (c: number, z: number, d: number) => {
    if (z > n) return;
    const i = c * M + z;
    if (fixed[z] === c && z > 0) {
      if (d > 0 && forb[i] === 0) dead++;
      if (d < 0 && forb[i] === 1) dead--;
    }
    forb[i] += d;
  };
  const place = (m: number, c: number, d: number) => {
    const L = mem[c];
    if (d < 0) sz[c]--;
    for (let i = 0; i < sz[c]; i++) bump(c, L[i] + m, d);
    if (!weak) bump(c, 2 * m, d);
    if (d > 0) L[sz[c]++] = m;
  };
  const rec = (m: number): boolean | null => {
    if (++nodes > budget) return null;
    if (m > n) return true;
    let triedFresh = false;
    for (let c = 0; c < k; c++) {
      if (fixed[m] >= 0 && c !== fixed[m]) continue;
      if (forb[c * M + m]) continue;
      const fresh = !named[c] && !usedFresh[c];
      if (fresh) {
        if (triedFresh) continue;
        triedFresh = true;
        usedFresh[c] = 1;
      }
      place(m, c, 1);
      col[m] = c;
      if (dead === 0) {
        const r = rec(m + 1);
        if (r !== false) return r;
      }
      place(m, c, -1);
      col[m] = -1;
      if (fresh) usedFresh[c] = 0;
    }
    return false;
  };
  const r = rec(1);
  if (r === null) return { status: 'budget', col: null, nodes };
  return r ? { status: 'found', col, nodes } : { status: 'none', col: null, nodes };
}

// ------------------------------------------------------------------ sum-free subsets of 1..n

/**
 * Count sum-free subsets of {1..n} for every n <= N (N <= 64), continuing from a partial state.
 * A set S and its forbidden set F (all sums inside S) are 64-bit masks kept in two 32-bit halves;
 * bit v-1 stands for the number v. Deciding m: leave it out, or (if m is not in F) put it in and
 * add S + m (and 2m for the strong rule) to F. The last level is counted without recursing.
 *
 * State: numbers 1..m-1 are decided. cnt[m-1] += 1 for this node, cnt[n] for every descendant.
 */
export function countSubsetsFrom(
  m: number,
  slo: number,
  shi: number,
  flo: number,
  fhi: number,
  N: number,
  weak: boolean,
  cnt: Float64Array,
): number {
  let nodes = 1;
  cnt[m - 1]++;
  if (m > N) return nodes;
  const inF = m <= 32 ? (flo >>> (m - 1)) & 1 : (fhi >>> (m - 33)) & 1;
  if (m === N) {
    cnt[N] += inF ? 1 : 2;
    return nodes;
  }
  nodes += countSubsetsFrom(m + 1, slo, shi, flo, fhi, N, weak, cnt);
  if (inF) return nodes;
  // S + m
  let alo: number, ahi: number;
  if (m >= 32) {
    alo = 0;
    ahi = (slo << (m - 32)) >>> 0;
  } else {
    alo = (slo << m) >>> 0;
    ahi = ((shi << m) | (slo >>> (32 - m))) >>> 0;
  }
  let nflo = (flo | alo) >>> 0;
  let nfhi = (fhi | ahi) >>> 0;
  if (!weak) {
    const v = 2 * m;
    if (v <= 32) nflo = (nflo | (1 << (v - 1))) >>> 0;
    else if (v <= 64) nfhi = (nfhi | (1 << (v - 33))) >>> 0;
  }
  let nslo = slo;
  let nshi = shi;
  if (m <= 32) nslo = (slo | (1 << (m - 1))) >>> 0;
  else nshi = (shi | (1 << (m - 33))) >>> 0;
  nodes += countSubsetsFrom(m + 1, nslo, nshi, nflo, nfhi, N, weak, cnt);
  return nodes;
}

/** Sum-free subsets of {1..n} for n = 0..N in one thread. */
export function countSubsets(N: number, rule: Rule): number[] {
  if (N > 64) throw new Error('N <= 64');
  const cnt = new Float64Array(N + 2);
  if (N === 0) return [1];
  countSubsetsFrom(1, 0, 0, 0, 0, N, rule === 'weak', cnt);
  return Array.from(cnt.slice(0, N + 1));
}

export type SubsetState = [m: number, slo: number, shi: number, flo: number, fhi: number];

/**
 * Work units for tools/subsets.mts. Splitting at a fixed depth is badly unbalanced: the state
 * "nothing chosen yet" leaves every large number free (any subset of {N/2+1 .. N} is sum-free),
 * so one unit would hold most of the tree. Instead a state is split further while its free
 * numbers (undecided and not forbidden) exceed `maxFree`; `est` = 2^free is a crude size bound.
 * cnt gets the counts of the levels the splitting walks through. Pass d to split at a fixed depth.
 */
export function subsetStates(
  N: number,
  rule: Rule,
  cnt: Float64Array,
  maxFree = 30,
  d = Infinity,
): SubsetState[] {
  const out: SubsetState[] = [];
  const weak = rule === 'weak';
  const mask = (1n << 64n) - 1n;
  const rec = (m: number, s: bigint, f: bigint) => {
    let free = 0;
    for (let v = m; v <= N; v++) if (!((f >> BigInt(v - 1)) & 1n)) free++;
    if (m > d || m >= N || free <= maxFree) {
      out.push([m, Number(s & 0xffffffffn), Number(s >> 32n), Number(f & 0xffffffffn), Number((f >> 32n) & 0xffffffffn)]);
      return;
    }
    cnt[m - 1]++;
    rec(m + 1, s, f);
    if ((f >> BigInt(m - 1)) & 1n) return;
    let nf = f | (s << BigInt(m));
    if (!weak) nf |= 1n << BigInt(2 * m - 1);
    rec(m + 1, s | (1n << BigInt(m - 1)), nf & mask);
  };
  rec(1, 0n, 0n);
  return out;
}

/** number of free (undecided, not forbidden) numbers of a state, for ordering the work */
export function freeOf([m, , , flo, fhi]: SubsetState, N: number): number {
  let free = 0;
  for (let v = m; v <= N; v++) if (!(v <= 32 ? (flo >>> (v - 1)) & 1 : (fhi >>> (v - 33)) & 1)) free++;
  return free;
}

/** Brute force over all 2^n subsets (tests only). */
export function countSubsetsBrute(n: number, rule: Rule): number {
  let c = 0;
  for (let mask = 0; mask < 1 << n; mask++) {
    const s: number[] = [];
    for (let v = 1; v <= n; v++) if (mask & (1 << (v - 1))) s.push(v);
    if (isSumFree(s, rule)) c++;
  }
  return c;
}

/** Largest n with a sum-free k-colouring, by brute force over all k^n colourings (tests only). */
export function schurBrute(k: number, rule: Rule, limit = 30): number {
  let best = 0;
  for (let n = 1; n <= limit; n++) {
    let found = false;
    const col = new Array(n + 1).fill(0);
    col[0] = -1;
    const total = k ** n;
    for (let t = 0; t < total && !found; t++) {
      let x = t;
      for (let v = 1; v <= n; v++) {
        col[v] = x % k;
        x = Math.floor(x / k);
      }
      if (conflicts(col, rule).length === 0) found = true;
    }
    if (!found) break;
    best = n;
  }
  return best;
}

/** Parse "0102..." (colour digits of 1, 2, ...) into a colour array with index 0 unused. */
export function parseColoring(s: string): number[] {
  return [-1, ...[...s].map((ch) => (ch === '.' ? -1 : Number(ch)))];
}

export function classesOf(col: ArrayLike<number>, k: number): number[][] {
  const out: number[][] = Array.from({ length: k }, () => []);
  for (let v = 1; v < col.length; v++) if (col[v] >= 0) out[col[v]].push(v);
  return out;
}
