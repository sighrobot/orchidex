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
// genera ($1, an array: one genus, or a pair and the genera of the crosses
// between them), and each hybrid's flags.
const PARENT_LINKS = `
  g AS MATERIALIZED (
    SELECT id, source, kind FROM core.node WHERE genus = ANY($1::text[])
  ),
  hy AS (
    SELECT id FROM g
    WHERE source = 'rhs' AND kind IN ('primary', 'complex', 'hybrid')
  ),
  pe AS MATERIALIZED (
    SELECT e.parent_id, e.child_id, e.role, p.genus = ANY($1::text[]) AS inside,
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
// A node's last element is its genus's place in $1.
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
    SELECT n.id, n.epithet, n.kind, array_position($1::text[], n.genus) - 1 AS gi,
      extract(year FROM n.registered_on)::int AS y,
      coalesce(fl.flags, 0) AS flags,
      (row_number() OVER (ORDER BY n.id))::int - 1 AS ix
    FROM ids JOIN core.node n USING (id) LEFT JOIN fl USING (id)
  )
  SELECT
    (SELECT row_to_json(s) FROM (SELECT ${STATS} FROM fl) s) AS stats,
    (SELECT coalesce(json_agg(json_build_array(id, epithet, kind, y, flags, gi)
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
  const [stats] = (await queryOrThrow(STATS_SQL, [[genus]])) as unknown as Omit<
    GenusTreeStats,
    'genus'
  >[];
  return { genus, ...stats };
}

// The genera of hybrids with a parent in each of two genera: the crosses
// between them (Phalaenopsis × Vanda are registered as Vandaenopsis).
const BRIDGES_SQL = `
  SELECT DISTINCT c.genus
  FROM core.node a
  JOIN core.edge e ON e.parent_id = a.id
  JOIN core.edge f ON f.child_id = e.child_id AND f.parent_id <> e.parent_id
  JOIN core.node b ON b.id = f.parent_id
  JOIN core.node c ON c.id = e.child_id
  WHERE a.genus = $1 AND b.genus = $2
    AND c.genus <> ALL (ARRAY[$1, $2, 'na'])
  ORDER BY 1`;

// The whole tree: a few megabytes for the largest genera, so it's served
// by /api/genus-tree rather than embedded in the page. With a second
// genus, both trees in one, joined by the genera of the crosses between
// them; `genera` lists the genus, the second, then those.
export async function fetchGenusTree(
  rawGenus: string,
  rawWith?: string,
): Promise<GenusTreeData> {
  const genus = normalize(rawGenus);
  const second = rawWith ? normalize(rawWith) : null;
  const genera =
    second && second !== genus
      ? [
          genus,
          second,
          ...(
            (await queryOrThrow(BRIDGES_SQL, [genus, second])) as unknown as {
              genus: string;
            }[]
          ).map((r) => r.genus),
        ]
      : [genus];
  const [row] = (await queryOrThrow(GRAPH_SQL, [genera])) as unknown as {
    stats: Omit<GenusTreeStats, 'genus'>;
    nodes: GenusTreeNode[];
    edges: GenusTreeEdge[];
    foreign: GenusTreeForeign[];
  }[];
  return {
    genus,
    genera,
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

// The genera a genus has been crossed with: the other parent's genus of
// each hybrid with a parent in it, most crosses first. Abbreviation-less,
// in the shape the genus picker takes.
const CROSSES_SQL = `
  SELECT b.genus AS g, count(DISTINCT e.child_id)::int AS c, NULL AS a
  FROM core.node a
  JOIN core.edge e ON e.parent_id = a.id
  JOIN core.edge f ON f.child_id = e.child_id AND f.parent_id <> e.parent_id
  JOIN core.node b ON b.id = f.parent_id
  WHERE a.genus = $1 AND b.genus <> ALL (ARRAY[$1, 'na'])
  GROUP BY b.genus
  ORDER BY 2 DESC, 1`;

export async function fetchCrossedGenera(
  rawGenus: string,
): Promise<{ g: string; c: number; a: null }[]> {
  return (await queryOrThrow(CROSSES_SQL, [
    normalize(rawGenus),
  ])) as unknown as { g: string; c: number; a: null }[];
}
