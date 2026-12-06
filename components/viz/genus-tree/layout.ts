import type { GenusTreeEdge, GenusTreeNode } from 'lib/fetchers/genusTree';

// A genus tree's layout: one band per generation, top to bottom, each band
// wrapped into rows so the whole fits a screen's shape. A plain layered
// layout puts every primary hybrid of a genus on one line hundreds of nodes
// wide; wrapping keeps the generations in order and the picture readable.
//
// A node's generation is its longest path up to an orchid with no parent in
// the genus: species (and natural hybrids without one) are generation 0.
// Within a band, orchids are ordered so each sits near its parents and
// children (a few barycentre sweeps), then laid out left to right, row by row.

export const NODE_WIDTH = 120;
export const NODE_HEIGHT = 30;
const COL_GAP = 12;
const ROW_GAP = 14;
// Space between generations, for the links to run through.
const BAND_GAP = 140;
const SWEEPS = 6;

export type Band = { generation: number; count: number; y: number };

export type TreeLayout = {
  positions: Map<string, { x: number; y: number }>;
  bands: Band[];
  width: number;
};

export function generationsOf(
  nodes: GenusTreeNode[],
  edges: GenusTreeEdge[],
): Map<string, number> {
  const parents = new Map<string, string[]>();
  for (const [p, c] of edges) {
    if (!parents.has(c)) parents.set(c, []);
    parents.get(c)!.push(p);
  }
  const gen = new Map<string, number>();
  const onPath = new Set<string>();
  const visit = (id: string): number => {
    if (gen.has(id)) return gen.get(id)!;
    if (onPath.has(id)) return 0; // a cycle in the pedigree: cut it here
    onPath.add(id);
    let g = 0;
    for (const p of parents.get(id) ?? []) g = Math.max(g, visit(p) + 1);
    onPath.delete(id);
    gen.set(id, g);
    return g;
  };
  for (const [id] of nodes) visit(id);
  return gen;
}

export function layOut(
  nodes: GenusTreeNode[],
  edges: GenusTreeEdge[],
  aspect: number,
): TreeLayout {
  const gen = generationsOf(nodes, edges);
  const bandCount = Math.max(0, ...Array.from(gen.values())) + 1;
  const bands: string[][] = Array.from({ length: bandCount }, () => []);
  // Start from alphabetical order: species first by epithet.
  const epithet = new Map(nodes.map(([id, e]) => [id, e.toLowerCase()]));
  for (const [id] of [...nodes].sort(([, a], [, b]) => a.localeCompare(b))) {
    bands[gen.get(id)!].push(id);
  }

  const parents = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  for (const [p, c] of edges) {
    if (!parents.has(c)) parents.set(c, []);
    parents.get(c)!.push(p);
    if (!children.has(p)) children.set(p, []);
    children.get(p)!.push(c);
  }

  // Each node's place within its band, 0 to 1, so bands of different sizes
  // can be compared.
  const rank = new Map<string, number>();
  const rerank = (band: string[]) =>
    band.forEach((id, i) => rank.set(id, band.length > 1 ? i / (band.length - 1) : 0.5));
  bands.forEach(rerank);

  const reorder = (band: string[], neighbours: Map<string, string[]>) => {
    const key = new Map<string, number>();
    for (const id of band) {
      const ns = neighbours.get(id) ?? [];
      key.set(
        id,
        ns.length
          ? ns.reduce((s, n) => s + rank.get(n)!, 0) / ns.length
          : rank.get(id)!,
      );
    }
    band.sort(
      (a, b) =>
        key.get(a)! - key.get(b)! || epithet.get(a)!.localeCompare(epithet.get(b)!),
    );
    rerank(band);
  };

  for (let s = 0; s < SWEEPS; s++) {
    for (let g = 1; g < bandCount; g++) reorder(bands[g], parents);
    for (let g = bandCount - 2; g >= 0; g--) reorder(bands[g], children);
  }
  // End on a downward sweep, so hybrids follow their parents.
  for (let g = 1; g < bandCount; g++) reorder(bands[g], parents);

  // The number of columns whose overall shape is closest to `aspect`.
  const cellW = NODE_WIDTH + COL_GAP;
  const cellH = NODE_HEIGHT + ROW_GAP;
  const widest = Math.max(1, ...bands.map((b) => b.length));
  let cols = widest;
  let best = Infinity;
  for (let c = 4; c <= widest; c++) {
    const rows = bands.reduce((r, b) => r + Math.ceil(b.length / c), 0);
    const h = rows * cellH + (bandCount - 1) * BAND_GAP;
    const off = Math.abs(Math.log((c * cellW) / h / aspect));
    if (off < best) {
      best = off;
      cols = c;
    }
  }

  const positions = new Map<string, { x: number; y: number }>();
  const out: Band[] = [];
  let y = 0;
  bands.forEach((band, g) => {
    out.push({ generation: g, count: band.length, y });
    const rows = Math.ceil(band.length / cols);
    band.forEach((id, i) => {
      const row = Math.floor(i / cols);
      // Centre a band's last, short row.
      const inRow = row === rows - 1 ? band.length - row * cols : cols;
      const offset = ((cols - inRow) * cellW) / 2;
      positions.set(id, {
        x: offset + (i % cols) * cellW + NODE_WIDTH / 2,
        y: y + row * cellH + NODE_HEIGHT / 2,
      });
    });
    y += rows * cellH + BAND_GAP;
  });

  return { positions, bands: out, width: cols * cellW };
}
