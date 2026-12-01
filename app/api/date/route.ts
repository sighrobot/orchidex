import { ID_FIELDS, SEARCH_FIELDS } from 'lib/constants';
import { NextRequest, NextResponse } from 'next/server';
import { query } from 'lib/storage/pg';

const MAX_LIMIT = 1000;

export async function GET(req: NextRequest) {
  const { limit, genus, latest } = Object.fromEntries(req.nextUrl.searchParams);

  // ?latest=1: everything registered on the newest registration date in the
  // registry (not necessarily today), in name order.
  if (latest) {
    const json = await query(
      `SELECT ${ID_FIELDS.join(', ')}, ${SEARCH_FIELDS.join(', ')}
       FROM rhs
       WHERE epithet != '' AND date_of_registration = (
         SELECT max(date_of_registration) FROM rhs
         WHERE epithet != '' AND date_of_registration != ''
       )
       ORDER BY genus, epithet`
    );
    return NextResponse.json(json, { status: 200 });
  }

  let expr = `SELECT ${ID_FIELDS.join(', ')}, ${SEARCH_FIELDS.join(
    ', '
  )} FROM rhs WHERE epithet != '' AND `;

  const values: unknown[] = [];

  if (genus) {
    values.push(genus);
    expr += `lower(genus) = $${values.length} AND `;
  }

  expr += `date_of_registration != '' ORDER BY date_of_registration DESC, id::int DESC`;

  const n = parseInt(limit, 10);
  values.push(Number.isFinite(n) ? Math.min(MAX_LIMIT, Math.max(1, n)) : 100);
  expr += ` LIMIT $${values.length}`;

  const json = await query(expr, values);

  let last7Days = json;

  if (!genus && json?.[0]) {
    const aWeekBefore = new Date(`${json[0].date_of_registration}T00:00:00`);
    aWeekBefore.setDate(aWeekBefore.getDate() - 8);

    last7Days = json.filter((j) => {
      return new Date(`${j.date_of_registration}T00:00:00`) > aWeekBefore;
    });
  }

  return NextResponse.json(last7Days, { status: 200 });
}
