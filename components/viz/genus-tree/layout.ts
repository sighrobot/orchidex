import type { Graph } from './graph';

// A genus tree's layout: one band per generation, each wrapped into lines so
// the whole fits the screen's shape. A plain layered layout puts every
// primary hybrid of a genus on one line hundreds of nodes long; wrapping
// keeps the generations in order and the picture readable.
//
//   vertical    generations run top to bottom; a band fills rows
//   horizontal  generations run left to right; a band fills columns
//
// A node's generation is its longest path up to an orchid with no parent in
// the genus: species (and natural hybrids without one) are generation 0.
// Within a band, orchids are ordered so each sits near its parents and
// children (a few barycentre sweeps), then laid out line by line.

export type Orientation = 'vertical' | 'horizontal';

export const NODE_WIDTH = 120;
export const NODE_HEIGHT = 30;
const COL_GAP = 12;
const ROW_GAP = 14;
const CELL_W = NODE_WIDTH + COL_GAP;
const CELL_H = NODE_HEIGHT + ROW_GAP;
// Space between generations, for the links to run through.
const BAND_GAP = { vertical: 160, horizontal: 220 };
const SWEEPS = 6;

export type Band = {
  generation: number;
  count: number;
  // The band's box, in layout coordinates.
  x0: number;
  y0: number;
  x1: number;
  y1: number;
};

export type TreeLayout = {
  orientation: Orientation;
  // Each node's centre.
  x: Float32Array;
  y: Float32Array;
  bands: Band[];
  width: number;
  height: number;
};

// Longest path from a root, by Kahn's algorithm. Nodes on a cycle in a
// pedigree (bad data) are placed one below their deepest placed parent.
export function generationsOf(g: Graph): Int32Array {
  const gen = new Int32Array(g.n);
  const waiting = new Int32Array(g.n);
  for (let i = 0; i < g.n; i++) waiting[i] = g.parentStart[i + 1] - g.parentStart[i];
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
  const gen = generationsOf(g);
  let count = 0;
  for (let i = 0; i < g.n; i++) count = Math.max(count, gen[i] + 1);
  const bands: number[][] = Array.from({ length: count }, () => []);
  const lower = g.epithets.map((e) => e.toLowerCase());
  const alpha = Array.from({ length: g.n }, (_, i) => i).sort((a, b) =>
    lower[a] < lower[b] ? -1 : lower[a] > lower[b] ? 1 : 0,
  );
  for (const i of alpha) bands[gen[i]].push(i);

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

// Places the ordered bands for `orientation`, choosing how many nodes go on
// a line so the whole is closest to `aspect` (width / height).
export function layOut(
  g: Graph,
  bands: number[][],
  orientation: Orientation,
  aspect: number,
): TreeLayout {
  const vertical = orientation === 'vertical';
  // Along a line, and from one line to the next.
  const along = vertical ? CELL_W : CELL_H;
  const across = vertical ? CELL_H : CELL_W;
  const gap = BAND_GAP[orientation];
  const widest = Math.max(1, ...bands.map((b) => b.length));

  const shapeOf = (perLine: number) => {
    let lines = 0;
    for (const b of bands) lines += Math.ceil(b.length / perLine);
    const span = perLine * along;
    const depth = lines * across + Math.max(0, bands.length - 1) * gap;
    return vertical ? span / depth : depth / span;
  };
  // The aspect falls as lines lengthen (vertical) or rises (horizontal):
  // search the whole range in steps, then refine near the best.
  let perLine = widest;
  let best = Infinity;
  const consider = (p: number) => {
    const off = Math.abs(Math.log(shapeOf(p) / aspect));
    if (off < best) {
      best = off;
      perLine = p;
    }
  };
  const step = Math.max(1, Math.floor(widest / 400));
  for (let p = 1; p <= widest; p += step) consider(p);
  for (let p = Math.max(1, perLine - step); p <= Math.min(widest, perLine + step); p++)
    consider(p);

  const x = new Float32Array(g.n);
  const y = new Float32Array(g.n);
  const out: Band[] = [];
  const span = perLine * along;
  let depth = 0;
  bands.forEach((band, generation) => {
    const lines = Math.ceil(band.length / perLine);
    band.forEach((i, k) => {
      const line = Math.floor(k / perLine);
      // Centre a band's last, short line.
      const onLine = line === lines - 1 ? band.length - line * perLine : perLine;
      const a = ((perLine - onLine) * along) / 2 + (k % perLine) * along + along / 2;
      const d = depth + line * across + across / 2;
      if (vertical) {
        x[i] = a;
        y[i] = d;
      } else {
        x[i] = d;
        y[i] = a;
      }
    });
    const d1 = depth + lines * across;
    out.push(
      vertical
        ? { generation, count: band.length, x0: 0, y0: depth, x1: span, y1: d1 }
        : { generation, count: band.length, x0: depth, y0: 0, x1: d1, y1: span },
    );
    depth = d1 + gap;
  });
  depth -= gap;

  return {
    orientation,
    x,
    y,
    bands: out,
    width: vertical ? span : depth,
    height: vertical ? depth : span,
  };
}
