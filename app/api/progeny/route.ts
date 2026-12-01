import { NextRequest, NextResponse } from 'next/server';
import { ID_FIELDS, SEARCH_FIELDS } from 'lib/constants';
import { query } from 'lib/storage/pg';

export async function GET(req: NextRequest) {
  const { genus, epithet } = Object.fromEntries(req.nextUrl.searchParams);

  if (!genus || !epithet) {
    return NextResponse.json([], { status: 200 });
  }

  const json = await query(
    `SELECT ${ID_FIELDS.join(', ')}, ${SEARCH_FIELDS.join(
      ', '
    )} FROM rhs WHERE (seed_parent_genus = $1 and seed_parent_epithet = $2) or (pollen_parent_genus = $1 and pollen_parent_epithet = $2)`,
    [genus, epithet]
  );

  return NextResponse.json(json, { status: 200 });
}
