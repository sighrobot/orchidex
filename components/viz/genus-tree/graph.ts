import type {
  GenusTreeEdge,
  GenusTreeForeign,
  GenusTreeNode,
} from 'lib/genusTree';
import type { Kind } from 'lib/types';

// A genus tree in arrays indexed by node, for the layout and the canvas:
// nodes 0..n-1, edges 0..m-1 (parent → child), and each node's parents and
// children in compressed rows (`parentStart[i]` to `parentStart[i + 1]` in
// `parentList`, and likewise for children).

export const KINDS: Kind[] = [
  'species',
  'natural',
  'primary',
  'complex',
  'hybrid',
];

export type Graph = {
  n: number;
  m: number;
  ids: string[];
  epithets: string[];
  kinds: Uint8Array; // index into KINDS
  years: (number | null)[];
  // Why a hybrid is short of a parent in the genus (SEED_OUTSIDE etc.).
  flags: Uint8Array;
  // Each orchid's genus, as its place in `genera`.
  genusOf: Uint8Array;
  // The genera drawn: one, or a pair and the genera of their crosses.
  genera: string[];
  // Parents from other genera, by child: [seed, genus, epithet].
  foreign: Map<number, [boolean, string, string][]>;
  edgeParent: Int32Array;
  edgeChild: Int32Array;
  edgeSeed: Uint8Array; // 1 seed, 0 pollen
  parentStart: Int32Array;
  parentList: Int32Array; // edge indices
  childStart: Int32Array;
  childList: Int32Array; // edge indices
  indexOf: Map<string, number>;
};

export function buildGraph(
  nodes: GenusTreeNode[],
  edges: GenusTreeEdge[],
  foreignParents: GenusTreeForeign[] = [],
  genera: string[] = [],
): Graph {
  // Orchids with no link to another in the genus are left out: they'd sit
  // alone, joined to nothing. The rest are numbered afresh.
  const linked = edges.filter(
    ([p, c]) =>
      p !== c && p >= 0 && c >= 0 && p < nodes.length && c < nodes.length,
  );
  const renumber = new Int32Array(nodes.length).fill(-1);
  for (const [p, c] of linked) renumber[p] = renumber[c] = 0;
  const keptNodes: GenusTreeNode[] = [];
  nodes.forEach((node, i) => {
    if (renumber[i] < 0) return;
    renumber[i] = keptNodes.length;
    keptNodes.push(node);
  });
  nodes = keptNodes;
  const kept = linked.map(
    ([p, c, seed]) => [renumber[p], renumber[c], seed] as GenusTreeEdge,
  );
  foreignParents = foreignParents
    .filter(([c]) => renumber[c] >= 0)
    .map(([c, ...rest]) => [renumber[c], ...rest] as GenusTreeForeign);

  const n = nodes.length;
  const indexOf = new Map<string, number>();
  nodes.forEach(([id], i) => indexOf.set(id, i));

  const m = kept.length;
  const edgeParent = new Int32Array(m);
  const edgeChild = new Int32Array(m);
  const edgeSeed = new Uint8Array(m);
  kept.forEach(([p, c, seed], e) => {
    edgeParent[e] = p;
    edgeChild[e] = c;
    edgeSeed[e] = seed ? 1 : 0;
  });

  const foreign = new Map<number, [boolean, string, string][]>();
  for (const [c, seed, genus, epithet] of foreignParents) {
    if (!foreign.has(c)) foreign.set(c, []);
    foreign.get(c)!.push([!!seed, genus, epithet]);
  }

  const rows = (key: Int32Array) => {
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

  return {
    n,
    m,
    ids: nodes.map(([id]) => id),
    epithets: nodes.map(([, e]) => e),
    kinds: Uint8Array.from(nodes, ([, , k]) => Math.max(0, KINDS.indexOf(k))),
    years: nodes.map(([, , , y]) => y),
    flags: Uint8Array.from(nodes, ([, , , , f]) => f ?? 0),
    genusOf: Uint8Array.from(nodes, ([, , , , , gi]) => Math.max(0, gi ?? 0)),
    genera,
    foreign,
    edgeParent,
    edgeChild,
    edgeSeed,
    parentStart: parents.start,
    parentList: parents.list,
    childStart: children.start,
    childList: children.list,
    indexOf,
  };
}

// Every node above `i` (ancestors) or below it (descendants), and the edges
// between them, as flags.
export function lineage(g: Graph, i: number) {
  const nodes = new Uint8Array(g.n);
  const edges = new Uint8Array(g.m);
  let ancestors = 0;
  let descendants = 0;
  nodes[i] = 1;

  const walk = (
    start: Int32Array,
    list: Int32Array,
    next: Int32Array,
  ): number => {
    let count = 0;
    const stack = [i];
    const seen = new Uint8Array(g.n);
    seen[i] = 1;
    while (stack.length) {
      const v = stack.pop()!;
      for (let k = start[v]; k < start[v + 1]; k++) {
        const e = list[k];
        edges[e] = 1;
        const w = next[e];
        if (!seen[w]) {
          seen[w] = 1;
          nodes[w] = 1;
          count++;
          stack.push(w);
        }
      }
    }
    return count;
  };

  ancestors = walk(g.parentStart, g.parentList, g.edgeParent);
  descendants = walk(g.childStart, g.childList, g.edgeChild);
  return { nodes, edges, ancestors, descendants };
}

export type Lineage = ReturnType<typeof lineage>;
