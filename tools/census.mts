// Exhaustive census of sum-free colourings (src/schur.ts `colorings`).
//
// Complete trees: k = 1..4 colours with the Schur rule and k = 1..3 with the weak rule. Each gives
// the number of colourings of 1..n for every n (up to renaming colours), the Schur number as the
// last n with a colouring, and every colouring of that maximal length.
// Truncated trees (too big to finish): k = 4 weak and k = 5 Schur, counted to a fixed n, plus a
// Knuth random-probe estimate of the size of the whole tree.
//
// Output: runs/colorings.json   usage: node tools/census.mts
import { writeFileSync, mkdirSync } from 'node:fs';
import { colorings, type Rule } from '../src/schur.ts';

const jobs: { k: number; rule: Rule; maxN: number }[] = [
  { k: 1, rule: 'strong', maxN: 200 },
  { k: 2, rule: 'strong', maxN: 200 },
  { k: 3, rule: 'strong', maxN: 200 },
  { k: 4, rule: 'strong', maxN: 200 },
  { k: 1, rule: 'weak', maxN: 200 },
  { k: 2, rule: 'weak', maxN: 200 },
  { k: 3, rule: 'weak', maxN: 200 },
  { k: 4, rule: 'weak', maxN: 24 },
  { k: 5, rule: 'strong', maxN: 18 },
];

/** mulberry32, so that the estimate is reproducible */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Knuth (1975): follow one random root-to-leaf path, weight = product of branching factors. */
function knuthEstimate(k: number, rule: Rule, maxN: number, probes: number, seed: number) {
  const r = rng(seed);
  const M = 2 * maxN + 2;
  let total = 0;
  let deepest = 0;
  const perLevel = new Float64Array(maxN + 2);
  for (let t = 0; t < probes; t++) {
    const forb = new Uint8Array(k * M);
    const mem: number[][] = Array.from({ length: k }, () => []);
    let used = 0;
    let w = 1;
    let m = 1;
    for (;;) {
      perLevel[m - 1] += w;
      total += w;
      if (m > maxN) break;
      const ch: number[] = [];
      for (let c = 0; c < Math.min(used + 1, k); c++) if (!forb[c * M + m]) ch.push(c);
      if (!ch.length) break;
      w *= ch.length;
      const c = ch[Math.floor(r() * ch.length)];
      for (const x of mem[c]) forb[c * M + x + m] = 1;
      if (rule === 'strong') forb[c * M + 2 * m] = 1;
      mem[c].push(m);
      if (c === used) used++;
      m++;
    }
    deepest = Math.max(deepest, m - 1);
  }
  return {
    probes,
    seed,
    nodes: total / probes,
    perLevel: Array.from(perLevel.slice(0, deepest + 1)).map((v) => v / probes),
    deepestProbe: deepest,
  };
}

mkdirSync('runs', { recursive: true });
const rows: any[] = [];
for (const j of jobs) {
  const t0 = Date.now();
  const r = colorings(j.k, j.rule, j.maxN);
  const ms = Date.now() - t0;
  const complete = r.counts.length - 1 < j.maxN;
  const row: any = {
    k: j.k,
    rule: j.rule,
    complete,
    maxN: complete ? r.counts.length - 1 : null,
    countedTo: r.counts.length - 1,
    counts: r.counts,
    maximal: complete ? r.maximal : [],
    nodes: r.nodes,
    ms,
  };
  if (!complete) row.estimate = knuthEstimate(j.k, j.rule, j.rule === 'weak' ? 70 : 170, 1_000_000, 20261201);
  rows.push(row);
  console.log(
    `k=${j.k} ${j.rule}: ${complete ? `max n = ${row.maxN}, ${r.maximal.length} maximal colourings` : `counted to n = ${row.countedTo}, est. tree ${row.estimate.nodes.toExponential(2)}`}, nodes=${r.nodes} ${(ms / 1000).toFixed(1)}s`,
  );
  writeFileSync('runs/colorings.json', JSON.stringify({ rows, date: new Date().toISOString() }, null, 1));
}
console.log('census done');
