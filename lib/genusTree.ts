import type { Kind } from 'lib/types';

// The genus tree's data, as /api/genus-tree serves it: shared by the
// server, which gathers it, and the chart, which draws it.

// Why a hybrid's tree is short of a parent, as bits.
export const SEED_OUTSIDE = 1; // seed parent from another genus
export const POLLEN_OUTSIDE = 2;
export const SEED_UNKNOWN = 4; // no resolved seed parent
export const POLLEN_UNKNOWN = 8;

// One orchid in a genus tree: [id, epithet, kind, year registered or null,
// flags as above, its genus's place in `genera` (0 if left out)].
export type GenusTreeNode = [
  string,
  string,
  Kind,
  number | null,
  number,
  number?,
];

// A parent link between two orchids of the genus, by their place in
// `nodes`: [parent, child, 1 if seed parent else 0].
export type GenusTreeEdge = [number, number, 0 | 1];

// A parent from another genus: [child's place in `nodes`, 1 if seed parent
// else 0, the parent's genus, its epithet].
export type GenusTreeForeign = [number, 0 | 1, string, string];

export type GenusTreeStats = {
  // Capitalized, as registered.
  genus: string;
  // The genus's hybrids (RHS records of kind primary, complex or hybrid).
  hybrids: number;
  // Hybrids whose seed parent and pollen parent are both in the genus.
  complete: number;
  // Hybrids with a parent from another genus.
  outside: number;
  // Hybrids missing a resolved seed parent or pollen parent.
  unresolved: number;
};

export type GenusTreeData = GenusTreeStats & {
  // Every hybrid of the genus, and every orchid of the genus it descends
  // from, once; with every parent link between two of them. Links to
  // parents in other genera are listed apart, in `foreign`.
  nodes: GenusTreeNode[];
  edges: GenusTreeEdge[];
  foreign: GenusTreeForeign[];
  // The genera drawn: the genus; with a second, it, then the genera of
  // the crosses between them. Older responses leave it out.
  genera?: string[];
};
