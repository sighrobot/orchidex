import { NextRequest, NextResponse } from 'next/server';
import { ID_FIELDS, SEARCH_FIELDS } from 'lib/constants';
import { query } from 'lib/storage/pg';

type Params = Promise<{ id: string; level: string }>;

// Columns the progeny list can sort by. `parent_name` is sorted again on the
// client; the server only needs a stable order for it.
const SORT_COLUMNS: Record<string, string> = {
  epithet: 'epithet',
  parent_name: 'seed_parent_epithet',
  date_of_registration: 'date_of_registration',
  registrant_name: 'registrant_name',
  first_order_progeny_count: 'first_order_progeny_count',
};

export async function GET(req: NextRequest, { params }: { params: Params }) {
  const { searchParams } = req.nextUrl;
  const sortBy = searchParams.get('sortBy');
  const direction = searchParams.get('direction');

  const { id, level: l } = await params;
  const rawLevel = parseInt(l, 10);

  if (Number.isNaN(rawLevel) || rawLevel < 0) {
    return NextResponse.json([], { status: 200 });
  }

  const level = rawLevel + 1;
  const sortColumn = SORT_COLUMNS[sortBy ?? ''] ?? SORT_COLUMNS.epithet;
  const sortDirection = direction === 'desc' ? 'DESC' : 'ASC';

  const json = await query(`
    WITH RECURSIVE progeny_tree AS (
        SELECT 
            ${ID_FIELDS.join(', ')},
            1 AS generation -- Start with the first generation
        FROM 
            rhs
        WHERE 
            id = $1

        UNION ALL

        SELECT 
            ${ID_FIELDS.map((f) => `o.${f}`).join(', ')},
            pt.generation + 1 -- Increment the generation value
        FROM 
            rhs o
        INNER JOIN 
            progeny_tree pt ON (o.seed_parent_id = pt.id OR o.pollen_parent_id = pt.id)
        WHERE
            pt.generation < $2
    )
            
    , progeny_with_count AS (
        SELECT 
            ${ID_FIELDS.map((f) => `pt.${f}`).join(', ')},
            pt.generation,
            COUNT(DISTINCT(child.id))::int AS first_order_progeny_count
        FROM 
            progeny_tree pt
        LEFT JOIN (
            SELECT id, seed_parent_id AS parent_id FROM rhs
            UNION ALL
            SELECT id, pollen_parent_id AS parent_id FROM rhs
        ) child ON child.parent_id = pt.id
        GROUP BY 
            ${ID_FIELDS.map((f) => `pt.${f}`).join(', ')},
            pt.generation
    )

    -- Combine generations and remove duplicates
    , combined_generations AS (
        SELECT
            ${ID_FIELDS.join(', ')},
            array_agg(DISTINCT generation) AS combined_generations,
            MAX(first_order_progeny_count) AS first_order_progeny_count
        FROM progeny_with_count
        GROUP BY 
            ${ID_FIELDS.join(', ')}
            
    )

    SELECT 
        ${ID_FIELDS.map((f) => `combined_generations.${f}`).join(', ')},
        combined_generations.combined_generations AS generations,
        combined_generations.first_order_progeny_count,
        ${SEARCH_FIELDS.map((f) => `rhs.${f}`).join(', ')}
    FROM 
        rhs, combined_generations
    WHERE
        rhs.id = combined_generations.id AND rhs.id != $1
    ORDER BY
        ${sortColumn} ${sortDirection}
    LIMIT
        10000
  `,
    [id, level]
  );

  return NextResponse.json(json, { status: 200 });
}
