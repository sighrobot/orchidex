import { NextRequest, NextResponse } from 'next/server';

import { queryOrThrow } from 'lib/storage/pg';

// Where an orchid's data came from (core.explain()). id is a node id or an
// RHS record's id.
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');

  if (!id) {
    return NextResponse.json({ error: 'id is required' }, { status: 400 });
  }

  try {
    const [row] = await queryOrThrow(`SELECT core.explain($1) AS doc`, [id]);
    const doc = (row as unknown as { doc: unknown } | undefined)?.doc;

    if (!doc) {
      return NextResponse.json({ error: 'not found' }, { status: 404 });
    }

    return NextResponse.json(doc, { status: 200 });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'could not read provenance' }, { status: 500 });
  }
}
