import { queryOrThrow } from 'lib/storage/pg';
import { capitalize } from 'lib/utils';

import {
  POLLEN_OUTSIDE,
  POLLEN_UNKNOWN,
  SEED_OUTSIDE,
  SEED_UNKNOWN,
  type GenusTreeData,
  type GenusTreeEdge,
  type GenusTreeNode,
  type GenusTreeStats,
} from 'lib/genusTree';

const normalize = (raw: string) => capitalize(raw.trim().toLowerCase());

// Each hybrid's parent links, flagged by whether the parent is in the
// genus ($1), and each hybrid's flags. The registry's placeholder parents
// (kind 'unknown': 'na na', 'na uk', 'na ?') are no parent: a hybrid with
// one has that parent unknown.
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
    JOIN core.node p ON p.id = e.parent_id AND p.kind <> 'unknown'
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

// The genus's hybrids and every orchid they descend from, in the genus or
// not: parents from other genera, their parents, and so on up. Each step
// looks its orchids' parents up one by one (the LATERAL), which the
// planner otherwise does by joining every link in the table each time.
// Nodes are numbered in id order, links by those numbers; genera are
// numbered the genus first, then most orchids first; registrants and
// originators by their place in one list of names (natural hybrids' and
// species' left out, as -1).
const GRAPH_SQL = `
  WITH RECURSIVE ${PARENT_LINKS},
  anc(id) AS (
    SELECT parent_id FROM pe WHERE NOT inside
    UNION
    SELECT x.id FROM anc, LATERAL (
      SELECT p.id FROM core.edge e JOIN core.node p ON p.id = e.parent_id
      WHERE e.child_id = anc.id AND p.genus <> $1 AND p.kind <> 'unknown'
      OFFSET 0
    ) x
  ),
  ed AS MATERIALIZED (
    SELECT parent_id, child_id, role FROM pe WHERE parent_id <> child_id
    UNION ALL
    SELECT e.parent_id, e.child_id, e.role
    FROM anc JOIN core.edge e ON e.child_id = anc.id
    JOIN core.node p ON p.id = e.parent_id AND p.kind <> 'unknown'
    WHERE e.parent_id <> e.child_id
  ),
  has AS (
    SELECT child_id AS id,
      bool_or(role = 'seed') AS seed, bool_or(role = 'pollen') AS pollen
    FROM ed GROUP BY child_id
  ),
  ids AS (
    SELECT id FROM hy UNION SELECT parent_id FROM ed UNION SELECT child_id FROM ed
  ),
  nd AS MATERIALIZED (
    SELECT n.id, n.epithet, n.kind, n.genus, n.registrant_name, n.originator_name,
      extract(year FROM n.registered_on)::int AS y,
      extract(doy FROM n.registered_on)::int AS doy,
      CASE WHEN n.source = 'wcvp' THEN n.first_published END AS pub,
      CASE WHEN n.is_intergeneric THEN 1 ELSE 0 END AS ig,
      CASE WHEN n.source = 'rhs' AND n.kind IN ('primary', 'complex', 'hybrid')
        THEN CASE WHEN coalesce(has.seed, false) THEN 0 ELSE ${SEED_UNKNOWN} END
          | CASE WHEN coalesce(has.pollen, false) THEN 0 ELSE ${POLLEN_UNKNOWN} END
        ELSE 0 END AS flags,
      (row_number() OVER (ORDER BY n.id))::int - 1 AS ix
    FROM ids JOIN core.node n USING (id) LEFT JOIN has USING (id)
  ),
  gs AS (
    SELECT genus,
      (row_number() OVER (ORDER BY genus <> $1, count(*) DESC, genus))::int - 1 AS gi
    FROM nd GROUP BY genus
  ),
  pp AS (
    SELECT name, (row_number() OVER (ORDER BY name))::int - 1 AS pi
    FROM (
      SELECT registrant_name AS name FROM nd
      UNION SELECT originator_name FROM nd
    ) t
    WHERE name NOT IN ('', 'O/U') AND name NOT ILIKE '%natural hybrid%'
  )
  SELECT
    (SELECT row_to_json(s) FROM (SELECT ${STATS} FROM fl) s) AS stats,
    (SELECT coalesce(json_agg(genus ORDER BY gi), '[]') FROM gs) AS genera,
    (SELECT coalesce(json_agg(name ORDER BY pi), '[]') FROM pp) AS people,
    (SELECT coalesce(json_agg(json_build_array(id, epithet, kind, y, flags, gi,
      coalesce(r.pi, -1), coalesce(o.pi, -1), doy, pub, ig) ORDER BY ix), '[]')
      FROM nd JOIN gs USING (genus)
      LEFT JOIN pp r ON r.name = nd.registrant_name
      LEFT JOIN pp o ON o.name = nd.originator_name
    ) AS nodes,
    (SELECT coalesce(json_agg(json_build_array(a.ix, b.ix,
      CASE WHEN ed.role = 'seed' THEN 1 ELSE 0 END)), '[]')
      FROM ed JOIN nd a ON a.id = ed.parent_id JOIN nd b ON b.id = ed.child_id
    ) AS edges`;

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
    genera: string[];
    people: string[];
    nodes: GenusTreeNode[];
    edges: GenusTreeEdge[];
  }[];
  return {
    genus,
    ...row.stats,
    genera: row.genera,
    people: row.people,
    nodes: row.nodes,
    edges: row.edges,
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
