import { NextRequest, NextResponse } from 'next/server';
import { GREX_COLUMNS, GREX_JOINS } from 'lib/queries/core';
import { query } from 'lib/storage/pg';

type Params = Promise<{ id: string; level: string }>;

// Columns the progeny list can sort by. `parent_name` is sorted again on the
// client; the server only needs a stable order for it.
const SORT_COLUMNS: Record<string, string> = {
  epithet: 'epithet',
  parent_name: 'seed_parent_epithet',
  date_of_registration: 'date_of_registration',
  registrant_name: 'registrant_name',
  first_order_progeny_count: 'first_order_progeny_count',
};

export async function GET(req: NextRequest, { params }: { params: Params }) {
  const { searchParams } = req.nextUrl;
  const sortBy = searchParams.get('sortBy');
  const direction = searchParams.get('direction');

  const { id, level: l } = await params;
  const rawLevel = parseInt(l, 10);

  if (Number.isNaN(rawLevel) || rawLevel < 0) {
    return NextResponse.json([], { status: 200 });
  }

  const sortColumn = SORT_COLUMNS[sortBy ?? ''] ?? SORT_COLUMNS.epithet;
  const sortDirection = direction === 'desc' ? 'DESC' : 'ASC';

  // core.progeny() counts generations from the orchid's children (1); this
  // endpoint has always counted the orchid itself as generation 1.
  const json = await query(
    `SELECT ${GREX_COLUMNS},
       (SELECT array_agg(g + 1 ORDER BY g) FROM unnest(p.generations) g) AS generations,
       n.child_count AS first_order_progeny_count
     FROM core.progeny($1, $2) p
     JOIN core.node n ON n.id = p.id ${GREX_JOINS}
     ORDER BY ${sortColumn} ${sortDirection}, n.id
     LIMIT 10000`,
    [id, rawLevel],
  );

  return NextResponse.json(json, { status: 200 });
}
