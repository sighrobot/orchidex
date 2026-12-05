import { NextRequest, NextResponse } from 'next/server';

import { IS_REGISTRATION } from 'lib/queries/core';
import { query } from 'lib/storage/pg';

// The 25 registrants with the most registrations, in a genus if given.
export async function GET(req: NextRequest) {
  const { genus } = Object.fromEntries(req.nextUrl.searchParams);
  const where = [IS_REGISTRATION, `n.genus <> 'na'`];
  const values: string[] = [];

  if (genus) {
    values.push(genus);
    where.push(`lower(n.genus) = lower($1)`);
  }

  const json = await query(
    `SELECT coalesce(n.registrant_name, '') r, count(*)::int c
     FROM core.node n
     WHERE ${where.join(' AND ')}
     GROUP BY r ORDER BY c DESC LIMIT 25`,
    values,
  );

  return NextResponse.json(json, { status: 200 });
}
