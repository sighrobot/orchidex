import {
  LineGrex,
  PEOPLE_PAGE_SIZE,
  PersonChange,
  PersonComplexity,
  PersonFilters,
  PersonGrex,
  PersonLegacy,
  PersonLines,
  PersonNetwork,
  PersonPage,
  PersonSort,
  PersonSummary,
  UNKNOWN_ORIGINATOR,
} from 'lib/people';
import { queryOrThrow, queryWithSettings } from 'lib/storage/pg';

import { GREX_COLUMNS, GREX_JOINS, IS_REGISTRATION } from './core';

// RHS's placeholders in a name column: an unknown originator, or a natural
// hybrid's registrant.
const NOT_A_PERSON = `(%1 = '${UNKNOWN_ORIGINATOR}' OR %1 ILIKE '%natural hybrid%')`;
const notAPerson = (column: string) => NOT_A_PERSON.replace(/%1/g, column);

// The person's records, as `mine`, each with its role. $1 is the name.
const MINE = `mine AS MATERIALIZED (
  SELECT n.*,
    CASE
      WHEN n.registrant_name = $1 AND coalesce(n.originator_name, $1) = $1 THEN 'both'
      WHEN n.originator_name = $1 THEN 'originated'
      ELSE 'registered'
    END AS role
  FROM core.node n
  WHERE n.source = 'rhs' AND (n.registrant_name = $1 OR n.originator_name = $1)
)`;

// Who bred a record: its originator, or its registrant when RHS doesn't know
// the originator. Null for a natural hybrid.
const breeder = (alias: string) => `CASE
  WHEN ${alias}.registrant_name ILIKE '%natural hybrid%' THEN NULL
  WHEN ${alias}.originator_name IS NULL OR ${alias}.originator_name = '${UNKNOWN_ORIGINATOR}' THEN ${alias}.registrant_name
  ELSE ${alias}.originator_name
END`;

const json = (select: string) =>
  `coalesce((SELECT json_agg(t) FROM (${select}) t), '[]')`;

// What the page says about someone, from all their records at once. Primary
// and intergeneric are the badges' (components/pills/pills.tsx): a natural
// hybrid isn't counted as primary.
export const queryPersonSummary = async (
  name: string,
): Promise<PersonSummary> => {
  const [row] = (await queryOrThrow(
    `WITH ${MINE}
     SELECT
       (SELECT count(*)::int FROM mine) AS total,
       (SELECT json_build_object(
          'both', count(*) FILTER (WHERE role = 'both'),
          'originated', count(*) FILTER (WHERE role = 'originated'),
          'registered', count(*) FILTER (WHERE role = 'registered')
        ) FROM mine) AS roles,
       (SELECT count(DISTINCT genus)::int FROM mine) AS num_genera,
       (SELECT min(extract(year FROM registered_on))::int FROM mine) AS first_year,
       (SELECT max(extract(year FROM registered_on))::int FROM mine) AS last_year,
       (SELECT count(*)::int FROM mine WHERE kind = 'primary') AS primary,
       (SELECT count(*)::int FROM mine WHERE is_intergeneric) AS intergeneric,
       ${json(`SELECT genus, count(*)::int c FROM mine GROUP BY genus ORDER BY c DESC, genus`)} AS genera,
       ${json(`SELECT kind, count(*)::int c FROM mine WHERE kind IS NOT NULL GROUP BY kind ORDER BY c DESC`)} AS kinds,
       ${json(`SELECT extract(year FROM registered_on)::int AS year, role, count(*)::int c
               FROM mine WHERE registered_on IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2`)} AS years,
       ${json(`SELECT extract(year FROM registered_on)::int AS year, genus, count(*)::int c
               FROM mine WHERE registered_on IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2`)} AS genus_years`,
    [name],
  )) as unknown as PersonSummary[];

  return row;
};

// The records table ----------------------------------------------------------

const ORDER: Record<PersonSort, string> = {
  newest: `m.registered_on DESC NULLS LAST, m.id COLLATE "C" DESC`,
  oldest: `m.registered_on ASC NULLS LAST, m.id COLLATE "C"`,
  name: `m.genus, m.epithet, m.id COLLATE "C"`,
  descendants: `m.descendant_count DESC NULLS LAST, m.registered_on DESC NULLS LAST, m.id COLLATE "C"`,
};

// One page of someone's records, filtered and sorted as asked.
export const queryPersonPage = async (
  name: string,
  { role, genus, kind, sort, offset = 0 }: PersonFilters = {},
): Promise<PersonPage> => {
  if (!name) return { results: [], total: 0 };
  const order = ORDER[sort ?? 'newest'] ?? ORDER.newest;

  const rows = (await queryOrThrow(
    `WITH ${MINE}, page AS (
       SELECT m.id, m.role, count(*) OVER () AS total_count,
         row_number() OVER (ORDER BY ${order}) AS ord
       FROM mine m
       WHERE ($2::text IS NULL OR m.role = $2)
         AND ($3::text IS NULL OR m.genus = $3)
         AND ($4::text IS NULL OR m.kind = $4 OR ($4 = 'intergeneric' AND m.is_intergeneric))
       ORDER BY ord
       LIMIT ${PEOPLE_PAGE_SIZE} OFFSET $5
     )
     SELECT ${GREX_COLUMNS}, n.descendant_count, page.role, page.total_count
     FROM page JOIN core.node n ON n.id = page.id ${GREX_JOINS}
     ORDER BY page.ord`,
    [
      name,
      role || null,
      genus || null,
      kind || null,
      Math.max(0, Math.trunc(offset) || 0),
    ],
  )) as unknown as (PersonGrex & { total_count: string })[];

  return {
    results: rows.map(({ total_count, ...grex }) => grex),
    total: rows.length ? parseInt(rows[0].total_count, 10) : 0,
  };
};

// Sections that load after the page ------------------------------------------

const NETWORK_LIMIT = 25;

export const queryPersonNetwork = async (
  name: string,
): Promise<PersonNetwork> => {
  const [row] = (await queryOrThrow(
    `WITH ${MINE},
     children AS (
       SELECT DISTINCT c.id, ${breeder('c')} AS breeder
       FROM mine m
       JOIN core.edge e ON e.parent_id = m.id
       JOIN core.node c ON c.id = e.child_id
       WHERE c.registrant_name IS DISTINCT FROM $1 AND c.originator_name IS DISTINCT FROM $1
     ),
     parents AS (
       SELECT DISTINCT m.id AS child_id, p.id, p.kind, p.source,
         CASE WHEN p.source = 'rhs' THEN ${breeder('p')} END AS breeder
       FROM mine m
       JOIN core.edge e ON e.child_id = m.id
       JOIN core.node p ON p.id = e.parent_id
       WHERE p.registrant_name IS DISTINCT FROM $1 AND p.originator_name IS DISTINCT FROM $1
     )
     SELECT
       ${json(`SELECT registrant_name AS name, count(*)::int c FROM mine
               WHERE role = 'originated' AND registrant_name IS NOT NULL
                 AND NOT ${notAPerson('registrant_name')}
               GROUP BY 1 ORDER BY c DESC, name LIMIT ${NETWORK_LIMIT}`)} AS registered_by,
       ${json(`SELECT originator_name AS name, count(*)::int c FROM mine
               WHERE role = 'registered' AND NOT ${notAPerson('originator_name')}
               GROUP BY 1 ORDER BY c DESC, name LIMIT ${NETWORK_LIMIT}`)} AS registered_for,
       (SELECT count(*)::int FROM mine WHERE originator_name = '${UNKNOWN_ORIGINATOR}') AS unknown_originator,
       ${json(`SELECT breeder AS name, count(*)::int c FROM children
               WHERE breeder IS NOT NULL AND breeder <> $1
               GROUP BY 1 ORDER BY c DESC, name LIMIT ${NETWORK_LIMIT}`)} AS built_on_by,
       ${json(`SELECT breeder AS name, count(DISTINCT child_id)::int c FROM parents
               WHERE breeder IS NOT NULL AND breeder <> $1
               GROUP BY 1 ORDER BY c DESC, name LIMIT ${NETWORK_LIMIT}`)} AS built_on,
       (SELECT count(DISTINCT id)::int FROM parents WHERE kind = 'species') AS species_parents,
       (SELECT count(DISTINCT child_id)::int FROM parents WHERE kind = 'species') AS records_with_species_parent`,
    [name],
  )) as unknown as PersonNetwork[];

  return row;
};

// Descendants are walked from all their records at once, so a hybrid with
// two of their records in its pedigree counts once. Nested loops over
// core.edge's index beat the merge join the planner picks (~3x for the
// largest breeders).
export const queryPersonLegacy = async (
  name: string,
): Promise<PersonLegacy> => {
  const [row] = (await queryWithSettings(
    { enable_mergejoin: 'off', enable_hashjoin: 'off' },
    `WITH RECURSIVE ${MINE},
     d(id) AS (
       SELECT id FROM mine
       UNION
       SELECT e.child_id FROM d JOIN core.edge e ON e.parent_id = d.id
     ),
     top AS (
       SELECT id FROM mine WHERE descendant_count > 0
       ORDER BY descendant_count DESC, id COLLATE "C" LIMIT 10
     )
     SELECT
       (SELECT count(*)::int FROM mine WHERE child_count > 0) AS with_children,
       (SELECT count(DISTINCT e.child_id)::int FROM mine m JOIN core.edge e ON e.parent_id = m.id) AS children,
       (SELECT count(*)::int FROM d WHERE id NOT IN (SELECT id FROM mine)) AS descendants,
       (SELECT max(descendant_depth) FROM mine) AS generations,
       ${json(`SELECT ${GREX_COLUMNS}, n.descendant_count, n.child_count
               FROM top JOIN core.node n ON n.id = top.id ${GREX_JOINS}
               ORDER BY n.descendant_count DESC, n.id COLLATE "C"`)} AS top`,
    [name],
  )) as unknown as PersonLegacy[];

  return row;
};

const MAX_LINES = 3;
// A line is at least three records: two generations of their own.
const MIN_LINE = 3;

// Their own breeding lines: chains of their records where each is a parent
// of the next. The edges among their records come from the database; the
// longest chains are found here.
export const queryPersonLines = async (name: string): Promise<PersonLines> => {
  const [row] = (await queryOrThrow(
    `WITH ${MINE}
     SELECT
       ${json(`SELECT DISTINCT e.child_id AS c, e.parent_id AS p
               FROM core.edge e JOIN mine mc ON mc.id = e.child_id JOIN mine mp ON mp.id = e.parent_id
               WHERE e.child_id <> e.parent_id`)} AS edges,
       ${json(`SELECT id, genus, epithet, coalesce(to_char(registered_on, 'YYYY-MM-DD'), '') AS date_of_registration
               FROM mine`)} AS nodes`,
    [name],
  )) as unknown as { edges: { c: string; p: string }[]; nodes: LineGrex[] }[];

  return {
    self_built: new Set(row.edges.map(({ c }) => c)).size,
    lines: longestLines(row.edges, row.nodes),
  };
};

// The longest chains in a DAG of child -> parent edges, up to MAX_LINES, each
// ending in a different record and adding a record no longer line has. A
// pedigree with a cycle (RHS has a few) is cut where the walk meets it.
export const longestLines = (
  edges: { c: string; p: string }[],
  nodes: LineGrex[],
): LineGrex[][] => {
  const parents = new Map<string, string[]>();
  edges.forEach(({ c, p }) => parents.set(c, [...(parents.get(c) ?? []), p]));

  // The longest chain ending at each record, as [length, previous record].
  const best = new Map<string, [number, string | null]>();
  const visiting = new Set<string>();
  const walk = (id: string): number => {
    const known = best.get(id);
    if (known) return known[0];
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let result: [number, string | null] = [1, null];
    for (const p of parents.get(id) ?? []) {
      const length = walk(p) + 1;
      // Ties go to the smaller id, so the result doesn't depend on order.
      if (
        length > result[0] ||
        (length === result[0] && result[1] !== null && p < result[1])
      ) {
        result = [length, p];
      }
    }
    visiting.delete(id);
    best.set(id, result);
    return result[0];
  };
  parents.forEach((_, id) => walk(id));

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ends = Array.from(best.entries())
    .filter(([, [length]]) => length >= MIN_LINE)
    .sort(([a, [la]], [b, [lb]]) => lb - la || (a < b ? -1 : 1));

  const lines: LineGrex[][] = [];
  const used = new Set<string>();
  for (const [end] of ends) {
    if (lines.length >= MAX_LINES) break;
    const chain: string[] = [];
    const seen = new Set<string>();
    for (
      let id: string | null = end;
      id && !seen.has(id);
      id = best.get(id)?.[1] ?? null
    ) {
      seen.add(id);
      chain.unshift(id);
    }
    if (chain.length < MIN_LINE || chain.every((id) => used.has(id))) continue;
    // A line inside a longer one already shown says nothing new.
    if (used.has(end)) continue;
    chain.forEach((id) => used.add(id));
    lines.push(
      chain.map((id) => byId.get(id)).filter((g): g is LineGrex => !!g),
    );
  }
  return lines;
};

// Every registration's depths change only when the data is rebuilt (daily):
// kept a day per server instance.
const DAY = 24 * 60 * 60 * 1000;
let registryDepths: {
  at: number;
  rows: Promise<{ depth: number; c: number }[]>;
} | null = null;

const queryRegistryDepths = () => {
  if (!registryDepths || Date.now() - registryDepths.at > DAY) {
    const rows = queryOrThrow(
      `SELECT n.ancestor_depth AS depth, count(*)::int c
       FROM core.node n
       WHERE ${IS_REGISTRATION} AND n.ancestor_depth IS NOT NULL
       GROUP BY 1 ORDER BY 1`,
    ) as unknown as Promise<{ depth: number; c: number }[]>;
    registryDepths = { at: Date.now(), rows };
    rows.catch(() => (registryDepths = null));
  }
  return registryDepths.rows;
};

const median = (rows: { depth: number; c: number }[]) => {
  const total = rows.reduce((sum, { c }) => sum + c, 0);
  let seen = 0;
  for (const { depth, c } of rows) {
    seen += c;
    if (seen * 2 >= total) return depth;
  }
  return null;
};

export const queryPersonComplexity = async (
  name: string,
): Promise<PersonComplexity> => {
  const [mine, all] = await Promise.all([
    queryOrThrow(
      `WITH ${MINE}
       SELECT ancestor_depth AS depth, count(*)::int c FROM mine n
       WHERE ${IS_REGISTRATION} AND ancestor_depth IS NOT NULL
       GROUP BY 1 ORDER BY 1`,
      [name],
    ) as unknown as Promise<{ depth: number; c: number }[]>,
    queryRegistryDepths(),
  ]);

  const allTotal = all.reduce((sum, { c }) => sum + c, 0) || 1;
  const counts = new Map(mine.map(({ depth, c }) => [depth, c]));
  const maxDepth = Math.max(0, ...mine.map(({ depth }) => depth));

  return {
    depths: all
      .filter(({ depth }) => depth <= Math.max(maxDepth, 1))
      .map(({ depth, c }) => ({
        depth,
        c: counts.get(depth) ?? 0,
        all: c / allTotal,
      })),
    median: median(mine),
    registry_median: median(all),
  };
};

const CHANGES_LIMIT = 50;

// What RHS has added or changed in their records since Orchidex began
// tracking its data: new records, and changes, including ones that moved a
// record to or from them. A record's first sighting at the epoch is the
// first load, not a new record.
export const queryPersonChanges = async (
  name: string,
): Promise<PersonChange[]> => {
  const rows = (await queryOrThrow(
    `WITH ${MINE},
     changes AS (
       SELECT h.at, 'changed' AS kind, h.source_id AS id, h.old, h.new
       FROM core.source_history h
       WHERE h.source = 'rhs' AND h.kind = 'changed' AND (
         h.source_id IN (SELECT id FROM mine)
         OR $1 IN (h.old->>'registrant_name', h.old->>'originator_name',
                   h.new->>'registrant_name', h.new->>'originator_name')
       )
       UNION ALL
       SELECT r.first_seen_at, 'new', r.id, NULL, NULL
       FROM core.rhs_clean r
       WHERE r.id IN (SELECT id FROM mine)
         AND r.first_seen_at > 'epoch'::timestamptz + interval '1 day'
     )
     SELECT to_char(c.at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS at, c.kind, c.old, c.new,
       json_build_object('id', c.id, 'genus', coalesce(n.genus, r.genus), 'epithet', coalesce(n.epithet, r.epithet)) AS record
     FROM changes c
     LEFT JOIN core.node n ON n.id = c.id
     LEFT JOIN core.rhs_clean r ON n.id IS NULL AND r.id = c.id
     ORDER BY c.at DESC, c.id
     LIMIT ${CHANGES_LIMIT}`,
    [name],
  )) as unknown as (Omit<PersonChange, 'fields'> & {
    old: Record<string, string | null> | null;
    new: Record<string, string | null> | null;
  })[];

  return rows.map(({ old, new: next, ...change }) => ({
    ...change,
    fields: Object.keys({ ...old, ...next })
      .sort()
      .map((field) => ({
        field,
        old: old?.[field] ?? null,
        new: next?.[field] ?? null,
      })),
  }));
};

// Renamed people --------------------------------------------------------------

// Where someone's records are now, when no record has the name asked for.
// RHS keeps people's names in ASCII and loses every accented letter, which
// core repairs where it can (meristem's lost_word): 'J.Fernández' was
// 'J.Fern\uFFFDndez', and a repair can change, or come undone, as RHS's data
// grows. So a name means whoever's name differs from it only in letters RHS
// loses (non-ASCII, U+FFFD) or that core may write for them (apostrophes):
// the one such name, or null if none or several.
export const queryPersonRename = async (
  name: string,
): Promise<string | null> => {
  if (!name || !/[^\x01-\x7f]|'/.test(name)) return null;

  const rows = (await queryOrThrow(
    `SELECT DISTINCT p.name
     FROM core.node n
     CROSS JOIN LATERAL (VALUES (n.registrant_name), (n.originator_name)) p(name)
     WHERE n.source = 'rhs'
       AND regexp_replace(p.name, '[^\\x01-\\x7f]|''', '?', 'g')
         = regexp_replace($1, '[^\\x01-\\x7f]|''', '?', 'g')
     LIMIT 2`,
    [name],
  )) as unknown as { name: string }[];

  return rows.length === 1 ? rows[0].name : null;
};
