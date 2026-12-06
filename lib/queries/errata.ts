import { unstable_cache } from 'next/cache';

import { queryOrThrow } from 'lib/storage/pg';

// The records that don't fit cleanly: everything core.node and core.edge had
// to leave unresolved, as the sources give it. Each query reads all of core
// (a second or two), so they are only run through fetchErrata, cached.

const run = async <T>(sql: string): Promise<T[]> =>
  (await queryOrThrow(sql)) as unknown as T[];

export type NodeRef = { id: string; genus: string; epithet: string };
export type DatedRef = NodeRef & { year: number | null };

// Why a parent reference has no edge. Checked in this order; the first that
// applies wins.
//   wild         the child is a WCVP species, and wild species have no parents
//   placeholder  a 'na' (not applicable) parent on what looks like a species
//   unmatched    no record or name has the parent's name
//   ambiguous    the parent's name means more than one node
//   self         the parent's name means the child itself
//   mutual       the child and parent name each other as parents
export type ParentReason =
  | 'wild'
  | 'placeholder'
  | 'unmatched'
  | 'ambiguous'
  | 'self'
  | 'mutual';

export type OpenParentRef = {
  reason: ParentReason;
  role: 'seed' | 'pollen';
  parent_genus: string;
  parent_epithet: string;
  child: NodeRef;
  candidates: DatedRef[];
};

// Every RHS parent reference that core.edge has no edge for, with the reason.
// It follows core.edge's resolution: first the RHS records with exactly the
// parent's text, failing that the names with the same core.name_key. RHS
// records linked to a WCVP taxon aren't nodes, so their parents come from
// core.rhs_clean.
const queryOpenParentRefs = () =>
  run<OpenParentRef>(`
    WITH rec AS (
      SELECT id AS child_id, epithet, registrant_name,
        seed_parent_genus, seed_parent_epithet, pollen_parent_genus, pollen_parent_epithet
      FROM core.node
      WHERE source = 'rhs'
      UNION ALL
      SELECT n.node_id, r.epithet, r.registrant_name,
        r.seed_parent_genus, r.seed_parent_epithet, r.pollen_parent_genus, r.pollen_parent_epithet
      FROM core.names n
      JOIN core.rhs_clean r ON r.id = n.source_id
      WHERE n.source = 'rhs' AND n.node_id LIKE 'K%'
    ),
    ref AS (
      SELECT rec.child_id, rec.epithet AS child_epithet, rec.registrant_name, p.role, p.genus, p.epithet
      FROM rec
      CROSS JOIN LATERAL (VALUES
        ('seed', seed_parent_genus, seed_parent_epithet),
        ('pollen', pollen_parent_genus, pollen_parent_epithet)
      ) AS p(role, genus, epithet)
      WHERE p.epithet IS NOT NULL
    ),
    open AS (
      SELECT * FROM ref
      WHERE NOT EXISTS (SELECT FROM core.edge e WHERE e.child_id = ref.child_id AND e.role = ref.role)
    ),
    txt AS (SELECT DISTINCT genus, epithet FROM open),
    exact AS (
      SELECT t.genus, t.epithet, array_agg(DISTINCT n.node_id) AS ids
      FROM txt t
      JOIN core.names n ON n.source = 'rhs' AND n.genus = t.genus AND n.epithet = t.epithet
      GROUP BY 1, 2
    ),
    keyed AS (
      SELECT t.genus, t.epithet, array_agg(DISTINCT n.node_id) AS ids
      FROM txt t
      JOIN core.names n ON n.key = core.name_key(t.genus, t.epithet)
      WHERE NOT EXISTS (SELECT FROM exact x WHERE x.genus = t.genus AND x.epithet = t.epithet)
      GROUP BY 1, 2
    ),
    cls AS (
      SELECT o.*, coalesce(x.ids, k.ids, '{}') AS ids
      FROM open o
      LEFT JOIN exact x USING (genus, epithet)
      LEFT JOIN keyed k USING (genus, epithet)
    )
    SELECT
      CASE
        WHEN c.child_id LIKE 'K%' AND NOT EXISTS (SELECT FROM core.edge e WHERE e.child_id = c.child_id)
          THEN 'wild'
        WHEN lower(c.genus) = 'na' AND c.child_id NOT LIKE 'K%' AND c.child_epithet ~ '^[a-z]'
          AND c.registrant_name IS DISTINCT FROM 'This is a natural hybrid'
          THEN 'placeholder'
        WHEN cardinality(c.ids) = 0 THEN 'unmatched'
        WHEN cardinality(c.ids) > 1 THEN 'ambiguous'
        WHEN c.ids[1] = c.child_id THEN 'self'
        ELSE 'mutual'
      END AS reason,
      c.role,
      c.genus AS parent_genus,
      c.epithet AS parent_epithet,
      json_build_object('id', ch.id, 'genus', ch.genus, 'epithet', ch.epithet) AS child,
      coalesce((
        SELECT json_agg(json_build_object(
            'id', p.id, 'genus', p.genus, 'epithet', p.epithet,
            'year', extract(year FROM p.registered_on)::int
          ) ORDER BY p.registered_on NULLS LAST, p.id)
        FROM core.node p WHERE p.id = ANY(c.ids)
      ), '[]') AS candidates
    FROM cls c
    JOIN core.node ch ON ch.id = c.child_id
    ORDER BY c.genus, c.epithet, ch.genus, ch.epithet
  `);

export type UnlinkedSpecies = NodeRef & {
  child_count: number;
  // The WCVP taxa its name could mean; empty when WCVP has no such name.
  candidates: NodeRef[];
};

// RHS records with a Latin epithet that core.names couldn't link to one WCVP
// taxon, so they stay RHS nodes. Most-bred first. Not RHS's placeholders for
// an unknown parent (na na, na uk): they name no species, and core.node gives
// them no child_count.
const queryUnlinkedSpecies = () =>
  run<UnlinkedSpecies>(`
    SELECT n.id, n.genus, n.epithet, n.child_count,
      coalesce((
        SELECT json_agg(json_build_object('id', t.id, 'genus', t.genus, 'epithet', t.epithet) ORDER BY t.genus, t.epithet)
        FROM core.node t
        WHERE t.id IN (SELECT w.node_id FROM core.names w WHERE w.source = 'wcvp' AND w.key = l.key)
      ), '[]') AS candidates
    FROM core.names l
    JOIN core.node n ON n.id = l.node_id
    WHERE l.source = 'rhs'
      AND l.epithet ~ '^(× ?)?[a-z]'
      AND l.node_id NOT LIKE 'K%'
      AND n.kind <> 'unknown'
    ORDER BY n.child_count DESC, n.genus, n.epithet
  `);

export type People = {
  registrant_name: string | null;
  originator_name: string | null;
};

export type RepeatedName = {
  genus: string;
  epithet: string;
  records: (DatedRef & People)[];
};

// Hybrid names the RHS has registered more than once.
const queryRepeatedNames = () =>
  run<RepeatedName>(`
    SELECT n.genus, n.epithet,
      json_agg(json_build_object(
          'id', n.id, 'genus', n.genus, 'epithet', n.epithet,
          'year', extract(year FROM n.registered_on)::int,
          'registrant_name', n.registrant_name,
          'originator_name', n.originator_name
        ) ORDER BY n.registered_on NULLS LAST, n.id) AS records
    FROM core.node n
    JOIN (
      SELECT genus, epithet FROM core.names
      WHERE source = 'rhs' AND epithet !~ '^(× ?)?[a-z]'
      GROUP BY 1, 2
      -- More than one node; unlike count(DISTINCT), it can hash rather than
      -- sort every name.
      HAVING min(node_id) <> max(node_id)
    ) d USING (genus, epithet)
    WHERE n.source = 'rhs'
    GROUP BY n.genus, n.epithet
    ORDER BY n.genus, n.epithet
  `);

export type LostCharacters = {
  counts: {
    epithet: number;
    parent: number;
    registrant: number;
    originator: number;
    any: number;
  };
  // Records whose own name or a parent's name still has one.
  records: (NodeRef & {
    seed_parent_genus: string | null;
    seed_parent_epithet: string | null;
    pollen_parent_genus: string | null;
    pollen_parent_epithet: string | null;
  })[];
};

// U+FFFD: a character the RHS's data lost, where no rule could tell what it
// was. A parent's text keeps the U+FFFD as RHS served it even when core.edge
// resolved it to the record it can be (D�esse → Déesse), so a parent
// counts only when no edge links that role: then nothing knows who it is.
const queryLostCharacters = async (): Promise<LostCharacters> => {
  const rows = await run<
    LostCharacters['records'][number] & { field: string | null; n: number }
  >(`
    WITH flag AS (
      SELECT id, genus, epithet,
        seed_parent_genus, seed_parent_epithet, pollen_parent_genus, pollen_parent_epithet,
        strpos(epithet, U&'\\FFFD') > 0 AS in_epithet,
        (strpos(seed_parent_epithet, U&'\\FFFD') > 0
          AND NOT EXISTS (SELECT FROM core.edge e WHERE e.child_id = n.id AND e.role = 'seed'))
        OR (strpos(pollen_parent_epithet, U&'\\FFFD') > 0
          AND NOT EXISTS (SELECT FROM core.edge e WHERE e.child_id = n.id AND e.role = 'pollen'))
          AS in_parent,
        strpos(registrant_name, U&'\\FFFD') > 0 AS in_registrant,
        strpos(originator_name, U&'\\FFFD') > 0 AS in_originator
      FROM core.node n
      WHERE source = 'rhs'
        AND strpos(concat(epithet, seed_parent_epithet, pollen_parent_epithet, registrant_name, originator_name), U&'\\FFFD') > 0
    ),
    hit AS (
      SELECT * FROM flag WHERE in_epithet OR in_parent OR in_registrant OR in_originator
    )
    SELECT NULL AS field, 0 AS n, id, genus, epithet,
      seed_parent_genus, seed_parent_epithet, pollen_parent_genus, pollen_parent_epithet
    FROM hit WHERE in_epithet OR in_parent
    UNION ALL
    SELECT f.field, f.n, NULL, NULL, NULL, NULL, NULL, NULL, NULL
    FROM (
      SELECT 'epithet' AS field, count(*) FILTER (WHERE in_epithet)::int AS n FROM hit
      UNION ALL SELECT 'parent', count(*) FILTER (WHERE in_parent)::int FROM hit
      UNION ALL SELECT 'registrant', count(*) FILTER (WHERE in_registrant)::int FROM hit
      UNION ALL SELECT 'originator', count(*) FILTER (WHERE in_originator)::int FROM hit
      UNION ALL SELECT 'any', count(*)::int FROM hit
    ) f
  `);

  const counts = Object.fromEntries(
    rows.filter((r) => r.field).map((r) => [r.field, r.n]),
  ) as LostCharacters['counts'];
  const records = rows
    .filter((r) => !r.field)
    .map(({ field, n, ...r }) => r)
    .sort((a, b) =>
      `${a.genus} ${a.epithet}`.localeCompare(`${b.genus} ${b.epithet}`),
    );

  return { counts, records };
};

export type UndatedHybrid = NodeRef & { registrant_name: string | null };

// Hybrid registrations with no date the RHS gives that is a real date.
const queryUndatedHybrids = () =>
  run<UndatedHybrid>(`
    SELECT id, genus, epithet, registrant_name
    FROM core.node
    WHERE source = 'rhs'
      AND registered_on IS NULL
      AND epithet !~ '^(× ?)?[a-z]'
    ORDER BY genus, epithet
  `);

export type Errata = {
  parentRefs: OpenParentRef[];
  unlinked: UnlinkedSpecies[];
  repeated: RepeatedName[];
  lost: LostCharacters;
  undated: UndatedHybrid[];
  // ISO time the queries ran.
  countedAt: string;
};

// All of the above, run at once (the slowest takes about a second) and cached
// for a day, shared by every visitor. Every page is rendered on request (the layout reads the session),
// so without this each visit would run them all. A database error isn't
// cached: it reaches the page's error boundary, and the next visit retries.
export const fetchErrata = unstable_cache(
  async (): Promise<Errata> => {
    const [parentRefs, unlinked, repeated, lost, undated] = await Promise.all([
      queryOpenParentRefs(),
      queryUnlinkedSpecies(),
      queryRepeatedNames(),
      queryLostCharacters(),
      queryUndatedHybrids(),
    ]);
    return {
      parentRefs,
      unlinked,
      repeated,
      lost,
      undated,
      countedAt: new Date().toISOString(),
    };
  },
  // One cache per deployment: the cache outlives deploys, and would otherwise
  // hand new code (a preview included) what old code counted, for up to a
  // day. Each deployment runs the queries once, on its first visit.
  ['errata', process.env.VERCEL_DEPLOYMENT_ID ?? 'local'],
  { revalidate: 86400 },
);
