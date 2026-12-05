import { Grex } from 'lib/types';

import { queryLimited } from './limited';
import { GREX_COLUMNS, GREX_JOINS } from './core';

// Registrants (who registered a hybrid with the RHS) and originators (who
// made the cross), from core.node's RHS records. Names are free text, so the
// same person or nursery can appear under several spellings.

// Registry markers that aren't people.
const NOT_PEOPLE = ['', 'O/U', 'This is a natural hybrid'];

export type PersonMatch = {
  name: string;
  registered: number;
  originated: number;
};

// A name's words as core.search() indexes them (node_to_tsvector_idx):
// normalized by core.norm (case, accents, apostrophes), dots as spaces.
const words = (column: string) =>
  `to_tsvector('simple', core.norm(translate(${column}, '.', ' ')))`;
const BOTH_NAMES = `coalesce(n.registrant_name, '') || ' ' || coalesce(n.originator_name, '')`;

// Names with a word starting with each word of `q` ("lines" finds "Lines"
// and "R. Lines", not "Goldlines"), busiest first. The first condition is
// the one core.search() uses for people, so it runs on that index (5 ms,
// where a contains match scanned the table in 1.7 s); the other two say
// which of the record's names matched.
export const searchPeople = async (
  q: string,
  limit: number,
): Promise<PersonMatch[]> =>
  (await queryLimited(
    `WITH query AS MATERIALIZED (
       SELECT core.prefix_query(core.norm(translate($1, '.', ' '))) AS prefixes
     ), hits AS (
       SELECT n.registrant_name, n.originator_name FROM core.node n, query
       WHERE n.source = 'rhs' AND ${words(BOTH_NAMES)} @@ query.prefixes
     ), names AS (
       SELECT registrant_name AS name, 1 AS r, 0 AS o FROM hits, query
       WHERE ${words("coalesce(registrant_name, '')")} @@ query.prefixes
       UNION ALL
       SELECT originator_name, 0, 1 FROM hits, query
       WHERE ${words("coalesce(originator_name, '')")} @@ query.prefixes
     )
     SELECT name, sum(r)::int AS registered, sum(o)::int AS originated
     FROM names
     WHERE name <> ALL($2::text[]) AND name NOT LIKE 'This is a natural hybrid%'
     GROUP BY name
     ORDER BY sum(r) + sum(o) DESC, name
     LIMIT $3`,
    [q, NOT_PEOPLE, limit],
  )) as unknown as PersonMatch[];

export type PersonProfile = {
  name: string;
  registered: number;
  originated: number;
  // Both registered and originated by this person: their own crosses.
  own_crosses: number;
  primary: number;
  intergeneric: number;
  first_registration: string | null;
  latest_registration: string | null;
  genera: { genus: string; count: number }[];
  by_decade: { decade: number; count: number }[];
  // The orchids they used most often as a parent.
  favorite_parents: { id: string; name: string; kind: string; count: number }[];
  recent: Grex[];
};

const MINE = `SELECT * FROM core.node n
  WHERE n.source = 'rhs' AND (n.registrant_name = $1 OR n.originator_name = $1)`;

// Everything registered or originated under exactly `name`.
export async function queryPerson(
  name: string,
  { recentLimit }: { recentLimit: number },
): Promise<PersonProfile | null> {
  const [[summary], genera, decades, parents, recent] = await Promise.all([
    queryLimited(
      `WITH mine AS (${MINE})
       SELECT
         count(*) FILTER (WHERE registrant_name = $1)::int AS registered,
         count(*) FILTER (WHERE originator_name = $1)::int AS originated,
         count(*) FILTER (WHERE registrant_name = $1 AND originator_name = $1)::int AS own_crosses,
         count(*) FILTER (WHERE kind = 'primary')::int AS primary,
         count(*) FILTER (WHERE is_intergeneric)::int AS intergeneric,
         to_char(min(registered_on), 'YYYY-MM-DD') AS first_registration,
         to_char(max(registered_on), 'YYYY-MM-DD') AS latest_registration
       FROM mine`,
      [name],
    ),
    queryLimited(
      `WITH mine AS (${MINE})
       SELECT genus, count(*)::int AS count FROM mine
       GROUP BY genus ORDER BY count DESC, genus LIMIT 15`,
      [name],
    ),
    queryLimited(
      `WITH mine AS (${MINE})
       SELECT (extract(decade FROM registered_on) * 10)::int AS decade, count(*)::int AS count
       FROM mine WHERE registered_on IS NOT NULL
       GROUP BY decade ORDER BY decade`,
      [name],
    ),
    queryLimited(
      `WITH mine AS (${MINE})
       SELECT p.id, p.genus || ' ' || p.epithet AS name, p.kind, count(*)::int AS count
       FROM mine JOIN core.edge e ON e.child_id = mine.id JOIN core.node p ON p.id = e.parent_id
       WHERE p.genus <> 'na'
       GROUP BY p.id, p.genus, p.epithet, p.kind
       ORDER BY count DESC, name LIMIT 10`,
      [name],
    ),
    queryLimited(
      `WITH page AS (
         SELECT n.id FROM core.node n
         WHERE n.source = 'rhs' AND (n.registrant_name = $1 OR n.originator_name = $1)
         ORDER BY n.registered_on DESC NULLS LAST, n.id COLLATE "C" DESC
         LIMIT $2
       )
       SELECT ${GREX_COLUMNS} FROM page JOIN core.node n ON n.id = page.id ${GREX_JOINS}
       ORDER BY n.registered_on DESC NULLS LAST, n.id COLLATE "C" DESC`,
      [name, recentLimit],
    ),
  ]);

  const s = summary as unknown as PersonProfile;
  if (!s || s.registered + s.originated === 0) return null;

  return {
    ...s,
    name,
    genera: genera as unknown as PersonProfile['genera'],
    by_decade: decades as unknown as PersonProfile['by_decade'],
    favorite_parents: parents as unknown as PersonProfile['favorite_parents'],
    recent,
  };
}
