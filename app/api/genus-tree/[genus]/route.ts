import { NextResponse } from 'next/server';

import { fetchGenusTree } from 'lib/fetchers/genusTree';

// A genus's whole tree, for the genus tree page to draw. Registrations
// change slowly, and the largest genera take a few seconds to gather, so
// each genus is built once a day.
export const revalidate = 86400;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ genus: string }> },
) {
  const { genus } = await params;
  return NextResponse.json(await fetchGenusTree(decodeURIComponent(genus)));
}
