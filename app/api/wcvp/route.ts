import { NextResponse, type NextRequest } from 'next/server';

import { query } from 'lib/storage/pg';

// WCVP's details for a WCVP node (id K…), under WCVP's own column names,
// which the species header uses. Empty for any other node.
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');

  if (!id) {
    return NextResponse.json([], { status: 200 });
  }

  const json = await query(
    `SELECT
       substr(id, 2) AS plant_name_id,
       rank AS taxon_rank,
       authors AS taxon_authors,
       primary_author,
       first_published,
       geographic_area,
       lifeform_description,
       climate_description
     FROM core.node
     WHERE id = $1 AND source = 'wcvp'`,
    [id],
  );

  return NextResponse.json(json, { status: 200 });
}
