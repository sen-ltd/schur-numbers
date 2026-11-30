# Schur numbers

Paint the numbers 1, 2, …, n with k colours so that **no colour contains x + y = z**. With the classic rule x = y
counts too, so 1 and 2 can never share a colour (1 + 1 = 2). In 1916 Issai Schur proved that for every k this
breaks down once n is large enough; the last n that still works is the **Schur number** S(k):

| k | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| S(k) | 1 | 4 | 13 | 44 | 160 | ? (≥ 537) |

S(4) = 44 was settled by computer in 1965 (Baumert); S(5) = 160 by Heule in 2017 with a SAT proof of 2 petabytes.
The **weak** rule only forbids x + y = z with x ≠ y, and goes further: WS(k) = 2, 8, 23, 66.

This repo puts the problem in the browser and recounts the small end **exhaustively**:

- **puzzle**: pick a colour, click numbers. Monochromatic triples light up in red and are listed (`3 + 5 = 8`).
  **Hint** and **Solver** run a backtracking search in a Web Worker that completes *your* colouring (or proves
  that nothing can), **Show a record colouring** loads one of the colourings of length S(k);
- a **census** of every sum-free colouring of 1..n for every n, with up to four colours (Schur rule) and up to
  three (weak rule): it rediscovers S(1..4) and WS(1..3) as the place where the count drops to zero, and finds all
  **273 colourings of 1..44** with four colours;
- a **worker-thread count of the sum-free subsets** of {1..n} up to n = 64 for both rules, rechecking OEIS
  A007865 and A085489 (1.16 × 10¹¹ search nodes for the Schur rule);
- **checks** against OEIS b-files and the literature (`tools/verify.mts`, shown on the page).

![screenshot](assets/screenshot.png)

## The search

Numbers get colours in order 1, 2, 3, …. Colour c is legal for m iff no two numbers already in c add up to m.
Instead of looking for such a pair, every colour keeps a counter per number: `forb[c][z]` is the number of pairs
in colour c that sum to z. Putting m into c adds one to `forb[c][x + m]` for every x already in c (and to
`forb[c][2m]` for the Schur rule), so testing a colour is one array read and a step costs O(size of the colour):

```ts
for (let c = 0; c < Math.min(used + 1, k); c++) {
  if (forb[c * M + m]) continue;          // some pair in c sums to m
  add(m, c, +1);                          // forb[c][x + m]++ for x in c, (forb[c][2m]++)
  rec(m + 1, c === used ? used + 1 : used);
  add(m, c, -1);
}
```

**Renaming colours.** A colouring and its k! renamings are the same answer, so colours are numbered in order of
first use: m may only take an existing colour or the *next* new one. That divides the tree by k! exactly, and every
count below is "up to renaming".

Every node of this tree is a sum-free colouring of 1..m, so the census gets the count for **every n at once**: the
number of nodes at depth n. The tree simply ends at depth S(k).

| | largest n | colourings of that n | search nodes | time |
|---|---:|---:|---:|---:|
| S(2) | 4 | 1 | 6 | 0 s |
| S(3) | 13 | 3 | 327 | 0 s |
| S(4) | 44 | **273** | 220,859,322 | 90 s |
| WS(2) | 8 | 1 | 27 | 0 s |
| WS(3) | 23 | 3 | 20,706 | 0 s |
| WS(4) | (66) | — | ≈ 1.2 × 10¹² (estimate) | counted to n = 24 |
| S(5) | (160) | — | ≈ 10²³ (estimate) | counted to n = 18 |

For the two trees that are too big the census counts the first levels exactly and estimates the whole tree with
Knuth's random-probe method (follow a random path, weight it by the product of the branching factors). The estimate
lands within 0.2 % of the exact count on the deepest exactly counted level, so ≈ 10²³ for S(5) is believable — and
explains why it needed SAT and symmetry arguments rather than backtracking.

### What the counts look like

The number of four-colourings (up to renaming) of 1..n climbs to **23,451,523 at n = 27** and then falls to
**273 at n = 44** and 0 at n = 45:

```
n:  1 2 3 4  5  6   7   8    9   10   11    12    13 …    27 …     41     42     43  44
    1 1 3 6 19 54 181 426 1395 2964 8326 18539 48987 … 23451523 … 74484 65901 61538 273
```

Searching these counts (and the three-colour and weak ones, and their labelled versions) on oeis.org on
2026-12-01 found nothing; they are in `runs/colorings.json`.

**Families.** Join two of the 273 record colourings of 1..44 when they differ in the colour of a single number.
They fall into **23 families** of sizes 26, 24, 24, 20, 16, 12 (×7), 10, 9, 8 (×5), 6, 6, 4, 4. With colours named
in order of first use only 1 and 2 have the same colour in all 273 — every number from 3 to 44 changes colour
somewhere. For three colours the record is much more rigid: the 3 colourings of 1..13 differ only in the colour of 7:

```
A = {1, 4, 10, 13}   B = {2, 3, 11, 12}   C = {5, 6, 8, 9}     7 can go in A, B or C
```

## Sum-free subsets

One colour alone: how many subsets of {1..n} are sum-free? Cameron and Erdős conjectured, and Green and
Sapozhenko proved (2004), that the count is about c · 2^(n/2), with one constant for even n and another for odd n.

`tools/subsets.mts` counts them exactly. A set S and its forbidden set F (all sums inside S) are 64-bit masks kept
in two 32-bit halves, so the hot loop never touches BigInt; deciding m means leaving it out, or, if m ∉ F, putting
it in and OR-ing S shifted by m into F. The last level is counted without recursing.

**Splitting the work.** The first version split the tree at depth 26 and stalled on one thread: the state
"nothing chosen among 1..26" leaves every number above 32 free (any subset of {33..64} is sum-free), so that one
unit held most of the tree. The tree is now split until each state has at most 30 free numbers, the biggest units
go first, and small ones are packed together — 135,272 states for the Schur rule.

| rule | n | a(n) | search nodes | time (11 threads) | OEIS |
|---|---:|---:|---:|---:|---|
| Schur | 0..64 | a(64) = 43,297,822,681 | 115,861,262,359 | 9.7 min | A007865: 65/65 equal |
| weak | 0..64 | a(64) = 97,904,090,620 | 250,946,230,872 | 20.5 min | A085489: 65/65 equal |

The ratio a(n) / 2^(n/2) is not close to its limit yet. Odd n sits above both even neighbours for every n from 20
to 64, but the ratio peaks around n = 36–39 (13.5 even, 14.5 odd) and has fallen at every step since n = 42
(10.08 at n = 64; a(n)/a(n−2) = 1.94, not yet 2).

## Checks

`node tools/verify.mts` prints and the page shows:

- S(1..4) = 1, 4, 13, 44 and WS(1..3) = 2, 8, 23 against the OEIS b-files of A045652, A030126 and A072842;
- 273 colourings of 1..44 (Baumert 1965) and 3 + 3 record colourings for three colours;
- every stored record colouring rechecked by a different routine: sum-free, uses all k colours, n + 1 fits nowhere;
- labelled counts: 273 × 4! = 6552 colourings of 1..44 with four named colours;
- sum-free subsets for both rules against A007865 and A085489;
- the Knuth estimate against the exact count on the truncated trees.

`npm test` (17 tests) compares the census with brute force over all k^n colourings for small n, rebuilds the
labelled counts from the canonical ones, checks that splitting the tree on prefixes loses nothing, runs the solver
on S(3) (found / proved impossible), on fixed numbers and on 1..44, and checks the subset counter against brute
force and across the 32-bit boundary.

## Run it

```sh
npm install
npm run dev        # the page
npm test
npm run census     # colourings, ~15 min on one core (most of it is the truncated WS(4) tree)
npm run subsets    # sum-free subsets to n = 64, ~30 min on 11 threads
npm run verify     # checks + runs/page.json
```

## Files

- `src/schur.ts` — checking, the colouring census, the solver, the subset counter
- `src/main.ts`, `src/solver.worker.ts`, `index.html`, `src/style.css` — the page
- `tools/census.mts`, `tools/subsets.mts`, `tools/verify.mts` — census, worker-thread count, checks
- `runs/` — results (`colorings.json`, `subsets.json`, `verify.json`, `page.json`)
- `ref/` — OEIS b-files (CC BY-SA 4.0)

## License

MIT © 2026 SEN LLC

<!-- sen-publish:links -->
## Links

- 🌐 Demo: https://sen.ltd/portfolio/schur-numbers/
- 📝 記事: https://qiita.com/sen-ltd/items/703e907627ead6e8b40b
<!-- /sen-publish:links -->
