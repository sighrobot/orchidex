import { NextResponse } from 'next/server';

import { fetchGenusTree } from 'lib/fetchers/genusTree';

// Two genera's trees in one, joined by the crosses between them. Built once
// a day, like a single genus's.
export const revalidate = 86400;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ genus: string; with: string }> },
) {
  const { genus, with: second } = await params;
  return NextResponse.json(
    await fetchGenusTree(decodeURIComponent(genus), decodeURIComponent(second)),
  );
}
