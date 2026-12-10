import { NextResponse } from 'next/server';

import { fetchBreederNetwork } from 'lib/fetchers/breederNetwork';

// Every breeder and whose plants they used, for the breeder network page to
// draw. It takes a few seconds to gather and registrations change slowly,
// so it's built once a day.
export const revalidate = 86400;

export async function GET() {
  return NextResponse.json(await fetchBreederNetwork());
}
