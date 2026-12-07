import { queryOrThrow } from 'lib/storage/pg';
import { capitalize } from 'lib/utils';

import {
  POLLEN_OUTSIDE,
  POLLEN_UNKNOWN,
  SEED_OUTSIDE,
  SEED_UNKNOWN,
  type GenusTreeData,
  type GenusTreeEdge,
  type GenusTreeForeign,
  type GenusTreeNode,
  type GenusTreeStats,
} from 'lib/genusTree';

const normalize = (raw: string) => capitalize(raw.trim().toLowerCase());

// Each hybrid's parent links, flagged by whether the parent is in the
// genus, and each hybrid's flags.
const PARENT_LINKS = `
  g AS MATERIALIZED (
    SELECT id, source, kind FROM core.node WHERE genus = $1
  ),
  hy AS (
    SELECT id FROM g
    WHERE source = 'rhs' AND kind IN ('primary', 'complex', 'hybrid')
  ),
  pe AS MATERIALIZED (
    SELECT e.parent_id, e.child_id, e.role, p.genus = $1 AS inside,
      p.genus, p.epithet
    FROM g
    JOIN core.edge e ON e.child_id = g.id
    JOIN core.node p ON p.id = e.parent_id
  ),
  fl AS MATERIALIZED (
    SELECT hy.id,
      CASE WHEN bool_or(pe.role = 'seed' AND NOT pe.inside) THEN ${SEED_OUTSIDE} ELSE 0 END
      | CASE WHEN bool_or(pe.role = 'pollen' AND NOT pe.inside) THEN ${POLLEN_OUTSIDE} ELSE 0 END
      | CASE WHEN bool_or(pe.role = 'seed') THEN 0 ELSE ${SEED_UNKNOWN} END
      | CASE WHEN bool_or(pe.role = 'pollen') THEN 0 ELSE ${POLLEN_UNKNOWN} END
      AS flags
    FROM hy LEFT JOIN pe ON pe.child_id = hy.id
    GROUP BY hy.id
  )`;

const STATS = `
  count(*)::int AS hybrids,
  count(*) FILTER (WHERE flags = 0)::int AS complete,
  count(*) FILTER (WHERE flags & ${SEED_OUTSIDE | POLLEN_OUTSIDE} <> 0)::int AS outside,
  count(*) FILTER (WHERE flags & ${SEED_UNKNOWN | POLLEN_UNKNOWN} <> 0)::int AS unresolved`;

const STATS_SQL = `WITH ${PARENT_LINKS} SELECT ${STATS} FROM fl`;

// Nodes numbered in id order; links and foreign parents by those numbers.
const GRAPH_SQL = `
  WITH ${PARENT_LINKS},
  ed AS (
    SELECT parent_id, child_id, role FROM pe
    WHERE inside AND parent_id <> child_id
  ),
  ids AS (
    SELECT id FROM hy UNION SELECT parent_id FROM ed UNION SELECT child_id FROM ed
  ),
  nd AS MATERIALIZED (
    SELECT n.id, n.epithet, n.kind,
      extract(year FROM n.registered_on)::int AS y,
      coalesce(fl.flags, 0) AS flags,
      (row_number() OVER (ORDER BY n.id))::int - 1 AS ix
    FROM ids JOIN core.node n USING (id) LEFT JOIN fl USING (id)
  )
  SELECT
    (SELECT row_to_json(s) FROM (SELECT ${STATS} FROM fl) s) AS stats,
    (SELECT coalesce(json_agg(json_build_array(id, epithet, kind, y, flags)
      ORDER BY ix), '[]') FROM nd) AS nodes,
    (SELECT coalesce(json_agg(json_build_array(a.ix, b.ix,
      CASE WHEN ed.role = 'seed' THEN 1 ELSE 0 END)), '[]')
      FROM ed JOIN nd a ON a.id = ed.parent_id JOIN nd b ON b.id = ed.child_id
    ) AS edges,
    (SELECT coalesce(json_agg(json_build_array(c.ix,
      CASE WHEN pe.role = 'seed' THEN 1 ELSE 0 END, pe.genus, pe.epithet)), '[]')
      FROM pe JOIN nd c ON c.id = pe.child_id WHERE NOT pe.inside
    ) AS foreign`;

// How much of a genus's tree is in the genus: quick, for the page.
export async function fetchGenusTreeStats(
  rawGenus: string,
): Promise<GenusTreeStats> {
  const genus = normalize(rawGenus);
  const [stats] = (await queryOrThrow(STATS_SQL, [genus])) as unknown as Omit<
    GenusTreeStats,
    'genus'
  >[];
  return { genus, ...stats };
}

// The whole tree: a few megabytes for the largest genera, so it's served
// by /api/genus-tree rather than embedded in the page.
export async function fetchGenusTree(rawGenus: string): Promise<GenusTreeData> {
  const genus = normalize(rawGenus);
  const [row] = (await queryOrThrow(GRAPH_SQL, [genus])) as unknown as {
    stats: Omit<GenusTreeStats, 'genus'>;
    nodes: GenusTreeNode[];
    edges: GenusTreeEdge[];
    foreign: GenusTreeForeign[];
  }[];
  return {
    genus,
    ...row.stats,
    nodes: row.nodes,
    edges: row.edges,
    foreign: row.foreign,
  };
}

// Genera with registered hybrids, most first: the ones with a tree.
const HYBRID_GENERA_SQL = `
  SELECT genus AS g, count(*)::int AS c
  FROM core.node
  WHERE source = 'rhs' AND kind IN ('primary', 'complex', 'hybrid')
    AND genus <> 'na'
  GROUP BY genus
  ORDER BY 2 DESC, 1
  LIMIT $1`;

export async function fetchHybridGenera(
  limit: number,
): Promise<{ genus: string; hybrids: number }[]> {
  const rows = (await queryOrThrow(HYBRID_GENERA_SQL, [limit])) as unknown as {
    g: string;
    c: number;
  }[];
  return rows.map((r) => ({ genus: r.g, hybrids: Number(r.c) }));
}
