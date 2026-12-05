import { NextRequest, NextResponse } from 'next/server';

import { queryGrexById } from 'lib/queries/grex';

export async function GET(req: NextRequest) {
  const { id: idParam } = Object.fromEntries(req.nextUrl.searchParams);

  try {
    return NextResponse.json(await queryGrexById(idParam), { status: 200 });
  } catch (e) {
    // Its callers expect a list.
    console.error(e);
    return NextResponse.json([], { status: 200 });
  }
}
