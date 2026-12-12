import { NextRequest, NextResponse } from 'next/server';

import { PERSON_ROLES, PERSON_SORTS, PersonRole, PersonSort } from 'lib/people';
import { queryPersonPage } from 'lib/queries/people';

type Params = Promise<{ name: string }>;

const oneOf = <T extends string>(value: string | null, values: T[]) =>
  values.includes(value as T) ? (value as T) : null;

// GET /api/people/:name?role=both|originated|registered&genus=…&kind=…&sort=…&offset=…
// One page of someone's records, as { results, total }.
export async function GET(req: NextRequest, { params }: { params: Params }) {
  const { name } = await params;
  const { searchParams } = req.nextUrl;

  try {
    const json = await queryPersonPage(name, {
      role: oneOf<PersonRole>(searchParams.get('role'), PERSON_ROLES),
      genus: searchParams.get('genus'),
      kind: searchParams.get('kind'),
      sort: oneOf<PersonSort>(searchParams.get('sort'), PERSON_SORTS),
      offset: parseInt(searchParams.get('offset') ?? '0', 10),
    });
    return NextResponse.json(json, { status: 200 });
  } catch (e) {
    // Its caller expects a page.
    console.error(e);
    return NextResponse.json({ results: [], total: 0 }, { status: 200 });
  }
}
