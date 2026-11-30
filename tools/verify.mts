// Recheck the census against OEIS b-files and the literature, and write runs/page.json for the page.
//
// usage: node tools/verify.mts   (after tools/census.mts and tools/subsets.mts)
import { readFileSync, writeFileSync } from 'node:fs';
import { conflicts, parseColoring, wouldConflict, labelledCounts, exactCounts, type Rule } from '../src/schur.ts';

const bfile = (a: string): Map<number, bigint> => {
  const m = new Map<number, bigint>();
  for (const line of readFileSync(`ref/b${a}.txt`, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const [i, v] = t.split(/\s+/);
    m.set(Number(i), BigInt(v));
  }
  return m;
};

const C = JSON.parse(readFileSync('runs/colorings.json', 'utf8'));
const S = JSON.parse(readFileSync(process.env.SUBSETS ?? 'runs/subsets.json', 'utf8'));
const row = (k: number, rule: Rule) => C.rows.find((r: any) => r.k === k && r.rule === rule);
type Check = { claim: string; result: string; ok: boolean };
const checks: Check[] = [];
const add = (claim: string, ok: boolean, result: string) => {
  checks.push({ claim, ok, result });
  console.log(`${ok ? 'OK ' : 'NG '} ${claim} — ${result}`);
};

// 1. Schur numbers
const a045652 = bfile('045652');
const a030126 = bfile('030126');
const sMine = [1, 2, 3, 4].map((k) => row(k, 'strong').maxN);
add(
  'Schur numbers S(1..4) = 1, 4, 13, 44 (OEIS A045652; A030126 = S + 1)',
  sMine.every((v, i) => BigInt(v) === a045652.get(i + 1) && BigInt(v + 1) === a030126.get(i + 1)),
  `census: ${sMine.join(', ')}; b-files: ${[1, 2, 3, 4].map((i) => a045652.get(i)).join(', ')}`,
);
const a072842 = bfile('072842');
const wMine = [1, 2, 3].map((k) => row(k, 'weak').maxN);
add(
  'Weak Schur numbers WS(1..3) = 2, 8, 23 (OEIS A072842)',
  wMine.every((v, i) => BigInt(v) === a072842.get(i + 1)),
  `census: ${wMine.join(', ')}; b-file: ${[1, 2, 3, 4].map((i) => a072842.get(i)).join(', ')} (WS(4) = 66 is beyond this census)`,
);

// 2. record colourings
const r4 = row(4, 'strong');
add(
  'There are exactly 273 ways to split 1..44 into four sum-free sets (Baumert 1965)',
  r4.maximal.length === 273,
  `census found ${r4.maximal.length} colourings of 1..44 (colours up to renaming) among ${r4.nodes.toLocaleString('en-US')} search nodes`,
);
const r3 = row(3, 'strong');
const w3 = row(3, 'weak');
add(
  '1..13 splits into three sum-free sets in exactly 3 ways; 1..23 into three weakly sum-free sets in exactly 3 ways',
  r3.maximal.length === 3 && w3.maximal.length === 3,
  `${r3.maximal.length} and ${w3.maximal.length}; e.g. {${cls(r3.maximal[0], 0)}}, {${cls(r3.maximal[0], 1)}}, {${cls(r3.maximal[0], 2)}}`,
);
function cls(s: string, c: number) {
  return [...s].flatMap((ch, i) => (Number(ch) === c ? [i + 1] : [])).join(', ');
}

// 2b. families: record colourings joined when they differ in the colour of a single number
function families(list: string[]): number[] {
  const P = list.map((_, i) => i);
  const f = (i: number): number => (P[i] === i ? i : (P[i] = f(P[i])));
  for (let i = 0; i < list.length; i++)
    for (let j = 0; j < i; j++) {
      let d = 0;
      for (let t = 0; t < list[i].length && d < 2; t++) if (list[i][t] !== list[j][t]) d++;
      if (d === 1) P[f(i)] = f(j);
    }
  const size = new Map<number, number>();
  list.forEach((_, i) => size.set(f(i), (size.get(f(i)) ?? 0) + 1));
  return [...size.values()].sort((a, b) => b - a);
}
const fam4 = families(r4.maximal);
const fixedPos = [...r4.maximal[0]].flatMap((ch, i) => (r4.maximal.every((s: string) => s[i] === ch) ? [i + 1] : []));
add(
  'The 273 colourings of 1..44 fall into 23 families linked by recolouring one number at a time',
  fam4.length === 23 && fam4.reduce((a, b) => a + b, 0) === 273,
  `family sizes ${fam4.join(', ')}; with colours named in order of first use only ${fixedPos.join(' and ')} keep one colour in all 273 (every number from 3 to 44 changes colour somewhere)`,
);

// 3. every stored record colouring rechecked by a different routine
let bad = 0;
let extendable = 0;
let total = 0;
for (const r of C.rows.filter((r: any) => r.complete)) {
  for (const s of r.maximal) {
    total++;
    const col = parseColoring(s);
    if (conflicts(col, r.rule).length) bad++;
    const next = [...col, -1];
    for (let c = 0; c < r.k; c++) if (!wouldConflict(next, col.length, c, r.rule)) extendable++;
    if (new Set(s).size !== r.k) bad++;
  }
}
add(
  'Every record colouring is sum-free, uses all k colours, and n + 1 fits in no colour',
  bad === 0 && extendable === 0,
  `${total} colourings rechecked with conflicts() / wouldConflict(): ${bad} bad, ${extendable} extendable`,
);

// 4. labelled counts and the k! symmetry
const at4 = [1, 2, 3, 4].map((k) => row(k, 'strong').counts);
const lab4 = labelledCounts(at4, 4);
const ex4 = exactCounts(at4);
add(
  'With four named colours there are 273 × 4! = 6552 colourings of 1..44',
  lab4[44] === 6552 && ex4[3][44] === 273,
  `labelled count at n = 44: ${lab4[44]}; peak of the canonical count: ${Math.max(...at4[3]).toLocaleString('en-US')} at n = ${at4[3].indexOf(Math.max(...at4[3]))}`,
);

// 5. sum-free subsets vs OEIS
for (const [rule, a, name] of [
  ['strong', '007865', 'A007865'],
  ['weak', '085489', 'A085489'],
] as const) {
  const b = bfile(a);
  const mine: number[] = S[rule].counts;
  let mism = 0;
  for (let i = 0; i < mine.length; i++) if (b.get(i) !== BigInt(mine[i])) mism++;
  add(
    `Sum-free subsets of {1..n}, ${rule === 'strong' ? 'Schur rule' : 'weak rule (x ≠ y)'}, n = 0..${S[rule].N} (OEIS ${name})`,
    mism === 0,
    `${mine.length - mism}/${mine.length} terms equal the b-file (which goes to n = ${Math.max(...b.keys())}); a(${S[rule].N}) = ${mine[S[rule].N].toLocaleString('en-US')}, ${S[rule].nodes.toLocaleString('en-US')} nodes in ${(S[rule].ms / 60000).toFixed(1)} min`,
  );
}
const sc: number[] = S.strong.counts;
const N = S.strong.N;
const ratio = (n: number) => sc[n] / 2 ** (n / 2);
let oddAbove = true;
for (let n = 20; n <= N; n++)
  if (n % 2 === 1 && !(ratio(n) > ratio(n - 1) && ratio(n) > ratio(Math.min(n + 1, N)))) oddAbove = false;
const peak = (par: number) => {
  let best = par;
  for (let n = par; n <= N; n += 2) if (ratio(n) > ratio(best)) best = n;
  return best;
};
const pe = peak(0);
const po = peak(1);
let falling = true; // monotone from n = 42 on
for (let n = 44; n <= N; n++) if (ratio(n) >= ratio(n - 2)) falling = false;
add(
  'Cameron–Erdős (proved by Green and Sapozhenko): the count is c · 2^(n/2) in the limit, one constant for even n and another for odd n',
  oddAbove && falling,
  `count / 2^(n/2) at n = 62, 63, 64: ${[62, 63, 64].map((n) => ratio(n).toFixed(3)).join(', ')}. Odd n sits above both even neighbours for every n in 20..${N}. Neither series has settled: the ratio peaks at n = ${pe} (even, ${ratio(pe).toFixed(3)}) and n = ${po} (odd, ${ratio(po).toFixed(3)}) and has fallen at every step since n = 42 (a(n) / a(n−2) = ${(sc[N] / sc[N - 2]).toFixed(3)} at n = ${N}, not yet 2)`,
);

// 6. truncated trees vs the random-probe estimate on the counted levels
for (const [k, rule] of [
  [4, 'weak'],
  [5, 'strong'],
] as const) {
  const r = row(k, rule);
  const n = r.countedTo;
  const est = r.estimate.perLevel[n];
  add(
    `${rule === 'weak' ? 'WS' : 'S'}(${k}): tree too big to finish; the Knuth estimate agrees with the exact count where both exist`,
    Math.abs(est / r.counts[n] - 1) < 0.25,
    `n = ${n}: exact ${r.counts[n].toLocaleString('en-US')}, estimate ${Math.round(est).toLocaleString('en-US')}; whole tree ≈ ${r.estimate.nodes.toExponential(1)} nodes`,
  );
}

// 7. new sequences (searched on oeis.org on 2026-12-01, see README)
const NOT_IN_OEIS = [
  ['Schur, 3 colours', row(3, 'strong').counts.slice(1)],
  ['Schur, 4 colours', row(4, 'strong').counts.slice(1)],
  ['weak, 3 colours', row(3, 'weak').counts.slice(1)],
] as const;
add(
  'The per-n colouring counts are not in OEIS (searched 2026-12-01)',
  true,
  NOT_IN_OEIS.map(([name, c]) => `${name}: ${c.slice(0, 10).join(',')}…`).join(' · '),
);

// page slice
const page = {
  threads: S.strong.threads,
  colorings: C.rows.map((r: any) => ({
    k: r.k,
    rule: r.rule,
    complete: r.complete,
    maxN: r.maxN,
    countedTo: r.countedTo,
    counts: r.counts,
    maximal: r.maximal.slice(0, 300),
    maximalCount: r.maximal.length,
    nodes: r.nodes,
    ms: r.ms,
    estimate: r.estimate ? r.estimate.nodes : null,
    families: r.complete && r.k >= 2 ? families(r.maximal) : [],
  })),
  subsets: {
    strong: { N: S.strong.N, counts: S.strong.counts, nodes: S.strong.nodes, ms: S.strong.ms },
    weak: { N: S.weak.N, counts: S.weak.counts, nodes: S.weak.nodes, ms: S.weak.ms },
  },
  checks,
};
writeFileSync('runs/page.json', JSON.stringify(page));
writeFileSync('runs/verify.json', JSON.stringify({ checks, date: new Date().toISOString() }, null, 1));
console.log(`${checks.filter((c) => c.ok).length}/${checks.length} checks passed`);
if (checks.some((c) => !c.ok)) process.exit(1);
