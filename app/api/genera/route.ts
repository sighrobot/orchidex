import { NextResponse } from 'next/server';

import { GENUS_TO_ABBREVIATION } from 'lib/abbreviations';
import { queryOrThrow } from 'lib/storage/pg';

// The list changes only as new genera are registered; rebuild it daily.
export const dynamic = 'force-static';
export const revalidate = 86400;

// Every genus: its name, RHS abbreviation and how many orchids it has
// (core.node: WCVP species and RHS registrations), most first.
export async function GET() {
  // Throws on a database error, so the cached list is kept, not replaced
  // with an empty one.
  const rows = (await queryOrThrow(
    `SELECT genus g, count(*)::int c
     FROM core.node
     WHERE genus <> 'na'
     GROUP BY genus
     ORDER BY c DESC, g`,
  )) as unknown as { g: string; c: number }[];

  return NextResponse.json(
    rows.map(({ g, c }) => ({ g, c, a: GENUS_TO_ABBREVIATION[g] ?? null })),
    { status: 200 },
  );
}
