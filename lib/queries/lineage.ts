import { Grex } from 'lib/types';

import { queryLimited } from './limited';
import { GREX_COLUMNS, GREX_JOINS } from './core';

// Ancestry and progeny for the MCP tools, from core.ancestry() and
// core.progeny(). Every input is a $n parameter.

// Five generations of Phal. aphrodite, the most bred-from orchid, are 6,500
// descendants in 27 ms; ten are 35,500 in 690 ms.
export const MAX_PROGENY_GENERATIONS = 5;

export type AncestorRow = Grex & {
  // Fewest generations back this ancestor appears (1 = parent).
  depth: number;
  // Share of the orchid's ancestry from this ancestor: the sum over every
  // path to it of 1/2^generations.
  contribution: number;
  // No parents on record: a species, or where the known pedigree stops.
  is_founder: boolean;
};

// Every ancestor of `id`, nearest first, then by share. Placeholder parents
// (genus 'na') are left out, so their share counts as unresolved.
export const queryAncestry = async (id: string): Promise<AncestorRow[]> =>
  (await queryLimited(
    `SELECT ${GREX_COLUMNS}, a.depth, a.contribution,
       NOT EXISTS (SELECT 1 FROM core.edge e WHERE e.child_id = n.id) AS is_founder
     FROM core.ancestry($1) a
     JOIN core.node n ON n.id = a.id ${GREX_JOINS}
     WHERE n.genus <> 'na'
     ORDER BY a.depth, a.contribution DESC, n.genus, n.epithet`,
    [id],
  )) as unknown as AncestorRow[];

export type ProgenySort = 'newest' | 'oldest' | 'name' | 'most_progeny';

// Fixed here, never taken from input.
const PROGENY_ORDER: Record<ProgenySort, string> = {
  newest: 'n.registered_on DESC NULLS LAST, n.genus, n.epithet',
  oldest: 'n.registered_on ASC NULLS LAST, n.genus, n.epithet',
  name: 'n.genus, n.epithet',
  most_progeny: 'n.child_count DESC NULLS LAST, n.registered_on DESC NULLS LAST',
};

export type ProgenyRow = Grex & {
  // The nearest generation it appears in (1 = child).
  generation: number;
  // How many hybrids have it as a parent.
  child_count: number;
};

export type ProgenyPage = {
  total: number;
  by_generation: { generation: number; count: number }[];
  results: ProgenyRow[];
};

// Descendants of `id` up to `generations` deep, each once at its nearest
// generation. The page is picked first, so the parent lookups in GREX_JOINS
// run only for the rows returned.
export async function queryProgeny(
  id: string,
  {
    generations,
    sort,
    limit,
    offset,
  }: { generations: number; sort: ProgenySort; limit: number; offset: number },
): Promise<ProgenyPage> {
  const descendants = `
    SELECT p.id, (SELECT min(g) FROM unnest(p.generations) g) AS generation
    FROM core.progeny($1, $2) p`;

  const [rows, gens] = await Promise.all([
    queryLimited(
      `WITH d AS (${descendants}), page AS (
         SELECT d.id, d.generation,
           row_number() OVER (ORDER BY d.generation, ${PROGENY_ORDER[sort]}, n.id COLLATE "C") AS ord
         FROM d JOIN core.node n ON n.id = d.id
         ORDER BY ord
         LIMIT $3 OFFSET $4
       )
       SELECT ${GREX_COLUMNS}, page.generation, coalesce(n.child_count, 0) AS child_count
       FROM page JOIN core.node n ON n.id = page.id ${GREX_JOINS}
       ORDER BY page.ord`,
      [id, generations, limit, offset],
    ),
    queryLimited(
      `WITH d AS (${descendants})
       SELECT generation, count(*)::int AS count FROM d GROUP BY generation ORDER BY generation`,
      [id, generations],
    ),
  ]);

  const by_generation = gens as unknown as ProgenyPage['by_generation'];

  return {
    total: by_generation.reduce((sum, g) => sum + g.count, 0),
    by_generation,
    results: rows as unknown as ProgenyRow[],
  };
}

export type LineageCounts = {
  child_count: number;
  descendant_count: number;
  descendant_depth: number | null;
  ancestor_count: number;
  ancestor_depth: number;
};

// The lineage numbers core.node keeps for each orchid.
export async function queryLineageCounts(id: string): Promise<LineageCounts> {
  const [row] = (await queryLimited(
    `SELECT coalesce(child_count, 0) AS child_count,
       coalesce(descendant_count, 0) AS descendant_count, descendant_depth,
       coalesce(ancestor_count, 0) AS ancestor_count,
       coalesce(ancestor_depth, 0) AS ancestor_depth
     FROM core.node WHERE id = $1`,
    [id],
  )) as unknown as LineageCounts[];
  return (
    row ?? {
      child_count: 0,
      descendant_count: 0,
      descendant_depth: 0,
      ancestor_count: 0,
      ancestor_depth: 0,
    }
  );
}
