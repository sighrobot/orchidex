import { NextRequest, NextResponse } from 'next/server';

import { queryGrexChild } from 'lib/queries/grex';

export async function GET(req: NextRequest) {
  const { s, p } = Object.fromEntries(req.nextUrl.searchParams);

  try {
    return NextResponse.json(await queryGrexChild(s, p), { status: 200 });
  } catch (e) {
    // Its callers expect a list.
    console.error(e);
    return NextResponse.json([], { status: 200 });
  }
}
