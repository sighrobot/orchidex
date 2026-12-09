import { queryOrThrow } from 'lib/storage/pg';
import { Grex } from 'lib/types';

import { GREX_COLUMNS, GREX_JOINS, WCVP_DETAILS } from './core';

// These throw on a database error rather than returning nothing, so a cached
// page keeps its last good copy instead of caching a 404.

// Ids arrive straight from URLs, so they're passed as a query parameter,
// never pasted into the SQL.
const toIds = (ids: string) =>
  ids
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

// By node id, or by an RHS record id: an RHS species now belongs to its WCVP
// taxon (K…), so old links to the RHS record still find it.
export const queryGrexById = (id: string): Promise<Grex[]> =>
  queryOrThrow(
    `SELECT ${GREX_COLUMNS}, ${WCVP_DETAILS}
     FROM core.node n ${GREX_JOINS}
     WHERE n.id IN (
       SELECT k.node_id FROM core.names k
       WHERE k.node_id = ANY($1::text[]) OR (k.source = 'rhs' AND k.source_id = ANY($1::text[]))
     )`,
    [toIds(id)],
  );

// By name, as a URL without an id gives it. Names are compared by their
// core.name_key (case, accents, rank words and × don't matter). Where a name
// means several orchids, the one whose own name it is comes first.
export const queryGrexByName = async (
  genus: string,
  epithet: string,
): Promise<Grex | undefined> => {
  const [grex] = await queryOrThrow(
    `SELECT ${GREX_COLUMNS}, ${WCVP_DETAILS}
     FROM core.node n ${GREX_JOINS}
     WHERE n.id IN (SELECT node_id FROM core.names WHERE key = core.name_key($1, $2))
     ORDER BY (lower(n.genus) = lower($1) AND lower(n.epithet) = lower($2)) DESC, n.id
     LIMIT 1`,
    [genus, epithet],
  );
  return grex;
};

// The hybrids of two parents, either way round: one is a seed parent and the
// other a pollen parent.
export const queryGrexChild = (s: string, p: string): Promise<Grex[]> =>
  queryOrThrow(
    `SELECT ${GREX_COLUMNS}
     FROM core.node n ${GREX_JOINS}
     WHERE n.id IN (
       SELECT a.child_id
       FROM core.edge a JOIN core.edge b ON b.child_id = a.child_id
       WHERE a.role = 'seed' AND b.role = 'pollen'
         AND ((a.parent_id = $1 AND b.parent_id = $2) OR (a.parent_id = $2 AND b.parent_id = $1))
     )`,
    [s.trim(), p.trim()],
  );

// An orchid with its parents and grandparents, for its preview image. A
// parent or grandparent is { genus, epithet, kind, is_intergeneric }, with a
// parent's own `seed` and `pollen`, or null where no edge names one.
export type TreeNode = Pick<
  Grex,
  'genus' | 'epithet' | 'kind' | 'is_intergeneric'
> & {
  seed?: TreeNode | null;
  pollen?: TreeNode | null;
};
export type GrexTree = Grex & {
  seed: TreeNode | null;
  pollen: TreeNode | null;
};

const treeNode = (a: string) =>
  `jsonb_build_object('genus', ${a}.genus, 'epithet', ${a}.epithet, 'kind', ${a}.kind, 'is_intergeneric', ${a}.is_intergeneric)`;

// The parent in `role` of the row aliased `child`, as GREX_JOINS picks one;
// `more` adds its own parents.
const treeParent = (
  child: string,
  role: 'seed' | 'pollen',
  a: string,
  more = '',
) =>
  `(SELECT ${treeNode(a)}${more}
    FROM core.edge e_${a} JOIN core.node ${a} ON ${a}.id = e_${a}.parent_id
    WHERE e_${a}.child_id = ${child}.id AND e_${a}.role = '${role}'
    ORDER BY ${a}.id
    LIMIT 1)`;

const withParents = (a: string) =>
  ` || jsonb_build_object('seed', ${treeParent(a, 'seed', `${a}s`)}, 'pollen', ${treeParent(a, 'pollen', `${a}p`)})`;

export const queryGrexTree = async (
  id: string,
): Promise<GrexTree | undefined> => {
  const [grex] = await queryOrThrow(
    `SELECT ${GREX_COLUMNS},
       ${treeParent('n', 'seed', 'ts', withParents('ts'))} AS seed,
       ${treeParent('n', 'pollen', 'tp', withParents('tp'))} AS pollen
     FROM core.node n ${GREX_JOINS}
     WHERE n.id = $1`,
    [id],
  );
  return grex as GrexTree | undefined;
};
