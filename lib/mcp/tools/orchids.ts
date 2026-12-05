import { ABBR_TO_GENUS, GENUS_TO_ABBREVIATION } from 'lib/abbreviations';
import { resolveGenusName } from 'lib/queries/genera';
import { queryGrexById, queryGrexChild } from 'lib/queries/grex';
import { queryLineageCounts } from 'lib/queries/lineage';
import { searchRegistry } from 'lib/queries/search';
import { SearchParams } from 'lib/search/params';
import { capitalize } from 'lib/utils';

import { page, toOrchid } from '../format';
import { resolveOrchid } from '../resolve';
import {
  DATE,
  defineTool,
  limit,
  OFFSET,
  ORCHID_REF,
  ToolError,
} from '../tool';

// Splits "Paph. Maudiae" into genus and epithet. A single word is a genus if
// it names (or abbreviates) one, otherwise an epithet.
function splitName(raw: string): { genus?: string; epithet?: string } {
  const [first, ...rest] = raw.trim().split(/\s+/);
  if (rest.length) return { genus: resolveGenusName(first), epithet: rest.join(' ') };
  const asGenus = capitalize(first.replace(/\.$/, '').toLowerCase());
  return GENUS_TO_ABBREVIATION[asGenus] || ABBR_TO_GENUS[`${asGenus}.`]
    ? { genus: resolveGenusName(first) }
    : { epithet: first };
}

const KINDS = ['species', 'hybrid', 'primary', 'complex', 'natural'] as const;

export const searchOrchids = defineTool({
  name: 'search_orchids',
  title: 'Search orchids',
  description: `Search every orchid Orchidex knows (WCVP species and RHS-registered hybrids) by name, parentage, people, type and registration date. Give at least one filter; they combine with AND. Text filters match anywhere in the field, case- and accent-insensitive; wrap a value in double quotes for an exact match (e.g. genus: "\\"Phalaenopsis\\""). Use this to find candidates, then get_orchid, get_ancestry or get_progeny with an id. Returns { total, results, next_offset }.`,
  inputSchema: {
    properties: {
      query: {
        type: 'string',
        maxLength: 200,
        description:
          'Free text over names and people, ranked by relevance. Genus abbreviations work ("paph rothsch").',
      },
      genus: { type: 'string', maxLength: 100, description: 'Genus name.' },
      epithet: {
        type: 'string',
        maxLength: 200,
        description: 'Species or grex epithet, e.g. "Maudiae".',
      },
      parent: {
        type: 'string',
        maxLength: 200,
        description:
          'A parent, as "Genus epithet", a genus, or an epithet. Matches either seed or pollen parent.',
      },
      other_parent: {
        type: 'string',
        maxLength: 200,
        description:
          'The second parent, same format. With parent, finds crosses of the two in either direction.',
      },
      registrant: {
        type: 'string',
        maxLength: 200,
        description: 'Who registered it (person or nursery).',
      },
      originator: {
        type: 'string',
        maxLength: 200,
        description: 'Who made the cross.',
      },
      kind: {
        type: 'string',
        enum: KINDS,
        description:
          'species; hybrid (any hybrid); primary (both parents species; includes natural hybrids); complex (a parent is a hybrid); natural (natural hybrid). Hybrids with an unknown parent match only hybrid.',
      },
      intergeneric: {
        type: 'boolean',
        description: 'Only hybrids whose parents are from different genera.',
      },
      registered_from: { ...DATE, description: 'Registered on or after (YYYY-MM-DD).' },
      registered_to: { ...DATE, description: 'Registered on or before (YYYY-MM-DD).' },
      sort: {
        type: 'string',
        enum: ['relevance', 'newest', 'oldest', 'name'],
        description:
          'Default: relevance with query, otherwise newest. Species have no registration date and sort last by date.',
      },
      limit: limit(25, 100),
      offset: OFFSET,
    },
  },
  async handler(a, ctx) {
    const p: SearchParams = {};
    if (a.query) p.q = a.query;
    if (a.genus) p.genus = a.genus.startsWith('"') ? a.genus : resolveGenusName(a.genus);
    if (a.epithet) p.epithet = a.epithet;
    if (a.registrant) p.registrant = a.registrant;
    if (a.originator) p.originator = a.originator;
    if (a.parent) {
      const { genus, epithet } = splitName(a.parent);
      p.g1 = genus;
      p.e1 = epithet;
    }
    if (a.other_parent) {
      const { genus, epithet } = splitName(a.other_parent);
      p.g2 = genus;
      p.e2 = epithet;
    }
    switch (a.kind) {
      case 'species':
      case 'hybrid':
        p.type = a.kind;
        break;
      case 'primary':
      case 'complex':
        p.type = 'hybrid';
        p.origin = a.kind;
        break;
      case 'natural':
        p.type = 'hybrid';
        p.origin = 'primary';
        p.natural = true;
        break;
    }
    if (a.intergeneric) {
      p.type = 'hybrid';
      p.intergeneric = true;
    }
    if (a.registered_from) p.from = a.registered_from;
    if (a.registered_to) p.to = a.registered_to;
    if (a.sort) p.sort = a.sort;

    // Every criterion but the sort. Without one this would page through the
    // whole register, which answers no question.
    const { sort, ...criteria } = p;
    if (!Object.keys(criteria).length) {
      throw new ToolError(
        'Give at least one filter (query, genus, epithet, parent, registrant, originator, kind, intergeneric or a date). To browse the newest registrations, use get_recent_registrations.',
      );
    }

    const { results, total } = await searchRegistry(p, {
      limit: a.limit,
      offset: a.offset,
    });

    return {
      ...page(total, a.offset, results.length),
      results: results.map((g) => toOrchid(g, ctx)),
    };
  },
});

export const getOrchid = defineTool({
  name: 'get_orchid',
  title: 'Get orchid',
  description:
    'Full record for one orchid species or hybrid: its kind, both parents (with their own records), registrant, originator, registration date, lineage counts (offspring, all descendants, generations of ancestry and descent), and for WCVP species the botanical details (author, native range, life form, climate). Accepts an id or a name.',
  inputSchema: {
    properties: { orchid: ORCHID_REF },
    required: ['orchid'],
  },
  async handler({ orchid }, ctx) {
    const grex = await resolveOrchid(orchid);
    const o = toOrchid(grex, ctx);

    const parentIds = [grex.seed_parent_id, grex.pollen_parent_id].filter(
      Boolean,
    ) as string[];

    const [parents, lineage] = await Promise.all([
      parentIds.length ? queryGrexById(parentIds.join(',')) : [],
      queryLineageCounts(grex.id),
    ]);
    const byId = new Map(
      parents.map((p) => [p.id, toOrchid(p, ctx)] as const),
    );
    const w = grex.wcvp;

    return {
      ...o,
      seed_parent: o.seed_parent && {
        ...o.seed_parent,
        record: (o.seed_parent.id && byId.get(o.seed_parent.id)) || null,
      },
      pollen_parent: o.pollen_parent && {
        ...o.pollen_parent,
        record: (o.pollen_parent.id && byId.get(o.pollen_parent.id)) || null,
      },
      lineage: {
        offspring: lineage.child_count,
        descendants: lineage.descendant_count,
        // null when its pedigree has a cycle.
        descendant_generations: lineage.descendant_depth,
        ancestors: lineage.ancestor_count,
        ancestor_generations: lineage.ancestor_depth,
      },
      taxonomy: w
        ? {
            wcvp_id: w.plant_name_id,
            author: w.primary_author,
            first_published: w.first_published,
            native_range: w.geographic_area,
            life_form: w.lifeform_description,
            climate: w.climate_description,
          }
        : null,
    };
  },
});

export const findCross = defineTool({
  name: 'find_cross',
  title: 'Find a cross',
  description:
    'Has this cross been registered? Looks up registered hybrids of two given parents, in either direction (seed × pollen or pollen × seed). Give the same orchid twice to look for a selfing. When nothing is registered, says so and reports how often each parent has been used, which helps judge whether the cross is novel.',
  inputSchema: {
    properties: {
      parent_a: ORCHID_REF,
      parent_b: ORCHID_REF,
    },
    required: ['parent_a', 'parent_b'],
  },
  async handler({ parent_a, parent_b }, ctx) {
    const [a, b] = await Promise.all([
      resolveOrchid(parent_a),
      resolveOrchid(parent_b),
    ]);
    const crosses = await queryGrexChild(a.id, b.id);

    const result: Record<string, unknown> = {
      parent_a: toOrchid(a, ctx),
      parent_b: toOrchid(b, ctx),
      registered: crosses.length > 0,
      crosses: crosses.map((g) => ({
        ...toOrchid(g, ctx),
        direction:
          g.seed_parent_id === a.id ? 'parent_a × parent_b' : 'parent_b × parent_a',
      })),
    };

    if (!crosses.length) {
      const [aCounts, bCounts] = await Promise.all([
        queryLineageCounts(a.id),
        queryLineageCounts(b.id),
      ]);
      result.parent_a_offspring = aCounts.child_count;
      result.parent_b_offspring = bCounts.child_count;
    }

    return result;
  },
});
