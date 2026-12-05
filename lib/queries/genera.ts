import { ABBR_TO_GENUS, GENUS_TO_ABBREVIATION } from 'lib/abbreviations';
import { queryOrThrow } from 'lib/storage/pg';
import { Grex } from 'lib/types';
import { capitalize } from 'lib/utils';

import { GREX_COLUMNS, GREX_JOINS, IS_REGISTRATION } from './core';

// Turns "paph", "Paph." or "PAPHIOPEDILUM" into "Paphiopedilum". Unknown
// names come back capitalized.
export function resolveGenusName(raw: string): string {
  const trimmed = raw.trim();
  const base = capitalize(trimmed.replace(/\.$/, '').toLowerCase());
  return ABBR_TO_GENUS[`${base}.`] ?? ABBR_TO_GENUS[trimmed] ?? base;
}

export const abbreviationFor = (genus: string): string | null =>
  GENUS_TO_ABBREVIATION[genus] ?? null;

export type GenusCount = {
  genus: string;
  orchids: number;
  species: number;
  registrations: number;
};

// Genera with their orchids (core.node: WCVP species and RHS records),
// largest first. `q` filters by name (contains).
export async function queryGenera(
  q: string | undefined,
  limit: number,
): Promise<{ total: number; genera: GenusCount[] }> {
  const rows = (await queryOrThrow(
    `SELECT n.genus,
       count(*)::int AS orchids,
       count(*) FILTER (WHERE n.kind = 'species')::int AS species,
       count(*) FILTER (WHERE ${IS_REGISTRATION})::int AS registrations,
       count(*) OVER ()::int AS total
     FROM core.node n
     WHERE n.genus <> 'na' AND ($1::text IS NULL OR lower(n.genus) LIKE '%' || $1 || '%')
     GROUP BY n.genus
     ORDER BY orchids DESC, n.genus
     LIMIT $2`,
    [q ? q.toLowerCase() : null, limit],
  )) as unknown as (GenusCount & { total: number })[];

  return {
    total: rows[0]?.total ?? 0,
    genera: rows.map(({ total, ...g }) => g),
  };
}

export type GenusProfile = {
  genus: string;
  orchids: number;
  // By kind (lib/types.ts): species, natural, primary, complex, hybrid.
  kinds: Record<string, number>;
  registrations: number;
  intergeneric_hybrids: number;
  first_registration: string | null;
  latest_registration: string | null;
  top_registrants: { name: string; count: number }[];
  // Orchids in this genus most used as a parent, of hybrids in any genus.
  top_parents: {
    id: string;
    name: string;
    kind: string;
    as_seed: number;
    as_pollen: number;
  }[];
  by_decade: { decade: number; count: number }[];
  recent: Grex[];
};

export async function queryGenus(genus: string): Promise<GenusProfile | null> {
  const [[summary], registrants, parents, decades, recent] = await Promise.all([
    queryOrThrow(
      `SELECT
         count(*)::int AS orchids,
         coalesce((SELECT json_object_agg(kind, c) FROM (
           SELECT kind, count(*)::int c FROM core.node WHERE genus = $1 GROUP BY kind
         ) k), '{}') AS kinds,
         count(*) FILTER (WHERE ${IS_REGISTRATION})::int AS registrations,
         count(*) FILTER (WHERE n.is_intergeneric)::int AS intergeneric_hybrids,
         to_char(min(n.registered_on), 'YYYY-MM-DD') AS first_registration,
         to_char(max(n.registered_on), 'YYYY-MM-DD') AS latest_registration
       FROM core.node n WHERE n.genus = $1`,
      [genus],
    ),
    queryOrThrow(
      `SELECT n.registrant_name AS name, count(*)::int AS count
       FROM core.node n
       WHERE n.genus = $1 AND ${IS_REGISTRATION}
         AND coalesce(n.registrant_name, '') NOT IN ('', 'O/U')
         AND n.registrant_name NOT LIKE 'This is a natural hybrid%'
       GROUP BY n.registrant_name ORDER BY count DESC, name LIMIT 10`,
      [genus],
    ),
    queryOrThrow(
      `SELECT p.id, p.genus || ' ' || p.epithet AS name, p.kind,
         count(*) FILTER (WHERE e.role = 'seed')::int AS as_seed,
         count(*) FILTER (WHERE e.role = 'pollen')::int AS as_pollen
       FROM core.node p JOIN core.edge e ON e.parent_id = p.id
       WHERE p.genus = $1
       GROUP BY p.id, p.genus, p.epithet, p.kind
       ORDER BY count(*) DESC, name LIMIT 15`,
      [genus],
    ),
    queryOrThrow(
      `SELECT (extract(decade FROM n.registered_on) * 10)::int AS decade, count(*)::int AS count
       FROM core.node n WHERE n.genus = $1 AND ${IS_REGISTRATION}
       GROUP BY decade ORDER BY decade`,
      [genus],
    ),
    queryOrThrow(
      `WITH page AS (
         SELECT n.id FROM core.node n WHERE n.genus = $1 AND ${IS_REGISTRATION}
         ORDER BY n.registered_on DESC, length(n.id) DESC, n.id DESC LIMIT 5
       )
       SELECT ${GREX_COLUMNS} FROM page JOIN core.node n ON n.id = page.id ${GREX_JOINS}
       ORDER BY n.registered_on DESC, length(n.id) DESC, n.id DESC`,
      [genus],
    ),
  ]);

  const s = summary as unknown as GenusProfile;
  if (!s?.orchids) return null;

  return {
    ...s,
    genus,
    top_registrants: registrants as unknown as GenusProfile['top_registrants'],
    top_parents: parents as unknown as GenusProfile['top_parents'],
    by_decade: decades as unknown as GenusProfile['by_decade'],
    recent,
  };
}
