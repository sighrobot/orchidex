import { NextRequest, NextResponse } from 'next/server';

import { GREX_COLUMNS, GREX_JOINS } from 'lib/queries/core';
import { query } from 'lib/storage/pg';

type Params = Promise<{ id: string; level: string }>;

// At most this many descendants are returned; `total` counts them all.
const MAX_RESULTS = 10000;

// Columns the progeny list can sort by. `parent_name` is sorted again on the
// client; the server only needs a stable order for it.
const SORT_COLUMNS: Record<string, string> = {
  epithet: 'n.epithet',
  parent_name: 'n.seed_parent_epithet',
  date_of_registration: 'n.registered_on',
  registrant_name: 'n.registrant_name',
  first_order_progeny_count: 'n.child_count',
};

// GET /api/progeny/:id/by-progeny/:level?gens=1,3&sortBy=…&direction=…
// The descendants up to `level` generations down that are in any of `gens`
// (children are 1; all of them if left out), as { results, total }.
export async function GET(req: NextRequest, { params }: { params: Params }) {
  const { searchParams } = req.nextUrl;
  const sortBy = searchParams.get('sortBy');
  const direction = searchParams.get('direction');
  const gens = (searchParams.get('gens') ?? '')
    .split(',')
    .map((g) => parseInt(g, 10))
    .filter((g) => g > 0);

  const { id, level: l } = await params;
  const level = parseInt(l, 10);

  if (Number.isNaN(level) || level < 0) {
    return NextResponse.json({ results: [], total: 0 }, { status: 200 });
  }

  const sortColumn = SORT_COLUMNS[sortBy ?? ''] ?? SORT_COLUMNS.epithet;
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
       FROM core.progeny($1, $2) p
       JOIN core.node n ON n.id = p.id
       WHERE cardinality($3::int[]) = 0 OR p.generations && $3::int[]
       ORDER BY ord
       LIMIT ${MAX_RESULTS}
     )
     SELECT ${GREX_COLUMNS},
       (SELECT array_agg(g + 1 ORDER BY g) FROM unnest(page.generations) g) AS generations,
       n.child_count AS first_order_progeny_count,
       page.total_count
     FROM page JOIN core.node n ON n.id = page.id ${GREX_JOINS}
     ORDER BY page.ord`,
    [id, level, gens],
  )) as unknown as { total_count: string }[];

  return NextResponse.json(
    {
      results: rows.map(({ total_count, ...grex }) => grex),
      total: rows.length ? parseInt(rows[0].total_count, 10) : 0,
    },
    { status: 200 },
  );
}
