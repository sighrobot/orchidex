import { NextRequest, NextResponse } from 'next/server';

import { GREX_COLUMNS, GREX_JOINS, IS_REGISTRATION } from 'lib/queries/core';
import { query } from 'lib/storage/pg';

const MAX_LIMIT = 1000;

export async function GET(req: NextRequest) {
  const { limit, genus, latest } = Object.fromEntries(req.nextUrl.searchParams);

  // ?latest=1: everything registered on the newest registration date in the
  // registry (not necessarily today), in name order.
  if (latest) {
    const json = await query(
      `SELECT ${GREX_COLUMNS}
       FROM core.node n ${GREX_JOINS}
       WHERE ${IS_REGISTRATION} AND n.registered_on = (
         SELECT max(n.registered_on) FROM core.node n WHERE ${IS_REGISTRATION}
       )
       ORDER BY n.genus, n.epithet`
    );
    return NextResponse.json(json, { status: 200 });
  }

  let expr = `SELECT ${GREX_COLUMNS} FROM core.node n ${GREX_JOINS} WHERE ${IS_REGISTRATION} AND `;
  const values: unknown[] = [];
  if (genus) {
    values.push(genus);
    expr += `lower(n.genus) = $${values.length} AND `;
  }
  // RHS ids are numbers given out in order, so among one day's registrations
  // the longest, then greatest, id is the newest.
  expr += `true ORDER BY n.registered_on DESC, length(n.id) DESC, n.id DESC`;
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
