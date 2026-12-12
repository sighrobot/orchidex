import { NextResponse } from 'next/server';

import {
  queryPersonChanges,
  queryPersonComplexity,
  queryPersonLegacy,
  queryPersonLines,
  queryPersonNetwork,
} from 'lib/queries/people';
import type { PersonSection } from 'lib/people';

type Params = Promise<{ name: string; section: string }>;

// The parts of a person's page that load after it: each a query of its own.
const SECTIONS: Record<PersonSection, (name: string) => Promise<unknown>> = {
  network: queryPersonNetwork,
  legacy: queryPersonLegacy,
  lines: queryPersonLines,
  complexity: queryPersonComplexity,
  changes: queryPersonChanges,
};

// GET /api/people/:name/:section
export async function GET(_: Request, { params }: { params: Params }) {
  const { name, section } = await params;
  const query = SECTIONS[section as PersonSection];

  if (!query) {
    return NextResponse.json({ error: 'unknown section' }, { status: 404 });
  }

  try {
    return NextResponse.json(await query(name), { status: 200 });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: 'could not read section' },
      { status: 500 },
    );
  }
}
