import { NextRequest, NextResponse } from 'next/server';
import { query } from 'lib/storage/pg';

const select = 'SELECT registrant_name r, COUNT(*)::int c FROM rhs WHERE';
const aggr = ['GROUP BY r', 'ORDER BY c DESC'];

export async function GET(req: NextRequest) {
  const { genus } = Object.fromEntries(req.nextUrl.searchParams);

  const where = [
    "genus != 'na'",
    "epithet != ''",
    "date_of_registration != ''",
  ];

  const values: string[] = [];

  if (genus) {
    values.push(genus);
    where.push(`lower(genus) = $1`);
  }

  const sql = `${select} ${where.join(' AND ')} ${aggr.join(' ')} LIMIT 25`;

  const json = await query(sql, values);

  return NextResponse.json(json, { status: 200 });
}
