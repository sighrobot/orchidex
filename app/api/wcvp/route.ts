import { capitalize } from 'lib/utils';
import { query } from 'lib/storage/pg';
import { NextResponse, type NextRequest } from 'next/server';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.nextUrl);
  const g = searchParams.get('genus');
  const epithet = searchParams.get('epithet');
  const genus = capitalize(g);

  let q = '';
  let values: string[] = [];

  if (epithet) {
    q = `select * from wcvp where taxon_name = $1`;
    values = [
      `${genus} ${epithet
        .replace(/ var /g, ' var. ')
        .replace(/{var}/g, 'var.')
        .replace(/ subsp. /g, ' var. ')
        .replace(/{subsp.}/g, 'subsp.')
        .trim()}`,
    ];
  } else {
    q = `select
  *
from
  wcvp
where
  genus = $1
  AND taxon_rank = 'Species'
  and taxon_status = 'Accepted' ORDER BY taxon_name DESC`;
    values = [genus];
  }

  const json = await query(q, values);

  return NextResponse.json(json, { status: 200 });
}
