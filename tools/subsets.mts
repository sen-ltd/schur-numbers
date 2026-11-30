// Count the sum-free subsets of {1..n} for every n <= N on worker threads (both rules).
//
// The main thread splits the tree until each state has at most MAXFREE free numbers
// (src/schur.ts subsetStates), biggest first, and idle workers pull the next batch, each running
// countSubsetsFrom (two 32-bit halves of a 64-bit mask, no BigInt in the hot loop).
//
// Output: runs/subsets.json   usage: node tools/subsets.mts [Nstrong=64] [Nweak=64] [threads=11]
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { countSubsetsFrom, subsetStates, freeOf, type Rule, type SubsetState } from '../src/schur.ts';

type Task = { N: number; weak: boolean; states: SubsetState[] };

if (!isMainThread) {
  parentPort!.on('message', (t: Task) => {
    const cnt = new Float64Array(t.N + 2);
    let nodes = 0;
    for (const [m, a, b, c, d] of t.states) nodes += countSubsetsFrom(m, a, b, c, d, t.N, t.weak, cnt);
    parentPort!.postMessage({ cnt: Array.from(cnt), nodes });
  });
} else {
  const NS = Number(process.argv[2] ?? 64);
  const NW = Number(process.argv[3] ?? 64);
  const T = Number(process.argv[4] ?? 11);
  const MAXFREE = 30;
  mkdirSync('runs', { recursive: true });
  const out = 'runs/subsets.json';
  const res: Record<string, any> = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
  const workers = Array.from({ length: T }, () => new Worker(new URL(import.meta.url)));

  async function run(rule: Rule, N: number) {
    if (res[rule]?.N >= N) return console.log(`${rule}: already done to ${res[rule].N}`);
    const t0 = Date.now();
    const cnt = new Float64Array(N + 2);
    const states = subsetStates(N, rule, cnt, MAXFREE);
    // biggest units first; pack small ones together up to ~2^MAXFREE of estimated work
    states.sort((a, b) => freeOf(b, N) - freeOf(a, N));
    const tasks: Task[] = [];
    let cur: SubsetState[] = [];
    let w = 0;
    for (const st of states) {
      cur.push(st);
      w += 2 ** freeOf(st, N);
      if (w >= 2 ** MAXFREE) {
        tasks.push({ N, weak: rule === 'weak', states: cur });
        cur = [];
        w = 0;
      }
    }
    if (cur.length) tasks.push({ N, weak: rule === 'weak', states: cur });
    console.log(`  ${rule}: ${states.length} states in ${tasks.length} tasks`);
    let next = 0;
    let done = 0;
    let nodes = 0;
    await new Promise<void>((resolve) => {
      for (const w of workers) {
        const feed = () => {
          if (next < tasks.length) w.postMessage(tasks[next++]);
        };
        w.removeAllListeners('message');
        w.on('message', (d: { cnt: number[]; nodes: number }) => {
          d.cnt.forEach((v, i) => (cnt[i] += v));
          nodes += d.nodes;
          done++;
          if (done % Math.max(1, Math.floor(tasks.length / 20)) === 0) console.log(`  ${rule} ${done}/${tasks.length} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
          if (done === tasks.length) resolve();
          else feed();
        });
        feed();
      }
    });
    for (const v of cnt) if (!Number.isSafeInteger(v)) throw new Error('count exceeds 2^53');
    const ms = Date.now() - t0;
    res[rule] = { N, counts: Array.from(cnt.slice(0, N + 1)), nodes, ms, threads: T, maxFree: MAXFREE, tasks: tasks.length };
    writeFileSync(out, JSON.stringify(res, null, 1));
    console.log(`${rule} N=${N} a(N)=${cnt[N]} nodes=${nodes} ${(ms / 1000).toFixed(1)}s`);
  }

  await run('strong', NS);
  await run('weak', NW);
  for (const w of workers) await w.terminate();
  console.log('subsets done');
}
