import { queryOrThrow } from 'lib/storage/pg';
import { Grex } from 'lib/types';

import { GREX_COLUMNS, GREX_JOINS, IS_REGISTRATION } from './core';

// Numbers for the whole of core.node: totals, the newest registrations and
// trends. Registration counts use IS_REGISTRATION, as the site's charts do.

export type RegistryOverview = {
  orchids: number;
  // By kind (lib/types.ts): species, natural, primary, complex, hybrid.
  kinds: Record<string, number>;
  registrations: number;
  intergeneric_hybrids: number;
  genera: number;
  registrants: number;
  first_registration: string | null;
  latest_registration: string | null;
  registered_this_year: number;
  registered_last_year: number;
};

export async function queryOverview(): Promise<RegistryOverview> {
  const year = new Date().getFullYear();
  const [row] = (await queryOrThrow(
    `SELECT
       count(*)::int AS orchids,
       (SELECT json_object_agg(kind, c) FROM (
         SELECT kind, count(*)::int c FROM core.node GROUP BY kind
       ) k) AS kinds,
       count(*) FILTER (WHERE ${IS_REGISTRATION})::int AS registrations,
       count(*) FILTER (WHERE n.is_intergeneric)::int AS intergeneric_hybrids,
       count(DISTINCT n.genus) FILTER (WHERE n.genus <> 'na')::int AS genera,
       count(DISTINCT n.registrant_name) FILTER (WHERE ${IS_REGISTRATION}
         AND n.registrant_name NOT IN ('', 'O/U')
         AND n.registrant_name NOT LIKE 'This is a natural hybrid%')::int AS registrants,
       to_char(min(n.registered_on), 'YYYY-MM-DD') AS first_registration,
       to_char(max(n.registered_on), 'YYYY-MM-DD') AS latest_registration,
       count(*) FILTER (WHERE extract(year FROM n.registered_on) = $1)::int AS registered_this_year,
       count(*) FILTER (WHERE extract(year FROM n.registered_on) = $1 - 1)::int AS registered_last_year
     FROM core.node n`,
    [year],
  )) as unknown as RegistryOverview[];
  return row;
}

// Registrations on or after `since` (YYYY-MM-DD), newest first. Without
// `since`, the week ending on the newest registration date (in `genus`, if
// given).
export async function queryRecent({
  genus,
  since,
  limit,
}: {
  genus?: string;
  since?: string;
  limit: number;
}): Promise<{ latest: string | null; since: string | null; results: Grex[] }> {
  const [{ latest }] = (await queryOrThrow(
    `SELECT to_char(max(n.registered_on), 'YYYY-MM-DD') AS latest
     FROM core.node n WHERE ${IS_REGISTRATION} AND ($1::text IS NULL OR n.genus = $1)`,
    [genus ?? null],
  )) as unknown as { latest: string | null }[];

  if (!latest) return { latest, since: since ?? null, results: [] };

  let from = since;
  if (!from) {
    const d = new Date(`${latest}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 6);
    from = d.toISOString().slice(0, 10);
  }

  // RHS ids are given out in order, so within a day the longest, then
  // greatest, id is the newest (as /api/date orders them).
  const results = await queryOrThrow(
    `WITH page AS (
       SELECT n.id FROM core.node n
       WHERE ${IS_REGISTRATION} AND n.registered_on >= $1::date
         AND ($2::text IS NULL OR n.genus = $2)
       ORDER BY n.registered_on DESC, length(n.id) DESC, n.id DESC
       LIMIT $3
     )
     SELECT ${GREX_COLUMNS} FROM page JOIN core.node n ON n.id = page.id ${GREX_JOINS}
     ORDER BY n.registered_on DESC, length(n.id) DESC, n.id DESC`,
    [from, genus ?? null, limit],
  );

  return { latest, since: from, results };
}

export type TrendBucket = 'year' | 'decade';

// Registrations per year or decade, optionally for one genus or person.
export async function queryTrends({
  bucket,
  genus,
  person,
}: {
  bucket: TrendBucket;
  genus?: string;
  person?: string;
}): Promise<{ period: number; count: number }[]> {
  // Fixed here, never taken from input.
  const period =
    bucket === 'decade'
      ? `(extract(decade FROM n.registered_on) * 10)::int`
      : `extract(year FROM n.registered_on)::int`;

  return (await queryOrThrow(
    `SELECT ${period} AS period, count(*)::int AS count
     FROM core.node n
     WHERE ${IS_REGISTRATION} AND n.genus <> 'na'
       AND ($1::text IS NULL OR n.genus = $1)
       AND ($2::text IS NULL OR n.registrant_name = $2 OR n.originator_name = $2)
     GROUP BY period ORDER BY period`,
    [genus ?? null, person ?? null],
  )) as unknown as { period: number; count: number }[];
}
