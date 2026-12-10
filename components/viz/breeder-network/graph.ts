import type {
  BreederLink,
  BreederNetworkData,
  BreederNode,
} from 'lib/breederNetwork';

import type { Graph, Lineage } from '../genus-tree/graph';
import { orderWithin } from '../genus-tree/layout';

// The breeder network as the genus tree's Graph, so its canvas draws it:
// a node per breeder, a link from a breeder to each breeder who used their
// plants (one for use as seed parent, one as pollen parent, as there were
// crosses of each). A link's crosses are counted in `links`.

// How widely a breeder's plants were used: by how many other breeders,
// in the whole register. The bands, most used first: the core of each
// disc, or the top plate.
export const REACH = [
  { min: 101, label: 'Used by over 100' },
  { min: 11, label: 'Used by 11–100' },
  { min: 3, label: 'Used by 3–10' },
  { min: 1, label: 'Used by 1–2' },
  { min: 0, label: 'Used by none' },
];

const reachOf = (usedBy: number) => REACH.findIndex((r) => usedBy >= r.min);

// The fewest crosses a link may stand for to be drawn: the choices.
export const MIN_CROSSES = [1, 2, 5, 10, 25];

// Uint8: genera past this share one place, which only the slices by genus
// read, as one more slice.
const MAX_GENUS = 255;

export type Network = {
  graph: Graph;
  bands: number[][];
  // Each node's breeder, by place in the data's `people`.
  personOf: Int32Array;
  // Each node's REACH band.
  reach: Uint8Array;
  // How many breeders used each node's plants, and whose plants they used,
  // over the links drawn.
  usedBy: Int32Array;
  used: Int32Array;
  // Pairs of breeders linked.
  pairs: number;
};

// The links between breeders who share at least `min` crosses, and the
// breeders in them. How widely a breeder was used counts every link.
export function buildNetwork(
  data: BreederNetworkData | undefined,
  min: number,
): Network {
  const people: BreederNode[] = data?.people ?? [];
  const links: BreederLink[] = data?.links ?? [];

  const usedByAll = new Int32Array(people.length);
  for (const [src] of links) usedByAll[src]++;

  const kept = links.filter(([, , seed, pollen]) => seed + pollen >= min);
  const nodeOf = new Int32Array(people.length).fill(-1);
  for (const [src, dst] of kept) nodeOf[src] = nodeOf[dst] = 0;
  const personOf: number[] = [];
  people.forEach((_, p) => {
    if (nodeOf[p] < 0) return;
    nodeOf[p] = personOf.length;
    personOf.push(p);
  });
  const n = personOf.length;
  const of = (k: number) => people[personOf[k]];

  // Up to two links a pair: seed, then pollen.
  const edgeParent: number[] = [];
  const edgeChild: number[] = [];
  const edgeSeed: number[] = [];
  const usedBy = new Int32Array(n);
  const used = new Int32Array(n);
  for (const [src, dst, seed, pollen] of kept) {
    const a = nodeOf[src];
    const b = nodeOf[dst];
    usedBy[a]++;
    used[b]++;
    for (const [count, isSeed] of [
      [seed, 1],
      [pollen, 0],
    ]) {
      if (!count) continue;
      edgeParent.push(a);
      edgeChild.push(b);
      edgeSeed.push(isSeed);
    }
  }
  const m = edgeParent.length;

  const rows = (key: number[]) => {
    const start = new Int32Array(n + 1);
    for (let e = 0; e < m; e++) start[key[e] + 1]++;
    for (let i = 0; i < n; i++) start[i + 1] += start[i];
    const fill = start.slice(0, n);
    const list = new Int32Array(m);
    for (let e = 0; e < m; e++) list[fill[key[e]]++] = e;
    return { start, list };
  };
  const parents = rows(edgeChild);
  const children = rows(edgeParent);

  const names = personOf.map((p) => people[p][0]);
  const graph: Graph = {
    n,
    m,
    ids: names,
    epithets: names,
    names,
    // Drawn as hybrids are: upright names, one colour until coloured.
    kinds: new Uint8Array(n).fill(3),
    years: Array.from({ length: n }, (_, k) => of(k)[1]),
    when: Float64Array.from({ length: n }, (_, k) =>
      of(k)[1] === null ? NaN : of(k)[1]! + 0.5,
    ),
    flags: new Uint8Array(n),
    genusOf: Uint8Array.from({ length: n }, (_, k) =>
      Math.min(MAX_GENUS, of(k)[5]),
    ),
    genera: data?.genera ?? [],
    mixed: false,
    registrantOf: new Int32Array(n).fill(-1),
    originatorOf: new Int32Array(n).fill(-1),
    people: [],
    edgeParent: Int32Array.from(edgeParent),
    edgeChild: Int32Array.from(edgeChild),
    edgeSeed: Uint8Array.from(edgeSeed),
    parentStart: parents.start,
    parentList: parents.list,
    childStart: children.start,
    childList: children.list,
    indexOf: new Map(names.map((name, k) => [name, k])),
  };

  const reach = Uint8Array.from(personOf, (p) => reachOf(usedByAll[p]));
  return {
    graph,
    bands: orderWithin(graph, reach),
    personOf: Int32Array.from(personOf),
    reach,
    usedBy,
    used,
    pairs: kept.length,
  };
}

// A breeder and the breeders next to them, lit like a lineage: whose plants
// they used (`ancestors`) and who used theirs (`descendants`), and the
// links between them and those.
export function neighbours(g: Graph, i: number): Lineage {
  const nodes = new Uint8Array(g.n);
  const edges = new Uint8Array(g.m);
  nodes[i] = 1;
  const count = (start: Int32Array, list: Int32Array, end: Int32Array) => {
    const seen = new Set<number>();
    for (let k = start[i]; k < start[i + 1]; k++) {
      const e = list[k];
      edges[e] = 1;
      nodes[end[e]] = 1;
      seen.add(end[e]);
    }
    return seen.size;
  };
  return {
    nodes,
    edges,
    ancestors: count(g.parentStart, g.parentList, g.edgeParent),
    descendants: count(g.childStart, g.childList, g.edgeChild),
  };
}

export type Partner = { node: number; seed: number; pollen: number };

// Whose plants a breeder used (`from`), or who used theirs (`by`), with
// the crosses of each, most first: among the links drawn.
export function partners(
  net: Network,
  data: BreederNetworkData,
  i: number,
  min: number,
  side: 'from' | 'by',
): Partner[] {
  const me = net.personOf[i];
  const out: Partner[] = [];
  for (const [src, dst, seed, pollen] of data.links) {
    if (seed + pollen < min) continue;
    const other = side === 'from' ? (dst === me ? src : -1) : src === me ? dst : -1;
    if (other < 0) continue;
    const node = net.graph.indexOf.get(data.people[other][0]);
    if (node !== undefined) out.push({ node, seed, pollen });
  }
  return out.sort(
    (a, b) => b.seed + b.pollen - (a.seed + a.pollen) || a.node - b.node,
  );
}
