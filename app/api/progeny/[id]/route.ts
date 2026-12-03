import { NextRequest, NextResponse } from 'next/server';

import { GREX_COLUMNS, GREX_JOINS } from 'lib/queries/core';
import { query } from 'lib/storage/pg';

type Params = Promise<{ id: string }>;

const PAGE_SIZE = 100;
const MAX_PAGE_SIZE = 1000;

// Columns the progeny list can sort by. `parent_name` is the parent that
// isn't the orchid asked about.
const SORT_COLUMNS: Record<string, string> = {
  epithet: 'n.epithet',
  parent_name: `CASE WHEN n.seed_parent_epithet = (SELECT r.epithet FROM core.node r WHERE r.id = $1)
    THEN n.pollen_parent_epithet ELSE n.seed_parent_epithet END`,
  date_of_registration: 'n.registered_on',
  registrant_name: 'n.registrant_name',
  first_order_progeny_count: 'n.child_count',
};

// GET /api/progeny/:id?gens=1,3&sortBy=…&direction=…&offset=…
// The descendants in any of `gens` (children are 1; every generation if left
// out), a page at a time, as { results, total }.
export async function GET(req: NextRequest, { params }: { params: Params }) {
  const { searchParams } = req.nextUrl;
  const sortBy = searchParams.get('sortBy');
  const direction = searchParams.get('direction');
  const gens = (searchParams.get('gens') ?? '')
    .split(',')
    .map((g) => parseInt(g, 10))
    .filter((g) => g > 0);

  const limit = clampInt(searchParams.get('limit'), 1, MAX_PAGE_SIZE, PAGE_SIZE);
  const offset = clampInt(searchParams.get('offset'), 0, Number.MAX_SAFE_INTEGER, 0);

  const { id } = await params;
  // core.progeny() walks only as deep as the deepest generation asked for,
  // or the orchid's whole depth.
  const level = gens.length ? Math.max(...gens) : null;

  // Only the keys listed: a plain lookup would also find inherited names
  // like "constructor".
  const sortColumn =
    sortBy && Object.hasOwn(SORT_COLUMNS, sortBy)
      ? SORT_COLUMNS[sortBy]
      : SORT_COLUMNS.epithet;
  const sortDirection = direction === 'desc' ? 'DESC' : 'ASC';

  // The page is picked first, so the parent lookups in GREX_JOINS run only
  // for the rows returned. core.progeny() counts generations from the
  // orchid's children (1), as `gens` does; `generations` in the response
  // counts the orchid itself as 1, as this endpoint always has.
  const rows = (await query(
    `WITH page AS (
       SELECT p.id, p.generations, count(*) OVER () AS total_count,
         row_number() OVER (
           ORDER BY ${sortColumn} ${sortDirection} NULLS LAST, n.id COLLATE "C"
         ) AS ord
       FROM core.progeny($1, coalesce($2::int, (SELECT r.descendant_depth FROM core.node r WHERE r.id = $1))) p
       JOIN core.node n ON n.id = p.id
       WHERE cardinality($3::int[]) = 0 OR p.generations && $3::int[]
       ORDER BY ord
       LIMIT $4 OFFSET $5
     )
     SELECT ${GREX_COLUMNS},
       (SELECT array_agg(g + 1 ORDER BY g) FROM unnest(page.generations) g) AS generations,
       n.child_count AS first_order_progeny_count,
       page.total_count
     FROM page JOIN core.node n ON n.id = page.id ${GREX_JOINS}
     ORDER BY page.ord`,
    [id, level, gens, limit, offset],
  )) as unknown as { total_count: string }[];

  return NextResponse.json(
    {
      results: rows.map(({ total_count, ...grex }) => grex),
      total: rows.length ? parseInt(rows[0].total_count, 10) : 0,
    },
    { status: 200 },
  );
}

function clampInt(value: unknown, min: number, max: number, fallback: number) {
  const n = parseInt(String(value), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
