import { queryOrThrow } from 'lib/storage/pg';
import { capitalize } from 'lib/utils';

import type { Kind } from 'lib/types';

// One orchid in a genus tree: [id, epithet, kind, intergeneric, year
// registered or null].
export type GenusTreeNode = [string, string, Kind, boolean, number | null];

// A parent link: [parent id, child id, role].
export type GenusTreeEdge = [string, string, 'seed' | 'pollen'];

export type GenusTreeData = {
  // Capitalized, as registered.
  genus: string;
  // The genus's hybrids (RHS records of kind primary, complex or hybrid).
  hybrids: number;
  // Hybrids whose seed parent and pollen parent are both resolved nodes in
  // the genus.
  complete: number;
  // Hybrids with a parent from another genus.
  outside: number;
  // Hybrids missing a resolved seed parent or pollen parent.
  unresolved: number;
  // The graph, only when every hybrid is complete: each orchid in the genus
  // once, with every parent link between two of them. Species and natural
  // hybrids appear only if something in the genus descends from them.
  nodes: GenusTreeNode[];
  edges: GenusTreeEdge[];
};

// Each hybrid's parent links, flagged by whether the parent is in the genus.
const PARENT_LINKS = `
  g AS MATERIALIZED (
    SELECT id, source, kind FROM core.node WHERE genus = $1
  ),
  hy AS (
    SELECT id FROM g
    WHERE source = 'rhs' AND kind IN ('primary', 'complex', 'hybrid')
  ),
  pe AS MATERIALIZED (
    SELECT e.parent_id, e.child_id, e.role, p.genus = $1 AS inside
    FROM g
    JOIN core.edge e ON e.child_id = g.id
    JOIN core.node p ON p.id = e.parent_id
  )`;

const STATS_SQL = `
  WITH ${PARENT_LINKS},
  per AS (
    SELECT hy.id,
      bool_or(pe.role = 'seed') AND bool_or(pe.role = 'pollen') AS resolved,
      coalesce(bool_or(NOT pe.inside), false) AS outside
    FROM hy LEFT JOIN pe ON pe.child_id = hy.id
    GROUP BY hy.id
  )
  SELECT count(*)::int AS hybrids,
    count(*) FILTER (WHERE resolved AND NOT outside)::int AS complete,
    count(*) FILTER (WHERE outside)::int AS outside,
    count(*) FILTER (WHERE resolved IS NOT TRUE)::int AS unresolved
  FROM per`;

// Every link with both ends in the genus, and every orchid on one of them
// (or a hybrid of the genus, though a complete genus has none off them).
const GRAPH_SQL = `
  WITH ${PARENT_LINKS},
  ed AS (
    SELECT parent_id, child_id, role FROM pe
    WHERE inside AND parent_id <> child_id
  ),
  ids AS (
    SELECT id FROM hy UNION SELECT parent_id FROM ed UNION SELECT child_id FROM ed
  )
  SELECT
    (SELECT coalesce(json_agg(json_build_array(
      n.id, n.epithet, n.kind, n.is_intergeneric,
      extract(year FROM n.registered_on)::int
    ) ORDER BY n.id), '[]') FROM ids JOIN core.node n USING (id)) AS nodes,
    (SELECT coalesce(json_agg(json_build_array(parent_id, child_id, role)
      ORDER BY child_id, role), '[]') FROM ed) AS edges`;

export async function fetchGenusTree(rawGenus: string): Promise<GenusTreeData> {
  const genus = capitalize(rawGenus.trim().toLowerCase());
  const [stats] = (await queryOrThrow(STATS_SQL, [genus])) as unknown as {
    hybrids: number;
    complete: number;
    outside: number;
    unresolved: number;
  }[];

  const isComplete = stats.hybrids > 0 && stats.complete === stats.hybrids;
  const [graph] = isComplete
    ? ((await queryOrThrow(GRAPH_SQL, [genus])) as unknown as {
        nodes: GenusTreeNode[];
        edges: GenusTreeEdge[];
      }[])
    : [{ nodes: [], edges: [] }];

  return { genus, ...stats, ...graph };
}

// Genera whose every hybrid is complete, most hybrids first: the ones the
// genus tree can draw.
const COMPLETE_GENERA_SQL = `
  SELECT c.genus AS g, count(DISTINCT c.id)::int AS c
  FROM core.node c
  LEFT JOIN core.edge e ON e.child_id = c.id
  LEFT JOIN core.node p ON p.id = e.parent_id
  WHERE c.source = 'rhs' AND c.kind IN ('primary', 'complex', 'hybrid')
    AND c.genus <> 'na'
  GROUP BY c.genus
  HAVING bool_and(p.genus IS NOT DISTINCT FROM c.genus)
    AND count(*) FILTER (WHERE e.role = 'seed') = count(DISTINCT c.id)
    AND count(*) FILTER (WHERE e.role = 'pollen') = count(DISTINCT c.id)
  ORDER BY 2 DESC, 1
  LIMIT $1`;

export async function fetchCompleteGenera(
  limit: number,
): Promise<{ genus: string; hybrids: number }[]> {
  const rows = (await queryOrThrow(COMPLETE_GENERA_SQL, [
    limit,
  ])) as unknown as { g: string; c: number }[];
  return rows.map((r) => ({ genus: r.g, hybrids: Number(r.c) }));
}
