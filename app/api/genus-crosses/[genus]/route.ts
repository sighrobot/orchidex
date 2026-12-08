import { NextResponse } from 'next/server';

import { fetchCrossedGenera } from 'lib/fetchers/genusTree';

// The genera a genus has been crossed with, for the genus tree's second
// genus picker. Built once a day.
export const revalidate = 86400;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ genus: string }> },
) {
  const { genus } = await params;
  return NextResponse.json(await fetchCrossedGenera(decodeURIComponent(genus)));
}
