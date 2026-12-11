import { ABBR_TO_GENUS } from 'lib/abbreviations';
import {
  effectiveSort,
  MAX_PAGE_SIZE,
  PAGE_SIZE,
  SearchParams,
  SearchOrigin,
  SearchType,
} from 'lib/search/params';
import { queryOrThrow, queryWithSettings } from 'lib/storage/pg';
import { normalize } from 'lib/string';
import { Grex } from 'lib/types';
import { capitalize } from 'lib/utils';

import { GREX_COLUMNS, GREX_JOINS } from './core';

// Every user-supplied value goes through `add`, which returns a $n placeholder.
// Postgres rejects a query that passes a $n it never uses, so only call `add`
// for SQL that's actually included.
type AddParam = (value: unknown) => string;

// Columns compared the way core compares names (core.norm: case, accents
// and apostrophes don't matter). The rest are compared case-insensitively.
const NORMALIZED = [
  'epithet',
  'registrant_name',
  'originator_name',
  'seed_parent_epithet',
  'pollen_parent_epithet',
];

// Wrap a value in double quotes for an exact match; otherwise it's a
// "contains" match. LIKE wildcards are left alone on purpose, so `_` matches
// any one character.
function parseTerm(value: string) {
  const isExact =
    value.length > 1 && value.startsWith('"') && value.endsWith('"');
  return { isExact, raw: isExact ? value.slice(1, -1) : value };
}

function compare(left: string, term: string, isExact: boolean) {
  return isExact ? `${left} = ${term}` : `${left} LIKE '%' || ${term} || '%'`;
}

function matchColumn(
  column: string,
  value: string,
  add: AddParam,
  alias = 'n'
) {
  const normalized = NORMALIZED.includes(column);
  const { isExact, raw } = parseTerm(value);
  const left = normalized
    ? `core.norm(${alias}.${column})`
    : `lower(${alias}.${column})`;
  const term = normalized ? `core.norm(${add(raw)})` : add(raw.toLowerCase());
  return compare(left, term, isExact);
}

type Parent = { genus?: string; epithet?: string };

// A parent as the registration wrote it.
function writtenParent(
  role: 'seed' | 'pollen',
  { genus, epithet }: Parent,
  add: AddParam,
  alias: string
) {
  const conds: string[] = [];
  if (genus) {
    conds.push(matchColumn(`${role}_parent_genus`, genus, add, alias));
  }
  if (epithet) {
    conds.push(matchColumn(`${role}_parent_epithet`, epithet, add, alias));
  }
  return conds.join(' AND ');
}

// Any name core.names has for an orchid (its own, its synonyms, the spellings
// RHS used), on the row aliased `k`. Epithets are compared by name_key, so
// rank words don't matter: "villosum boxallii" finds "villosum var.
// boxallii". The key is norm(genus) and name_key(epithet), so the LIKEs on it
// follow from the conditions after them and only let its trigram index find
// the rows.
function anyName({ genus, epithet }: Parent, add: AddParam) {
  const conds: string[] = [];
  if (genus) {
    const { isExact, raw } = parseTerm(genus);
    const g = `core.norm(${add(raw)})`;
    conds.push(
      isExact ? `k.key LIKE ${g} || ' %'` : `k.key LIKE '%' || ${g} || '%'`,
      compare('core.norm(k.genus)', g, isExact)
    );
  }
  if (epithet) {
    const { isExact, raw } = parseTerm(epithet);
    const e = `core.name_key('', ${add(raw)})`;
    conds.push(
      isExact ? `k.key LIKE '% ' || ${e}` : `k.key LIKE '%' || ${e} || '%'`,
      compare(`core.name_key('', k.epithet)`, e, isExact)
    );
  }
  return `(${conds.join(' AND ')})`;
}

// Orchids with the given parents, in either direction (seed × pollen or
// pollen × seed). A parent matches by the name the registration wrote, or by
// any name of the orchid core.edge resolved it to: so a synonym finds the
// hybrids registered under the accepted name and the other way round, and a
// WCVP natural hybrid, which has no written parents, is found by its
// resolved ones. Written names still count for the few parents that never
// resolved. A parent given by genus alone is matched by the written name
// only: it would add a handful of rows for ten times the time (Phalaenopsis:
// 41,980 rows in 0.13 s; 41,990 in 1.3 s).
//
// The candidates are the orchids a parent with an epithet matches: by a scan
// of the written names, or through the names index and core.edge. Each gets a
// flag per parent and role, and is kept if one direction has both. An OR with
// an IN on the resolved children would stop Postgres scanning core.node in
// parallel.
function parentCondition(p: SearchParams, add: AddParam) {
  const parents = [
    { genus: p.g1, epithet: p.e1 },
    { genus: p.g2, epithet: p.e2 },
  ].filter((x) => x.genus || x.epithet);
  const roles = ['seed', 'pollen'] as const;
  const slots = parents.flatMap((parent, i) =>
    roles.map((role) => ({ parent, i, role, flag: `${role}${i}` }))
  );

  // With no epithet there's nothing to resolve: the written names, as before.
  if (!parents.some((x) => x.epithet)) {
    const [seed0, pollen0, seed1, pollen1] = slots.map((x) =>
      writtenParent(x.role, x.parent, add, 'n')
    );
    return parents.length === 1
      ? `((${seed0}) OR (${pollen0}))`
      : `((${seed0} AND ${pollen1}) OR (${seed1} AND ${pollen0}))`;
  }

  const written = slots.map((x) => writtenParent(x.role, x.parent, add, 'm'));
  const names = parents.map((x) => (x.epithet ? anyName(x, add) : null));
  const byWritten = written.map((w, j) => `(${w}) AS ${slots[j].flag}`);
  const byEither = slots.map(({ i, role, flag }, j) =>
    names[i]
      ? `(${written[j]}) OR (e.role = '${role}' AND k.p${i}) AS ${flag}`
      : `(${written[j]}) AS ${flag}`
  );

  const has = (flag: string) => `bool_or(c.${flag})`;
  const keep =
    parents.length === 1
      ? `${has('seed0')} OR ${has('pollen0')}`
      : `(${has('seed0')} AND ${has('pollen1')}) OR (${has('seed1')} AND ${has(
          'pollen0'
        )})`;

  return `n.id IN (
    SELECT c.id FROM (
      SELECT m.id, ${byWritten.join(', ')}
      FROM core.node m
      WHERE ${written
        .filter((_, j) => names[slots[j].i])
        .map((w) => `(${w})`)
        .join(' OR ')}
      UNION ALL
      SELECT m.id, ${byEither.join(', ')}
      FROM (
        SELECT k.node_id, ${names
          .flatMap((nm, i) => (nm ? [`bool_or(${nm}) AS p${i}`] : []))
          .join(', ')}
        FROM core.names k
        WHERE ${names.filter(Boolean).join(' OR ')}
        GROUP BY k.node_id
      ) k
      JOIN core.edge e ON e.parent_id = k.node_id
      JOIN core.node m ON m.id = e.child_id
    ) c
    GROUP BY c.id
    HAVING ${keep}
  )`;
}

// The kinds (lib/types.ts) each filter matches. Natural hybrids also count as
// primary, since every natural hybrid is a cross of two species. A grex with
// an unknown parent (kind 'hybrid') is neither primary nor complex.
const TYPE_KINDS: Record<SearchType | SearchOrigin | 'natural', string[]> = {
  species: ['species'],
  hybrid: ['natural', 'primary', 'complex', 'hybrid'],
  natural: ['natural'],
  primary: ['primary', 'natural'],
  complex: ['complex'],
};

function typeCondition(type: SearchType | SearchOrigin | 'natural') {
  return `n.kind IN (${TYPE_KINDS[type].map((k) => `'${k}'`).join(', ')})`;
}

// A genus abbreviation as the first word ("Rlc. Memoria") is searched as the
// genus it stands for. Abbreviations have three consonants in a row, which
// keeps "Lady" from being read as one.
function expandAbbreviation(q: string) {
  const [first, ...rest] = q.trim().split(/\s+/);
  const word = normalize(first).replace(/\./g, '');
  if (!/[^aeiou\s]{3}/i.test(word)) return q;
  const genus = ABBR_TO_GENUS[`${capitalize(word)}.`];
  return genus ? [genus, ...rest].join(' ') : q;
}

// core.search() groups and hashes every match; the default 2MB spills the
// broad ones ("c", "phal") to disk. 8MB keeps them in memory: phal 289 → 216
// ms. SET LOCAL, so it lasts only for the search.
const SEARCH_SETTINGS = { work_mem: '8MB' };

export type SearchResult = { results: Grex[]; total: number };

// `limit` and `offset` may come straight from a URL; they're clamped here.
// With no criteria this pages through the whole registry.
export async function searchRegistry(
  p: SearchParams,
  { limit, offset }: { limit?: unknown; offset?: unknown } = {}
): Promise<SearchResult> {
  const values: unknown[] = [];
  const add: AddParam = (value) => {
    values.push(value);
    return `$${values.length}`;
  };

  const where: string[] = [];
  let from = 'core.node n';

  if (p.q) {
    // core.search() must be called with the text as a parameter of a one-off
    // query, as here, so the planner sees it.
    from = `core.search(${add(expandAbbreviation(p.q))}) s JOIN core.node n ON n.id = s.id`;
  }

  if (p.genus) where.push(matchColumn('genus', p.genus, add));
  if (p.epithet) where.push(matchColumn('epithet', p.epithet, add));
  if (p.registrant) {
    where.push(matchColumn('registrant_name', p.registrant, add));
  }
  if (p.originator) {
    where.push(matchColumn('originator_name', p.originator, add));
  }
  if (p.g1 || p.e1 || p.g2 || p.e2) where.push(parentCondition(p, add));
  if (p.type) where.push(typeCondition(p.type));
  if (p.type === 'hybrid' && p.origin) where.push(typeCondition(p.origin));
  if (p.type === 'hybrid' && p.origin === 'primary' && p.natural) {
    where.push(typeCondition('natural'));
  }
  if (p.type === 'hybrid' && p.intergeneric) {
    where.push('n.is_intergeneric');
  }
  // As 'YYYY-MM-DD' text, so a bare year or year-month compares as before.
  const date = `to_char(n.registered_on, 'YYYY-MM-DD')`;
  if (p.from) where.push(`${date} >= ${add(p.from)}`);
  if (p.to) where.push(`${date} <= ${add(p.to)}`);

  const sort = effectiveSort(p);
  const orderBy =
    sort === 'relevance' && p.q
      ? // Best match, then the most bred from.
        `s.score DESC, n.descendant_count DESC NULLS LAST`
      : sort === 'newest'
      ? `n.registered_on DESC NULLS LAST, n.genus, n.epithet`
      : sort === 'oldest'
      ? `n.registered_on ASC NULLS LAST, n.genus, n.epithet`
      : `n.genus, n.epithet`;

  const safeLimit = clampInt(limit, 1, MAX_PAGE_SIZE, PAGE_SIZE);
  const safeOffset = clampInt(offset, 0, Number.MAX_SAFE_INTEGER, 0);

  // The page is picked first, so the parent lookups in GREX_JOINS run only
  // for the rows returned, not for every match. The id breaks ties byte-wise:
  // a broad search has tens of thousands of ties, and comparing ids by the
  // database's collation made its sort take 270 ms instead of 100.
  const sql = `
    WITH page AS (
      SELECT n.id, count(*) OVER() AS total_count,
        row_number() OVER (ORDER BY ${orderBy}, n.id COLLATE "C") AS ord
      FROM ${from}
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ord
      LIMIT ${add(safeLimit)} OFFSET ${add(safeOffset)}
    )
    SELECT ${GREX_COLUMNS}, page.total_count
    FROM page JOIN core.node n ON n.id = page.id ${GREX_JOINS}
    ORDER BY page.ord`;

  const rows = (await (p.q
    ? queryWithSettings(SEARCH_SETTINGS, sql, values)
    : queryOrThrow(sql, values))) as (Grex & { total_count: string })[];

  return {
    results: rows.map(({ total_count, ...grex }) => grex),
    // On a page past the end there are no rows to carry the count.
    total: rows.length > 0 ? parseInt(rows[0].total_count, 10) : 0,
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number) {
  const n = typeof value === 'number' ? value : parseInt(String(value), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}
