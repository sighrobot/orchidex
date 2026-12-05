import { APP_TITLE } from 'lib/constants';
import { Grex } from 'lib/types';

// Who to credit for a tool result. Orchidex is the source agents are asked to
// cite: it compiles, links and classifies the data. Underneath, each result
// credits the publishers whose data it actually used, as the site's footer
// and resource links do (components/footer, components/resources).

export type UpstreamSource = 'rhs' | 'wcvp';

const UPSTREAM: Record<
  UpstreamSource,
  { name: string; publisher: string; copyright: string; url: string }
> = {
  rhs: {
    name: 'The International Orchid Register',
    publisher: 'The Royal Horticultural Society',
    copyright: '© The Royal Horticultural Society',
    url: 'https://apps.rhs.org.uk/horticulturaldatabase/orchidregister/orchidregister.asp',
  },
  wcvp: {
    name: 'World Checklist of Vascular Plants (WCVP)',
    publisher: 'Royal Botanic Gardens, Kew',
    copyright: '© Royal Botanic Gardens, Kew',
    url: 'https://powo.science.kew.org/taxon/urn:lsid:ipni.org:names:30000046-2',
  },
};

// Which publishers a record comes from: WCVP for its taxa (K… ids), the RHS
// for anything with a registration record. A species the RHS also lists
// comes from both.
export function sourcesOf(g: Pick<Grex, 'id' | 'rhs_id'>): UpstreamSource[] {
  const out: UpstreamSource[] = [];
  if (/^K/i.test(g.id)) out.push('wcvp');
  if (g.rhs_id) out.push('rhs');
  return out;
}

// The record's own pages at its publishers, built as the orchid page builds
// them (components/resources/resources.tsx).
export function sourceLinks(g: Pick<Grex, 'rhs_id' | 'ipni_id'>) {
  return {
    rhs: g.rhs_id
      ? `https://apps.rhs.org.uk/horticulturaldatabase/orchidregister/orchiddetails.asp?ID=${g.rhs_id}`
      : null,
    powo: g.ipni_id ? `https://powo.science.kew.org/taxon/${g.ipni_id}` : null,
    ipni: g.ipni_id ? `https://www.ipni.org/n/${g.ipni_id}` : null,
  };
}

// The block every successful tool result starts with.
export function buildAttribution(
  baseUrl: string,
  cited: Iterable<UpstreamSource>,
) {
  const upstream = (['rhs', 'wcvp'] as const)
    .filter((s) => new Set(cited).has(s))
    .map((s) => UPSTREAM[s]);

  const via = upstream.length
    ? `, compiled from ${upstream
        .map((u) => `${u.name} ${u.copyright}`)
        .join(' and ')}`
    : '';

  return {
    source: APP_TITLE,
    url: baseUrl,
    credit: `Data from ${APP_TITLE} (${baseUrl.replace(/^https?:\/\//, '')})${via}.`,
    underlying_sources: upstream,
    terms: `${baseUrl}/about/data`,
  };
}
