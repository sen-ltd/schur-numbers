import { solve, type Rule } from './schur.ts';

self.onmessage = (e: MessageEvent<{ id: number; col: number[]; k: number; rule: Rule }>) => {
  const { id, col, k, rule } = e.data;
  const t0 = performance.now();
  const r = solve(col, k, rule, 60_000_000);
  (self as unknown as Worker).postMessage({ id, ...r, ms: performance.now() - t0 });
};
