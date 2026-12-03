import { NextRequest, NextResponse } from 'next/server';

import { GREX_COLUMNS, GREX_JOINS } from 'lib/queries/core';
import { query } from 'lib/storage/pg';

// Every ancestor of an orchid with its share of the orchid's ancestry: the sum
// over each path to it of 1/2^generations (core.ancestry()). The orchid itself
// comes too, with a share of 1, so a species' ancestry is itself. Placeholder
// parents (genus 'na') are left out.
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.nextUrl);
  const id = searchParams.get('id');

  if (!id) {
    return NextResponse.json([], { status: 200 });
  }

  const json = await query(
    `SELECT ${GREX_COLUMNS}, a.score
     FROM (
       SELECT a.id, a.contribution AS score FROM core.ancestry($1) a
       UNION ALL
       SELECT $1, 1
     ) a
     JOIN core.node n ON n.id = a.id ${GREX_JOINS}
     WHERE n.genus <> lower(n.genus)`,
    [id],
  );

  return NextResponse.json(json, { status: 200 });
}
