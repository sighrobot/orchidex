import { NextRequest, NextResponse } from 'next/server';

import { query } from 'lib/storage/pg';

type Params = Promise<{ id: string }>;

// How many generations of descendants an orchid has, counting itself as the
// first: core.node.descendant_depth + 1. Null when its pedigree has a cycle.
export async function GET(req: NextRequest, { params }: { params: Params }) {
  const { id } = await params;

  const json = await query(
    `SELECT descendant_depth + 1 AS deepest_generation FROM core.node WHERE id = $1`,
    [id],
  );

  return NextResponse.json(json, { status: 200 });
}
