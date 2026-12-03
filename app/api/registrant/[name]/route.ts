import { NextRequest, NextResponse } from 'next/server';

import { queryRegistrantPage, RegistrantRole } from 'lib/queries/registrant';

type Params = Promise<{ name: string }>;

// GET /api/registrant/:name?role=registrant|originator&genus=…&offset=…
// One page of someone's records, newest first, as { results, total }.
export async function GET(req: NextRequest, { params }: { params: Params }) {
  const { name } = await params;
  const { searchParams } = req.nextUrl;
  const role: RegistrantRole =
    searchParams.get('role') === 'originator' ? 'originator' : 'registrant';

  try {
    const json = await queryRegistrantPage(name, role, {
      genus: searchParams.get('genus'),
      offset: parseInt(searchParams.get('offset') ?? '0', 10),
    });
    return NextResponse.json(json, { status: 200 });
  } catch (e) {
    // Its caller expects a page.
    console.error(e);
    return NextResponse.json({ results: [], total: 0 }, { status: 200 });
  }
}
