import type { Kind } from 'lib/types';

// The genus tree's data, as /api/genus-tree serves it: shared by the
// server, which gathers it, and the chart, which draws it.

// Why a hybrid is short of a parent in its genus, as bits: for the stats.
// In the tree, parents from other genera are drawn, so only UNKNOWN is set.
export const SEED_OUTSIDE = 1; // seed parent from another genus
export const POLLEN_OUTSIDE = 2;
export const SEED_UNKNOWN = 4; // no resolved seed parent
export const POLLEN_UNKNOWN = 8;

// One orchid in a genus tree: [id, epithet, kind, year registered or null,
// flags as above, its genus's place in `genera`, its registrant's and its
// originator's places in `people` (-1 for none), the day of the year
// it was registered, 1 to 366, or null, and for a WCVP species or natural
// hybrid when its name was published, as WCVP gives it ('(1892)',
// '(1988 publ. 1989)'), or null, and 1 if it's intergeneric, else 0].
export type GenusTreeNode = [
  string,
  string,
  Kind,
  number | null,
  number,
  number,
  number,
  number,
  (number | null)?,
  (string | null)?,
  (0 | 1)?,
];

// A parent link between two orchids in the tree, by their place in
// `nodes`: [parent, child, 1 if seed parent else 0].
export type GenusTreeEdge = [number, number, 0 | 1];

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
  // Every hybrid of the genus, and every orchid it descends from, in the
  // genus or not, once; with every parent link between two of them.
  nodes: GenusTreeNode[];
  edges: GenusTreeEdge[];
  // The genera of those orchids: the genus, then the rest, most orchids
  // first.
  genera: string[];
  // Registrants and originators, by name.
  people: string[];
};
