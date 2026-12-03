import { NextRequest, NextResponse } from 'next/server';

import { IS_REGISTRATION } from 'lib/queries/core';
import { query } from 'lib/storage/pg';

// Registrations per year, in a genus if given.
export async function GET(req: NextRequest) {
  const { genus } = Object.fromEntries(req.nextUrl.searchParams);
  const where = [
    IS_REGISTRATION,
    `n.genus <> 'na'`,
    `coalesce(n.registrant_name, '') <> ''`,
  ];
  const values: string[] = [];

  if (genus) {
    values.push(genus);
    where.push(`lower(n.genus) = lower($1)`);
  }

  const json = await query(
    `SELECT to_char(n.registered_on, 'YYYY') d, count(*) c
     FROM core.node n
     WHERE ${where.join(' AND ')}
     GROUP BY d ORDER BY d`,
    values,
  );

  return NextResponse.json(json, { status: 200 });
}
