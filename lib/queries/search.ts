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

const NATURAL_HYBRID_REGISTRANT = 'This is a natural hybrid';

// Columns compared the way meristem compares names (core.norm: case, accents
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
function matchColumn(column: string, value: string, add: AddParam) {
  const normalized = NORMALIZED.includes(column);
  const isExact =
    value.length > 1 && value.startsWith('"') && value.endsWith('"');
  const raw = isExact ? value.slice(1, -1) : value;
  const left = normalized ? `core.norm(n.${column})` : `lower(n.${column})`;
  const term = normalized ? `core.norm(${add(raw)})` : add(raw.toLowerCase());

  return isExact ? `${left} = ${term}` : `${left} LIKE '%' || ${term} || '%'`;
}

function parentSide(
  role: 'seed' | 'pollen',
  genus: string | undefined,
  epithet: string | undefined,
  add: AddParam
) {
  const conds: string[] = [];
  if (genus) conds.push(matchColumn(`${role}_parent_genus`, genus, add));
  if (epithet) conds.push(matchColumn(`${role}_parent_epithet`, epithet, add));
  return conds;
}

function parentCondition(p: SearchParams, add: AddParam) {
  const asListed = [
    ...parentSide('seed', p.g1, p.e1, add),
    ...parentSide('pollen', p.g2, p.e2, add),
  ];
  const reversed = [
    ...parentSide('seed', p.g2, p.e2, add),
    ...parentSide('pollen', p.g1, p.e1, add),
  ];
  return `((${asListed.join(' AND ')}) OR (${reversed.join(' AND ')}))`;
}

// SQL versions of the badge rules in components/pills/pills.tsx. One
// difference: natural hybrids also count as primary here, since every natural
// hybrid is a cross of two species.
export function typeCondition(type: SearchType | SearchOrigin | 'natural') {
  const first = (col: string) => `left(n.${col}, 1)`;
  const startsLower = (col: string) => `${first(col)} = lower(${first(col)})`;
  const present = (col: string) => `coalesce(n.${col}, '') <> ''`;

  const hasParents = `(${present('seed_parent_epithet')} AND ${present(
    'pollen_parent_epithet'
  )})`;
  // A parent recorded with an unknown character, chr(65533) "�".
  const parentIsNatural = `(${first(
    'seed_parent_epithet'
  )} = chr(65533) OR ${first('pollen_parent_epithet')} = chr(65533))`;
  const lowerEpithet = `(${startsLower('epithet')} AND ${first(
    'epithet'
  )} !~ '[0-9]')`;
  const natural = `(${first(
    'epithet'
  )} = '×' OR (${hasParents} AND (coalesce(n.registrant_name, '') = '${NATURAL_HYBRID_REGISTRANT}' OR (NOT ${parentIsNatural} AND ${lowerEpithet}))))`;
  const species = `(NOT ${hasParents} AND ${lowerEpithet} AND ${first(
    'epithet'
  )} <> '×')`;
  // RHS placeholder codes for unknown parents ("na na", "na uk").
  const isCode = (col: string) =>
    `lower(coalesce(n.${col}, '')) IN ('na', 'uk')`;
  const parentIsCode = `(${[
    'seed_parent_genus',
    'seed_parent_epithet',
    'pollen_parent_genus',
    'pollen_parent_epithet',
  ]
    .map(isCode)
    .join(' OR ')})`;
  const speciesParents = `(${hasParents} AND NOT ${parentIsNatural} AND NOT ${parentIsCode} AND ${startsLower(
    'seed_parent_epithet'
  )} AND ${startsLower('pollen_parent_epithet')})`;
  const primary = `(${natural} OR ${speciesParents})`;

  switch (type) {
    case 'species':
      return species;
    case 'hybrid':
      return `NOT ${species}`;
    case 'natural':
      return natural;
    case 'primary':
      return primary;
    // Every other hybrid: at least one parent is itself a hybrid.
    case 'complex':
      return `(NOT ${species} AND NOT ${primary})`;
  }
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
// ms in meristem's measurements. SET LOCAL, so it lasts only for the search.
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
    // query, as here, so the planner sees it (meristem docs/core-layer.md).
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
    where.push(
      `coalesce(n.seed_parent_genus, '') <> coalesce(n.pollen_parent_genus, '')`
    );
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
