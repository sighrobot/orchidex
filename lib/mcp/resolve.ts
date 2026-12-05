import { resolveGenusName } from 'lib/queries/genera';
import { queryGrexById, queryGrexByName } from 'lib/queries/grex';
import { searchRegistry } from 'lib/queries/search';
import { Grex } from 'lib/types';

import { toSummary } from './format';
import { ToolError } from './tool';

// Turns an orchid reference into one core.node row: a node id (K… for WCVP
// species, digits for RHS records; old RHS species ids resolve to their K
// node), or "Genus epithet" compared by core.name_key (case, accents, rank
// words and × don't matter). When nothing matches exactly, the error lists
// candidates so the agent can retry with an id.

const ID = /^k?\d+$/i;

export async function resolveOrchid(ref: string): Promise<Grex> {
  const trimmed = ref.trim();

  if (ID.test(trimmed)) {
    const id = trimmed.toUpperCase();
    const [grex] = await queryGrexById(id);
    if (!grex) throw new ToolError(`No orchid has id ${id}.`);
    return grex;
  }

  const [first, ...rest] = trimmed.split(/\s+/);
  if (rest.length) {
    const grex = await queryGrexByName(resolveGenusName(first), rest.join(' '));
    if (grex) return grex;
  }

  // Nothing exact: offer the closest text matches.
  const { results } = await searchRegistry({ q: trimmed }, { limit: 10 });
  if (results.length === 0) {
    throw new ToolError(
      `No orchid matches "${trimmed}". Try search_orchids with part of the name.`,
    );
  }
  const list = results
    .map((g) => {
      const s = toSummary(g);
      return `- ${s.name} (id ${s.id}, ${s.kind ?? 'unknown kind'}${
        s.parentage ? `, ${s.parentage}` : ''
      })`;
    })
    .join('\n');
  throw new ToolError(
    `No exact match for "${trimmed}". Call again with one of these ids:\n${list}`,
  );
}
