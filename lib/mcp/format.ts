import { makeHrefGrex } from 'components/link/grex';
import { makeHrefPeople } from 'components/link/people';
import { abbreviationFor } from 'lib/queries/genera';
import { formatName } from 'lib/string';
import { Grex, Kind } from 'lib/types';

import { sourceLinks, sourcesOf } from './attribution';
import { MAX_OFFSET } from './tool';
import type { ToolContext } from './tool';

// The shapes MCP tools return. Rows come in the UI's `Grex` shape (empty
// strings for missing text); agents get plain names, nulls, the orchid's kind
// and a link to its page on Orchidex.

// What each kind means, for descriptions and the tool docs.
export const KIND_DESCRIPTIONS: Record<Kind, string> = {
  species: 'a wild species',
  natural: 'a natural hybrid',
  primary: 'a primary hybrid (a grex of two species)',
  complex: 'a complex hybrid (a grex with a hybrid parent)',
  hybrid: 'a hybrid with an unknown parent',
};

export type ParentRef = { id: string | null; name: string; kind: Kind | null } | null;

export type Orchid = {
  id: string;
  name: string;
  abbreviated_name: string;
  genus: string;
  epithet: string;
  kind: Kind | null;
  intergeneric: boolean;
  description: string;
  seed_parent: ParentRef;
  pollen_parent: ParentRef;
  registrant: string | null;
  originator: string | null;
  registered: string | null;
  // The RHS registration's id, when there is one (WCVP species RHS also
  // lists have one besides their K id).
  rhs_id: string | null;
  // Its page on Orchidex: the link to give when presenting it.
  url: string;
  // Its own pages at the publishers Orchidex draws on, where it has them.
  source_records: ReturnType<typeof sourceLinks>;
};

const orNull = (s?: string | null) => (s && s.trim() ? s.trim() : null);

const parent = (
  genus?: string,
  epithet?: string,
  id?: string,
  kind?: Kind | null,
): ParentRef =>
  orNull(epithet)
    ? {
        id: orNull(id),
        name: `${(genus ?? '').trim()} ${epithet!.trim()}`,
        kind: kind ?? null,
      }
    : null;

const describe = (g: Grex) => {
  const base = (g.kind && KIND_DESCRIPTIONS[g.kind]) || 'an orchid';
  return g.is_intergeneric && g.kind !== 'species' ? `${base}, intergeneric` : base;
};

// Every record a tool returns goes through toOrchid or toSummary, which
// cite its publishers for the result's attribution. `ctx` is left out only
// for text that isn't a result (error messages).
export function toOrchid(g: Grex, ctx: Pick<ToolContext, 'baseUrl' | 'cite'>): Orchid {
  ctx.cite(...sourcesOf(g));
  const name = formatName(g);
  return {
    id: g.id,
    name: name.long.full.trim(),
    abbreviated_name: name.short.full.trim(),
    genus: g.genus?.trim(),
    epithet: g.epithet?.trim(),
    kind: g.kind ?? null,
    intergeneric: !!g.is_intergeneric,
    description: describe(g),
    seed_parent: parent(
      g.seed_parent_genus,
      g.seed_parent_epithet,
      g.seed_parent_id,
      g.seed_parent_kind,
    ),
    pollen_parent: parent(
      g.pollen_parent_genus,
      g.pollen_parent_epithet,
      g.pollen_parent_id,
      g.pollen_parent_kind,
    ),
    registrant: orNull(g.registrant_name),
    originator: orNull(g.originator_name),
    registered: orNull(g.date_of_registration),
    rhs_id: g.rhs_id ?? null,
    url: `${ctx.baseUrl}${makeHrefGrex(g)}`,
    source_records: sourceLinks(g),
  };
}

// A shorter form for long lists.
export type OrchidSummary = Pick<
  Orchid,
  'id' | 'name' | 'kind' | 'registrant' | 'registered'
> & { parentage: string | null };

export function toSummary(
  g: Grex,
  ctx?: Pick<ToolContext, 'cite'>,
): OrchidSummary {
  const o = toOrchid(g, { baseUrl: '', cite: ctx?.cite ?? (() => {}) });
  return {
    id: o.id,
    name: o.name,
    kind: o.kind,
    parentage:
      o.seed_parent && o.pollen_parent
        ? `${o.seed_parent.name} × ${o.pollen_parent.name}`
        : null,
    registrant: o.registrant,
    registered: o.registered,
  };
}

export const personUrl = (baseUrl: string, name: string) =>
  `${baseUrl}${makeHrefPeople({ registrant_name: name }, 'registrant')}`;

// Genus pages exist only for genera with an RHS abbreviation (as the
// sitemap lists them); every genus has a parentage chart.
export const genusUrls = (baseUrl: string, genus: string) => {
  const slug = encodeURIComponent(genus.toLowerCase());
  return {
    url: abbreviationFor(genus) ? `${baseUrl}/${slug}` : null,
    parentage_chart_url: `${baseUrl}/learn/parentage/${slug}`,
  };
};

// Paging fields every list result carries. next_offset stops at MAX_OFFSET;
// `total` still says how many matched.
export const page = (total: number, offset: number, returned: number) => {
  const next = offset + returned;
  return {
    total,
    returned,
    offset,
    next_offset: next < total && next <= MAX_OFFSET ? next : null,
    ...(next < total && next > MAX_OFFSET && { narrow_filters_to_see_more: true }),
  };
};

export const percent = (fraction: number) =>
  Math.round(fraction * 10000) / 100;
