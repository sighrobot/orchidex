import { queryOrThrow } from 'lib/storage/pg';
import { Grex } from 'lib/types';

import { GREX_COLUMNS, GREX_JOINS } from './core';

export type RegistrantRole = 'registrant' | 'originator';
export const REGISTRANT_PAGE_SIZE = 100;

export type GenusCount = { genus: string; c: number };

export type RegistrantSummary = {
  // RHS records the person registered or originated.
  total: number;
  num_genera: number;
  first_year: number | null;
  last_year: number | null;
  primary: number;
  intergeneric: number;
  // Per tab: how many records in each genus, most first.
  registrant_genera: GenusCount[];
  originator_genera: GenusCount[];
};

export type RegistrantPage = { results: Grex[]; total: number };

const COLUMN: Record<RegistrantRole, string> = {
  registrant: 'registrant_name',
  originator: 'originator_name',
};

const genera = (role: RegistrantRole) => `coalesce((
  SELECT json_agg(json_build_object('genus', genus, 'c', c) ORDER BY c DESC, genus)
  FROM (
    SELECT n.genus, count(*)::int c FROM mine n
    WHERE n.${COLUMN[role]} = $1 GROUP BY n.genus
  ) g
), '[]')`;

// What the page says about someone, from all their records at once. Primary
// and intergeneric are the badges' (components/pills/pills.tsx): a natural
// hybrid isn't counted as primary.
export const queryRegistrantSummary = async (
  name: string,
): Promise<RegistrantSummary> => {
  const [summary] = (await queryOrThrow(
    `WITH mine AS MATERIALIZED (
       SELECT * FROM core.node n
       WHERE n.source = 'rhs' AND (n.registrant_name = $1 OR n.originator_name = $1)
     )
     SELECT
       (SELECT count(*)::int FROM mine) AS total,
       (SELECT count(DISTINCT genus)::int FROM mine) AS num_genera,
       (SELECT min(extract(year FROM registered_on))::int FROM mine) AS first_year,
       (SELECT max(extract(year FROM registered_on))::int FROM mine) AS last_year,
       (SELECT count(*)::int FROM mine n
         WHERE n.kind = 'primary') AS primary,
       (SELECT count(*)::int FROM mine n
         WHERE n.is_intergeneric) AS intergeneric,
       ${genera('registrant')} AS registrant_genera,
       ${genera('originator')} AS originator_genera`,
    [name],
  )) as unknown as RegistrantSummary[];

  return summary;
};

// One page of someone's records as registrant or originator, newest first,
// in one genus if given.
export const queryRegistrantPage = async (
  name: string,
  role: RegistrantRole,
  { genus, offset = 0 }: { genus?: string | null; offset?: number } = {},
): Promise<RegistrantPage> => {
  if (!name) return { results: [], total: 0 };

  const rows = (await queryOrThrow(
    `WITH page AS (
       SELECT n.id, count(*) OVER () AS total_count,
         row_number() OVER (ORDER BY n.registered_on DESC NULLS LAST, n.id COLLATE "C" DESC) AS ord
       FROM core.node n
       WHERE n.source = 'rhs' AND n.${COLUMN[role]} = $1
         AND ($2::text IS NULL OR n.genus = $2)
       ORDER BY ord
       LIMIT ${REGISTRANT_PAGE_SIZE} OFFSET $3
     )
     SELECT ${GREX_COLUMNS}, page.total_count
     FROM page JOIN core.node n ON n.id = page.id ${GREX_JOINS}
     ORDER BY page.ord`,
    [name, genus || null, Math.max(0, Math.trunc(offset) || 0)],
  )) as unknown as (Grex & { total_count: string })[];

  return {
    results: rows.map(({ total_count, ...grex }) => grex),
    total: rows.length ? parseInt(rows[0].total_count, 10) : 0,
  };
};

// Where someone's records are now, when no record has the name asked for.
// RHS keeps people's names in ASCII and loses every accented letter, which
// core repairs where it can (meristem's word_fix): 'J.Fernández' was
// 'J.Fern\uFFFDndez', and a repair can change, or come undone, as RHS's data
// grows. So a name means whoever's name differs from it only in letters RHS
// loses (non-ASCII, U+FFFD) or that core may write for them (apostrophes):
// the one such name, or null if none or several.
export const queryRegistrantRename = async (
  name: string,
): Promise<string | null> => {
  if (!name || !/[^\x01-\x7f]|'/.test(name)) return null;

  const rows = (await queryOrThrow(
    `WITH asked AS (
       SELECT regexp_replace(
                replace(replace(replace($1, '\\', '\\\\'), '%', '\\%'), '_', '\\_'),
                '[^\\x01-\\x7f]|''', '_', 'g') AS pattern,
              regexp_replace($1, '[^\\x01-\\x7f]|''', '?', 'g') AS key
     )
     SELECT DISTINCT p.name
     FROM core.node n
     CROSS JOIN LATERAL (VALUES (n.registrant_name), (n.originator_name)) p(name)
     CROSS JOIN asked
     WHERE n.source = 'rhs'
       AND p.name LIKE asked.pattern
       AND regexp_replace(p.name, '[^\\x01-\\x7f]|''', '?', 'g') = asked.key
       AND p.name <> $1
     LIMIT 2`,
    [name],
  )) as unknown as { name: string }[];

  return rows.length === 1 ? rows[0].name : null;
};
