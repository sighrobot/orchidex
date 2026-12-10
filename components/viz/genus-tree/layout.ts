import type { Graph } from './graph';

// A genus tree's generations: one band per generation, each in an order
// that sets every orchid near its parents and children.
//
// A node's generation is its longest path up to an orchid with no parent in
// the genus: species (and natural hybrids without one) are generation 0.
// Within a band, orchids are ordered so each sits near its parents and
// children (a few barycentre sweeps).

export type Orientation = 'vertical' | 'horizontal';

const SWEEPS = 6;

// Longest path from a root, by Kahn's algorithm. Nodes on a cycle in a
// pedigree (bad data) are placed one below their deepest placed parent.
export function generationsOf(g: Graph): Int32Array {
  const gen = new Int32Array(g.n);
  const waiting = new Int32Array(g.n);
  for (let i = 0; i < g.n; i++)
    waiting[i] = g.parentStart[i + 1] - g.parentStart[i];
  const queue: number[] = [];
  for (let i = 0; i < g.n; i++) if (!waiting[i]) queue.push(i);
  const done = new Uint8Array(g.n);
  for (let q = 0; q < queue.length; q++) {
    const v = queue[q];
    done[v] = 1;
    for (let k = g.childStart[v]; k < g.childStart[v + 1]; k++) {
      const c = g.edgeChild[g.childList[k]];
      if (gen[v] + 1 > gen[c]) gen[c] = gen[v] + 1;
      if (--waiting[c] === 0) queue.push(c);
    }
  }
  if (queue.length < g.n) {
    for (let i = 0; i < g.n; i++) {
      if (done[i]) continue;
      let d = 0;
      for (let k = g.parentStart[i]; k < g.parentStart[i + 1]; k++) {
        const p = g.edgeParent[g.parentList[k]];
        if (done[p]) d = Math.max(d, gen[p] + 1);
      }
      gen[i] = d;
    }
  }
  return gen;
}

// The order of each band, nearest neighbours together. Independent of the
// orientation, so it's worked out once per graph.
export function orderBands(g: Graph): number[][] {
  return orderWithin(g, generationsOf(g));
}

// Bands by `bandOf` (0 up), each in an order that sets every node near its
// parents and children, by name where that doesn't decide. Any banding
// works, a graph with cycles too: links may skip bands or stay within one.
export function orderWithin(g: Graph, bandOf: ArrayLike<number>): number[][] {
  let count = 0;
  for (let i = 0; i < g.n; i++) count = Math.max(count, bandOf[i] + 1);
  const bands: number[][] = Array.from({ length: count }, () => []);
  const lower = g.epithets.map((e) => e.toLowerCase());
  const alpha = Array.from({ length: g.n }, (_, i) => i).sort((a, b) =>
    lower[a] < lower[b] ? -1 : lower[a] > lower[b] ? 1 : 0,
  );
  for (const i of alpha) bands[bandOf[i]].push(i);

  // Each node's place within its band, 0 to 1, so bands of different sizes
  // can be compared.
  const rank = new Float64Array(g.n);
  const key = new Float64Array(g.n);
  const rerank = (band: number[]) => {
    const d = Math.max(1, band.length - 1);
    band.forEach((i, k) => (rank[i] = band.length > 1 ? k / d : 0.5));
  };
  bands.forEach(rerank);

  const reorder = (
    band: number[],
    start: Int32Array,
    list: Int32Array,
    other: Int32Array,
  ) => {
    for (const i of band) {
      const deg = start[i + 1] - start[i];
      if (!deg) {
        key[i] = rank[i];
        continue;
      }
      let s = 0;
      for (let k = start[i]; k < start[i + 1]; k++) s += rank[other[list[k]]];
      key[i] = s / deg;
    }
    band.sort((a, b) => key[a] - key[b] || (lower[a] < lower[b] ? -1 : 1));
    rerank(band);
  };

  const up = (b: number[]) =>
    reorder(b, g.parentStart, g.parentList, g.edgeParent);
  const down = (b: number[]) =>
    reorder(b, g.childStart, g.childList, g.edgeChild);
  for (let s = 0; s < SWEEPS; s++) {
    for (let b = 1; b < count; b++) up(bands[b]);
    for (let b = count - 2; b >= 0; b--) down(bands[b]);
  }
  // End on a downward sweep, so hybrids follow their parents.
  for (let b = 1; b < count; b++) up(bands[b]);
  return bands;
}
