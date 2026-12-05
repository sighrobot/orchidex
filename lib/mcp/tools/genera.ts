import {
  abbreviationFor,
  queryGenera,
  queryGenus,
  resolveGenusName,
} from 'lib/queries/genera';

import { genusUrls, toSummary } from '../format';
import { defineTool, limit, ToolError } from '../tool';

export const listGenera = defineTool({
  name: 'list_genera',
  title: 'List genera',
  description:
    'Orchid genera with how many orchids each holds (WCVP species and RHS records), how many are species, how many hybrids are registered in it, and the official RHS abbreviation (e.g. Paphiopedilum → Paph.). Largest first. Includes man-made intergeneric genera such as Rhyncholaeliocattleya. Use query to filter by name.',
  inputSchema: {
    properties: {
      query: {
        type: 'string',
        maxLength: 100,
        description: 'Only genera whose name contains this text.',
      },
      limit: limit(50, 1000),
    },
  },
  async handler({ query, limit }, ctx) {
    // Counts cover WCVP species and RHS records alike.
    ctx.cite('rhs', 'wcvp');
    const { total, genera } = await queryGenera(query, limit);
    return {
      total,
      returned: genera.length,
      genera: genera.map((g) => ({
        ...g,
        abbreviation: abbreviationFor(g.genus),
      })),
    };
  },
});

export const getGenus = defineTool({
  name: 'get_genus',
  title: 'Get genus profile',
  description:
    'Profile of one genus: orchids by kind (species, natural, primary, complex, hybrid), registrations, intergeneric hybrids, first and latest registration, registrations per decade, top registrants, the orchids most used as parents (as seed and as pollen parent) and the latest registrations. Accepts a full name or RHS abbreviation ("Phal.", "Paph").',
  inputSchema: {
    properties: {
      genus: {
        type: 'string',
        minLength: 1,
        maxLength: 100,
        description: 'Genus name or RHS abbreviation.',
      },
    },
    required: ['genus'],
  },
  async handler({ genus: raw }, ctx) {
    ctx.cite('rhs', 'wcvp');
    const genus = resolveGenusName(raw);
    const profile = await queryGenus(genus);
    if (!profile) {
      throw new ToolError(
        `No genus "${genus}". Use list_genera with a query to find the spelling.`,
      );
    }
    return {
      ...profile,
      abbreviation: abbreviationFor(genus),
      recent: profile.recent.map((g) => toSummary(g, ctx)),
      ...genusUrls(ctx.baseUrl, genus),
    };
  },
});
