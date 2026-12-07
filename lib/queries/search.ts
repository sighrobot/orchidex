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

// The other name a row was found by, when the name it goes by doesn't match:
// searching "bulbophyllum" finds Dendrobium bifalce as Bulbophyllum
// oncidiochilum. core.search() doesn't say which name matched, so it's looked
// up here, only for the rows on the page. The same matching as core.search():
// every word of the query as a prefix, preferring an exact name, then whole
// words, then a synonym.
//
// is_synonym only when WCVP calls the name a synonym of this taxon (an RHS
// record counts by the WCVP name it shares): never for a misapplied name, a
// spelling variant, or an illegitimate or invalid one.
function matchedNameColumn(q: string) {
  const key = `core.name_key('', ${q})`;
  return `
  CASE WHEN NOT to_tsvector('simple', core.name_key(n.genus, n.epithet))
      @@ core.prefix_query(${key}) THEN (
    SELECT json_build_object(
      'genus', k.genus, 'epithet', k.epithet, 'is_synonym', k.is_synonym)
    FROM (
      SELECT k.*, EXISTS (
        SELECT FROM core.names w
        WHERE w.node_id = k.node_id AND w.key = k.key
          AND w.source = 'wcvp' AND w.status = 'synonym'
      ) AS is_synonym
      FROM core.names k
      WHERE k.node_id = n.id AND k.words @@ core.prefix_query(${key})
    ) k
    ORDER BY k.key = ${key} DESC,
      k.words @@ plainto_tsquery('simple', ${key}) DESC,
      k.is_synonym DESC, k.source DESC, k.source_id
    LIMIT 1
  ) END AS matched_name`;
}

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
  let matchedName = '';

  if (p.q) {
    // core.search() must be called with the text as a parameter of a one-off
    // query, as here, so the planner sees it.
    const q = add(expandAbbreviation(p.q));
    from = `core.search(${q}) s JOIN core.node n ON n.id = s.id`;
    matchedName = `, ${matchedNameColumn(q)}`;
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
    SELECT ${GREX_COLUMNS}${matchedName}, page.total_count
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
