import './style.css';
import { conflicts, classesOf, parseColoring, SCHUR, WEAK_SCHUR, type Rule } from './schur.ts';
import PJ from '../runs/page.json';

type CRow = {
  k: number;
  rule: Rule;
  complete: boolean;
  maxN: number | null;
  countedTo: number;
  counts: number[];
  maximal: string[];
  maximalCount: number;
  nodes: number;
  ms: number;
  estimate: number | null;
  families: number[];
};
type SRow = { N: number; counts: number[]; nodes: number; ms: number };
type Check = { claim: string; result: string; ok: boolean };
const P = PJ as unknown as {
  threads: number;
  colorings: CRow[];
  subsets: { strong: SRow; weak: SRow };
  checks: Check[];
};

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => n.toLocaleString('en-US');
const COLORS = ['var(--c0)', 'var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)'];
const TAGS = ['A', 'B', 'C', 'D', 'E'];
const NAMES = ['blue', 'orange', 'green', 'yellow', 'pink'];

// ---------------------------------------------------------------- state
let k = 3;
let rule: Rule = 'strong';
let n = 13;
let col: number[] = new Array(n + 1).fill(-1);
let paint = 0;
let highlight = -1;
let solving = false;

const limitOf = (kk: number, r: Rule) => (r === 'strong' ? SCHUR[kk - 1] : WEAK_SCHUR[kk - 1]);

function setN(m: number) {
  const next = new Array(m + 1).fill(-1);
  for (let v = 1; v <= Math.min(m, n); v++) next[v] = col[v];
  n = m;
  col = next;
  ($('selN') as HTMLSelectElement).value = String(n);
}

// ---------------------------------------------------------------- puzzle
function renderPalette() {
  const parts: string[] = [];
  for (let c = 0; c < k; c++)
    parts.push(
      `<span class="swatch"><button data-c="${c}" class="${paint === c ? 'on' : ''}" style="background:${COLORS[c]};color:#fff;border-color:transparent">${TAGS[c]} · ${NAMES[c]}</button></span>`,
    );
  parts.push(`<span class="swatch"><button data-c="-1" class="${paint === -1 ? 'on' : ''}">eraser</button></span>`);
  parts.push(`<span class="dim small">keys 1–${k} pick a colour, 0 erases</span>`);
  $('palette').innerHTML = parts.join('');
  $('palette')
    .querySelectorAll<HTMLButtonElement>('button')
    .forEach((b) =>
      b.addEventListener('click', () => {
        paint = Number(b.dataset.c);
        renderPalette();
      }),
    );
}

function render() {
  const bad = conflicts(col, rule);
  const badSet = new Set<number>();
  for (const t of bad) t.forEach((v) => badSet.add(v));
  const tiles: string[] = [];
  for (let v = 1; v <= n; v++) {
    const c = col[v];
    const cls = ['tile', c >= 0 ? 'col' : '', badSet.has(v) ? 'bad' : '', v === highlight ? 'hl' : ''].join(' ');
    const style = c >= 0 ? `style="background:${COLORS[c]}"` : '';
    tiles.push(
      `<div class="${cls}" data-v="${v}" ${style} title="${v}${c >= 0 ? ' — colour ' + TAGS[c] : ''}">${v}${c >= 0 ? `<span class="tag">${TAGS[c]}</span>` : ''}</div>`,
    );
  }
  $('board').innerHTML = tiles.join('');

  const filled = col.slice(1).filter((c) => c >= 0).length;
  const lim = limitOf(k, rule);
  const ruleName = rule === 'strong' ? 'S' : 'WS';
  let msg: string;
  if (bad.length)
    msg = `<b class="ng">${bad.length} monochromatic triple${bad.length > 1 ? 's' : ''}</b> · ${filled}/${n} coloured`;
  else if (filled === n)
    msg =
      n === lim
        ? `<b class="ok">Sum-free with ${k} colours — and ${n} = ${ruleName}(${k}) is the record: 1 … ${n + 1} is impossible.</b>`
        : n < lim
          ? `<b class="ok">Sum-free!</b> ${ruleName}(${k}) = ${lim}, so you can go further — press n + 1.`
          : `<b class="ok">Sum-free beyond ${ruleName}(${k}) = ${lim}?</b> That would be news.`;
  else
    msg = `${filled}/${n} coloured, no triple yet${n > lim ? ` · but ${ruleName}(${k}) = ${lim}, so 1 … ${n} cannot be finished — ask the solver for the proof` : ''}`;
  $('status').innerHTML = msg;

  $('triples').innerHTML = bad.length
    ? bad
        .slice(0, 40)
        .map(([x, y, z]) => `<span class="trip" title="all ${TAGS[col[x]]}">${x} + ${y} = ${z}</span>`)
        .join('') + (bad.length > 40 ? ` <span class="dim">… ${bad.length - 40} more</span>` : '')
    : '';
  $('classes').innerHTML = classesOf(col, k)
    .map(
      (s, c) =>
        `<div class="cls"><span class="dotc" style="background:${COLORS[c]}"></span>${TAGS[c]} = {${s.join(', ')}}</div>`,
    )
    .join('');
}

function paintAt(v: number) {
  col[v] = col[v] === paint ? -1 : paint;
  highlight = -1;
  $('solve').textContent = '';
  render();
}

$('board').addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('.tile');
  if (t) paintAt(Number(t.dataset.v));
});
document.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'SELECT') return;
  const d = Number(e.key);
  if (e.key === '0' || e.key === 'e') paint = -1;
  else if (d >= 1 && d <= k) paint = d - 1;
  else return;
  renderPalette();
});

// ---------------------------------------------------------------- solver (Web Worker)
const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
let reqId = 0;
type SolveMsg = { id: number; status: 'found' | 'none' | 'budget'; col: number[] | null; nodes: number; ms: number };
function runSolver(): Promise<SolveMsg> {
  const id = ++reqId;
  solving = true;
  document.body.classList.add('busy');
  for (const b of ['btnSolve', 'btnHint']) ($(b) as HTMLButtonElement).disabled = true;
  $('solve').textContent = 'searching…';
  return new Promise((resolve) => {
    const on = (e: MessageEvent<SolveMsg>) => {
      if (e.data.id !== id) return;
      worker.removeEventListener('message', on);
      solving = false;
      document.body.classList.remove('busy');
      for (const b of ['btnSolve', 'btnHint']) ($(b) as HTMLButtonElement).disabled = false;
      resolve(e.data);
    };
    worker.addEventListener('message', on);
    worker.postMessage({ id, col: col.slice(), k, rule });
  });
}
function describe(r: SolveMsg) {
  const t = `${fmt(r.nodes)} nodes, ${(r.ms / 1000).toFixed(2)} s`;
  if (r.status === 'none')
    return `<b class="ng">No way to finish this.</b> The search tried every possibility (${t}) — ${conflicts(col, rule).length ? 'remove the red triples first' : 'some of your colours have to change'}.`;
  if (r.status === 'budget') return `<b>Gave up</b> after ${t} without an answer.`;
  return '';
}
$('btnSolve').addEventListener('click', async () => {
  if (solving) return;
  const r = await runSolver();
  if (r.status === 'found') {
    col = r.col!;
    highlight = -1;
    render();
    $('solve').innerHTML = `<b class="ok">Completed</b> keeping your colours (${fmt(r.nodes)} nodes, ${(r.ms / 1000).toFixed(2)} s).`;
  } else $('solve').innerHTML = describe(r);
});
$('btnHint').addEventListener('click', async () => {
  if (solving) return;
  const r = await runSolver();
  if (r.status === 'found') {
    const v = col.findIndex((c, i) => i > 0 && c < 0);
    if (v < 0) {
      $('solve').innerHTML = 'Already complete.';
      return;
    }
    col[v] = r.col![v];
    highlight = v;
    render();
    $('solve').innerHTML = `Hint: <b>${v}</b> can be ${TAGS[col[v]]} in a colouring that keeps all your choices.`;
  } else $('solve').innerHTML = describe(r);
});
$('btnClear').addEventListener('click', () => {
  col = new Array(n + 1).fill(-1);
  highlight = -1;
  $('solve').textContent = '';
  render();
});
$('btnMore').addEventListener('click', () => {
  if (n >= 80) return;
  setN(n + 1);
  render();
});
$('btnRecord').addEventListener('click', () => {
  const row = P.colorings.find((r) => r.k === k && r.rule === rule && r.complete);
  if (!row || !row.maximal.length) {
    $('solve').innerHTML = `No record colouring stored for ${k} colours with the ${rule} rule (${rule === 'strong' ? 'S' : 'WS'}(${k}) = ${limitOf(k, rule)} is beyond the exhaustive census).`;
    return;
  }
  const i = Math.floor(Math.random() * row.maximal.length);
  setN(row.maxN!);
  col = parseColoring(row.maximal[i]);
  highlight = -1;
  render();
  $('solve').innerHTML = `Record colouring ${i + 1} of ${fmt(row.maximalCount)} (all of length ${row.maxN}, colours up to renaming).`;
});

function setupSelects() {
  const sk = $('selK') as HTMLSelectElement;
  sk.innerHTML = [2, 3, 4, 5].map((v) => `<option value="${v}">${v}</option>`).join('');
  sk.value = String(k);
  sk.addEventListener('change', () => {
    k = Number(sk.value);
    col = col.map((c) => (c >= k ? -1 : c));
    if (paint >= k) paint = 0;
    const lim = limitOf(k, rule);
    if (lim <= 80) setN(lim);
    renderPalette();
    render();
  });
  const sr = $('selRule') as HTMLSelectElement;
  sr.addEventListener('change', () => {
    rule = sr.value as Rule;
    const lim = limitOf(k, rule);
    if (lim <= 80) setN(lim);
    render();
  });
  const sn = $('selN') as HTMLSelectElement;
  sn.innerHTML = Array.from({ length: 80 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  sn.value = String(n);
  sn.addEventListener('change', () => {
    setN(Number(sn.value));
    render();
  });
}

// ---------------------------------------------------------------- line chart (log scale, hover)
type Series = { name: string; color: string; values: number[]; dash?: boolean };
const tip = document.createElement('div');
tip.className = 'tip';
document.body.appendChild(tip);

function lineChart(el: HTMLElement, series: Series[], opts: { log: boolean; yLabel: string; fmtY: (v: number) => string }) {
  const W = 640;
  const H = 260;
  const L = 46;
  const R = 120;
  const T = 10;
  const B = 28;
  const maxX = Math.max(...series.map((s) => s.values.length - 1));
  const ys = series.flatMap((s) => s.values.filter((v) => v > 0)).map((v) => (opts.log ? Math.log10(v) : v));
  const y0 = opts.log ? 0 : Math.floor(Math.min(...ys));
  const y1 = Math.ceil(Math.max(...ys));
  const X = (x: number) => L + (x / maxX) * (W - L - R);
  const Y = (v: number) => T + (1 - ((opts.log ? Math.log10(v) : v) - y0) / (y1 - y0)) * (H - T - B);
  const p: string[] = [];
  for (let t = y0; t <= y1; t += opts.log ? 1 : Math.max(1, Math.round((y1 - y0) / 5))) {
    const yy = T + (1 - (t - y0) / (y1 - y0)) * (H - T - B);
    p.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/>`);
    p.push(`<text class="ax" x="${L - 6}" y="${yy + 4}" text-anchor="end">${opts.log ? (t === 0 ? '1' : `10${sup(t)}`) : t}</text>`);
  }
  for (let x = 0; x <= maxX; x += maxX > 40 ? 10 : 5)
    p.push(`<text class="ax" x="${X(x)}" y="${H - 8}" text-anchor="middle">${x}</text>`);
  p.push(`<text class="ax" x="${W - R}" y="${H - 8}" text-anchor="start" dx="8">n</text>`);
  const ends: { x: number; y: number; s: Series }[] = [];
  for (const s of series) {
    const pts = s.values.map((v, x) => (v > 0 ? `${X(x).toFixed(1)},${Y(v).toFixed(1)}` : null)).filter(Boolean);
    p.push(`<polyline class="ln" stroke="${s.color}" ${s.dash ? 'stroke-dasharray="5 4"' : ''} points="${pts.join(' ')}"/>`);
    let lastX = s.values.length - 1;
    while (lastX > 0 && !(s.values[lastX] > 0)) lastX--;
    ends.push({ x: X(lastX), y: Y(s.values[lastX]), s });
    p.push(`<circle cx="${X(lastX)}" cy="${Y(s.values[lastX])}" r="4" fill="${s.color}" stroke="var(--panel)" stroke-width="2"/>`);
  }
  // direct labels next to each line's last point, nudged apart when two end close together
  for (const e of ends) e.y = Math.min(e.y, H - B - 6);
  ends.sort((a, b) => b.y - a.y);
  for (let i = 1; i < ends.length; i++)
    for (let j = 0; j < i; j++)
      if (Math.abs(ends[i].x - ends[j].x) < 110 && ends[j].y - ends[i].y < 13) ends[i].y = ends[j].y - 13;
  for (const e of ends) p.push(`<text class="lbl" x="${e.x + 8}" y="${e.y + 4}">${e.s.name}</text>`);
  p.push(`<line class="cross" id="${el.id}-x" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>`);
  p.push(`<rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/>`);
  el.innerHTML =
    `<div class="legend">${series.map((s) => `<span><span class="dotc" style="background:${s.color}"></span>${s.name}</span>`).join('')}</div>` +
    `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${opts.yLabel}">${p.join('')}</svg>`;
  const svg = el.querySelector('svg')!;
  const cross = svg.querySelector<SVGLineElement>('.cross')!;
  const hit = svg.querySelector('.hit')!;
  hit.addEventListener('mousemove', (ev) => {
    const me = ev as MouseEvent;
    const r = svg.getBoundingClientRect();
    const sx = ((me.clientX - r.left) / r.width) * W;
    const x = Math.max(0, Math.min(maxX, Math.round(((sx - L) / (W - L - R)) * maxX)));
    cross.setAttribute('x1', String(X(x)));
    cross.setAttribute('x2', String(X(x)));
    cross.setAttribute('visibility', 'visible');
    const lines = series
      .filter((s) => s.values[x] > 0)
      .map((s) => `<span class="dotc" style="background:${s.color}"></span>${s.name}: <b>${opts.fmtY(s.values[x])}</b>`);
    tip.innerHTML = `<div>n = ${x}</div>${lines.join('<br>') || '<span class="dim">—</span>'}`;
    tip.style.display = 'block';
    tip.style.left = me.clientX + 14 + 'px';
    tip.style.top = me.clientY + 14 + 'px';
  });
  hit.addEventListener('mouseleave', () => {
    tip.style.display = 'none';
    cross.setAttribute('visibility', 'hidden');
  });
}
function sup(t: number) {
  return String(t)
    .split('')
    .map((d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)])
    .join('');
}

// ---------------------------------------------------------------- census panels
function renderCounts() {
  const pick = (kk: number, r: Rule) => P.colorings.find((x) => x.k === kk && x.rule === r)!;
  const defs: [number, Rule, string, number][] = [
    [3, 'strong', 'Schur, 3 colours', 0],
    [4, 'strong', 'Schur, 4 colours', 1],
    [2, 'weak', 'weak, 2 colours', 2],
    [3, 'weak', 'weak, 3 colours', 3],
    [4, 'weak', 'weak, 4 (to n = 24)', 4],
  ];
  const series: Series[] = defs.map(([kk, r, name, ci]) => ({
    name,
    color: COLORS[ci],
    values: pick(kk, r).counts,
    dash: !pick(kk, r).complete,
  }));
  lineChart($('countChart'), series, { log: true, yLabel: 'colourings of 1..n', fmtY: fmt });
  const rows = P.colorings
    .filter((r) => r.k >= 2)
    .map(
      (r) =>
        `<details><summary>${r.rule === 'strong' ? 'Schur' : 'weak'}, ${r.k} colours — ${r.complete ? `to n = ${r.maxN}` : `n ≤ ${r.countedTo} (tree too big)`}</summary><div class="mono scroll">${r.counts
          .map((v, i) => `${i}: ${fmt(v)}`)
          .join('<br>')}</div></details>`,
    );
  $('countTab').innerHTML =
    `<p class="dim">Each line counts the colourings of 1 … <i>n</i> with at most <i>k</i> sum-free colours, colours numbered in order of first use (so one colouring stands for all k! renamings). A line ends where no colouring is left: that is the Schur number.</p>` +
    rows.join('');
}

function renderCensus() {
  const tr = P.colorings
    .filter((r) => r.k >= 2)
    .map((r) => {
      const name = r.rule === 'strong' ? 'S' : 'WS';
      const lim = limitOf(r.k, r.rule);
      return `<tr><td>${name}(${r.k})</td><td class="num">${r.complete ? `<b>${r.maxN}</b>` : `<span class="dim">${lim}</span>`}</td><td class="num">${r.complete ? fmt(r.maximalCount) : '—'}</td><td class="num">${r.complete ? fmt(r.nodes) : `≈ ${r.estimate!.toExponential(1).replace(/e\+(\d+)/, (_, e) => '×10' + sup(Number(e)))}`}</td><td class="num">${(r.ms / 1000).toFixed(1)} s</td></tr>`;
    })
    .join('');
  $('censusTab').innerHTML =
    `<table><tr><th></th><th>largest n</th><th>record colourings</th><th>search nodes</th><th>time</th></tr>${tr}</table>` +
    `<p class="small dim">“Record colourings” are the colourings of the largest <i>n</i>, up to renaming the colours. The ${fmt(P.colorings.find((r) => r.k === 4 && r.rule === 'strong')!.maximalCount)} record colourings of 1 … 44 fall into ${P.colorings.find((r) => r.k === 4 && r.rule === 'strong')!.families.length} families: inside a family you can walk from one to another by recolouring one number at a time. Grey rows are known values beyond this census: WS(4) = 66 and S(5) = 160; their node counts are Knuth random-probe estimates of the whole tree, which is why they need cleverer methods (S(5) needed SAT).</p>`;
}

function renderSubsets() {
  const s = P.subsets.strong;
  const w = P.subsets.weak;
  const even: number[] = [];
  const odd: number[] = [];
  for (let i = 0; i <= s.N; i++) {
    const r = s.counts[i] / 2 ** (i / 2);
    even.push(i % 2 === 0 ? r : NaN);
    odd.push(i % 2 === 1 ? r : NaN);
  }
  const html: string[] = [];
  html.push(
    `<p class="small dim">Counting every sum-free subset of {1 … n} up to n = ${s.N} (Schur rule, ${fmt(s.nodes)} search nodes) and n = ${w.N} (weak rule, ${fmt(w.nodes)}) on ${P.threads} worker threads. Cameron and Erdős conjectured, and Green and Sapozhenko proved, that the count is about c · 2<sup>n/2</sup> with one constant for even n and another for odd n:</p>`,
  );
  html.push('<div id="ratioChart"></div>');
  const rows: string[] = [];
  for (let i = 0; i <= Math.max(s.N, w.N); i++)
    rows.push(
      `<tr><td class="num">${i}</td><td class="num">${s.counts[i] !== undefined ? fmt(s.counts[i]) : ''}</td><td class="num">${s.counts[i] !== undefined ? (s.counts[i] / 2 ** (i / 2)).toFixed(3) : ''}</td><td class="num">${w.counts[i] !== undefined ? fmt(w.counts[i]) : ''}</td></tr>`,
    );
  html.push(
    `<details><summary>all counts</summary><div class="scroll"><table><tr><th>n</th><th>Schur (A007865)</th><th>÷ 2<sup>n/2</sup></th><th>weak (A085489)</th></tr>${rows.join('')}</table></div></details>`,
  );
  $('subsets').innerHTML = html.join('');
  const strip = (a: number[]) => a.map((v) => (Number.isNaN(v) ? 0 : v));
  lineChart(
    $('ratioChart'),
    [
      { name: 'even n', color: COLORS[0], values: strip(even).map((v, i) => (i < 6 ? 0 : v)) },
      { name: 'odd n', color: COLORS[1], values: strip(odd).map((v, i) => (i < 6 ? 0 : v)) },
    ],
    { log: false, yLabel: 'count / 2^(n/2)', fmtY: (v) => v.toFixed(3) },
  );
}

function renderChecks() {
  $('checks').innerHTML = P.checks
    .map((c) => `<div class="chk-row"><b class="${c.ok ? 'ok' : 'ng'}">${c.ok ? '✓' : '✗'}</b> ${c.claim}<br><span class="dim">${c.result}</span></div>`)
    .join('');
}

setupSelects();
renderPalette();
render();
renderCounts();
renderCensus();
renderSubsets();
renderChecks();
if (location.hash === '#solved') {
  k = 4;
  ($('selK') as HTMLSelectElement).value = '4';
  renderPalette();
  $('btnRecord').click();
}
