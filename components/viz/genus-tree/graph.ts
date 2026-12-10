import type { GenusTreeEdge, GenusTreeNode } from 'lib/genusTree';
import type { Kind } from 'lib/types';

// A genus tree in arrays indexed by node, for the layout and the canvas:
// nodes 0..n-1, edges 0..m-1 (parent → child), and each node's parents and
// children in compressed rows (`parentStart[i]` to `parentStart[i + 1]` in
// `parentList`, and likewise for children).

// A genus counts as made of others, its dots coloured by genus and every
// name given with its genus, when at least this share of its tree is from
// other genera: a hybrid genus (Cycnodes, of Cycnoches and Mormodes) rather
// than one with a few strays (Phalaenopsis's handful of odd records).
const MIXED_SHARE = 0.1;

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
  // As shown: with the genus where it's needed (see `mixed`).
  names: string[];
  kinds: Uint8Array; // index into KINDS
  years: (number | null)[];
  // When registered, in years: the year and how far through it, or NaN.
  when: Float64Array;
  // For a WCVP species or natural hybrid, when its name was published, as
  // WCVP gives it, and the year that means.
  publishedText: (string | null)[];
  published: (number | null)[];
  // 1 for an intergeneric orchid.
  intergeneric: Uint8Array;
  // Why a hybrid is short of a parent (SEED_UNKNOWN etc.).
  flags: Uint8Array;
  // Each orchid's genus, by its place in `genera`: 0 is the tree's genus.
  genusOf: Uint8Array;
  genera: string[];
  // Whether a good share of the tree is from other genera (MIXED_SHARE).
  mixed: boolean;
  // Each orchid's registrant and originator, by place in `people`, or -1.
  registrantOf: Int32Array;
  originatorOf: Int32Array;
  people: string[];
  edgeParent: Int32Array;
  edgeChild: Int32Array;
  edgeSeed: Uint8Array; // 1 seed, 0 pollen
  parentStart: Int32Array;
  parentList: Int32Array; // edge indices
  childStart: Int32Array;
  childList: Int32Array; // edge indices
  indexOf: Map<string, number>;
};

// The year in WCVP's first_published: '(1892)' → 1892. A work that came
// out later than the year it bears, '(1988 publ. 1989)', counts from when
// it came out.
const publishedYear = (text: string | null | undefined) => {
  const m =
    text?.match(/publ\. ((?:1[5-9]|20)\d\d)/) ??
    text?.match(/(?:1[5-9]|20)\d\d/);
  return m ? Number(m[1] ?? m[0]) : null;
};

export function buildGraph(
  nodes: GenusTreeNode[],
  edges: GenusTreeEdge[],
  genera: string[] = [],
  people: string[] = [],
): Graph {
  // Orchids with no link to another in the tree are left out: they'd sit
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

  const genusOf = Uint8Array.from(nodes, ([, , , , , gi]) =>
    Math.min(255, Math.max(0, gi ?? 0)),
  );
  let others = 0;
  for (let i = 0; i < n; i++) if (genusOf[i]) others++;
  const mixed = n > 0 && others / n >= MIXED_SHARE;
  // Orchids of other genera always carry their genus; in a mixed tree, all
  // do. An unknown genus ('na') is left off.
  const names = nodes.map(([, epithet], i) => {
    const genus = genera[genusOf[i]];
    return (mixed || genusOf[i]) && genus && genus !== 'na'
      ? `${genus} ${epithet}`
      : epithet;
  });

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
    names,
    kinds: Uint8Array.from(nodes, ([, , k]) => Math.max(0, KINDS.indexOf(k))),
    years: nodes.map(([, , , y]) => y),
    when: Float64Array.from(nodes, ([, , , y, , , , , doy]) =>
      y === null
        ? NaN
        : y + (doy ? (doy - 0.5) / (y % 4 === 0 ? 366 : 365) : 0.5),
    ),
    publishedText: nodes.map((node) => node[9] || null),
    published: nodes.map((node) => publishedYear(node[9])),
    intergeneric: Uint8Array.from(nodes, (node) => (node[10] ? 1 : 0)),
    flags: Uint8Array.from(nodes, ([, , , , f]) => f ?? 0),
    genusOf,
    genera,
    mixed,
    registrantOf: Int32Array.from(nodes, (node) => node[6] ?? -1),
    originatorOf: Int32Array.from(nodes, (node) => node[7] ?? -1),
    people,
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

// Whose orchids a person highlight takes: those they registered, those
// they originated, or either.
export type PersonRole = 'registrant' | 'originator' | 'either';

const isTheirs = (g: Graph, i: number, person: number, role: PersonRole) =>
  (role !== 'originator' && g.registrantOf[i] === person) ||
  (role !== 'registrant' && g.originatorOf[i] === person);

// How many orchids each person in `g.people` has in the tree, in `role`.
export function personCounts(g: Graph, role: PersonRole) {
  const counts = new Int32Array(g.people.length);
  for (let i = 0; i < g.n; i++) {
    const r = g.registrantOf[i];
    const o = g.originatorOf[i];
    if (role !== 'originator' && r >= 0) counts[r]++;
    if (role !== 'registrant' && o >= 0 && !(role === 'either' && o === r))
      counts[o]++;
  }
  return counts;
}

// A person's orchids lit like a lineage: the orchids and the links between
// them, and with `ancestors`, everything they descend from too. `ancestors`
// in the result counts those added; `descendants` is unused (0). Also the
// orchids' years, for the person's card.
export function personLineage(
  g: Graph,
  person: number,
  role: PersonRole,
  ancestors: boolean,
) {
  const nodes = new Uint8Array(g.n);
  const edges = new Uint8Array(g.m);
  let count = 0;
  let first = Infinity;
  let last = -Infinity;
  const stack: number[] = [];
  for (let i = 0; i < g.n; i++) {
    if (!isTheirs(g, i, person, role)) continue;
    nodes[i] = 1;
    count++;
    stack.push(i);
    const y = g.years[i];
    if (y !== null) {
      first = Math.min(first, y);
      last = Math.max(last, y);
    }
  }
  let added = 0;
  if (ancestors) {
    while (stack.length) {
      const v = stack.pop()!;
      for (let k = g.parentStart[v]; k < g.parentStart[v + 1]; k++) {
        const e = g.parentList[k];
        edges[e] = 1;
        const p = g.edgeParent[e];
        if (!nodes[p]) {
          nodes[p] = 1;
          added++;
          stack.push(p);
        }
      }
    }
  } else {
    for (let e = 0; e < g.m; e++)
      if (nodes[g.edgeParent[e]] && nodes[g.edgeChild[e]]) edges[e] = 1;
  }
  return {
    nodes,
    edges,
    ancestors: added,
    descendants: 0,
    count,
    years: count && first <= last ? ([first, last] as const) : null,
  };
}
