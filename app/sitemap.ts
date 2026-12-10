import type { MetadataRoute } from 'next';

import { makeHrefGrex } from 'components/link/grex';
import { makeHrefPeople } from 'components/link/people';
import { GENUS_TO_ABBREVIATION } from 'lib/abbreviations';
import { fetchHybridGenera } from 'lib/fetchers/genusTree';
import { SITE_URL, SITEMAP_IDS } from 'lib/sitemap';
import { queryOrThrow } from 'lib/storage/pg';

// Served at /sitemap/<id>.xml for each id in SITEMAP_IDS, and listed by
// /sitemap_index.xml. Rebuilt daily, like the genus list, so new
// registrations appear within a day. A database error fails the rebuild and
// keeps the last good file.
export const revalidate = 86400;

const PAGES = [
  '',
  'recent',
  'search',
  'search-hybrid',
  'search-advanced',
  'about',
  'about/data',
  'learn',
  'learn/hybridize',
  'learn/genus-dominance',
  'learn/registrant-dominance',
  'learn/originator-dominance',
  'learn/breeder-network',
];

export async function generateSitemaps() {
  return SITEMAP_IDS.map((id) => ({ id }));
}

// Next writes each url into <loc> as is, so every path is percent-encoded
// here: no raw &, < or non-ASCII reaches the XML.
const entries = (paths: string[]): MetadataRoute.Sitemap =>
  paths.map((path) => ({ url: `${SITE_URL}${path}` }));

export default async function sitemap(props: {
  id: Promise<string>;
}): Promise<MetadataRoute.Sitemap> {
  const id = await props.id;

  switch (id) {
    case 'pages':
      return entries(PAGES.map((p) => `/${p}`));

    // Each genus page, which shows only genera with an abbreviation, the
    // genus's parentage page, and its genus tree if the tree can be drawn.
    case 'genera': {
      const genera = (
        (await queryOrThrow(
          `SELECT DISTINCT genus FROM core.node WHERE genus <> 'na' ORDER BY genus`,
        )) as unknown as { genus: string }[]
      )
        .map(({ genus }) => genus)
        .filter((genus) => GENUS_TO_ABBREVIATION[genus])
        .map((genus) => encodeURIComponent(genus.toLowerCase()));

      const trees = (await fetchHybridGenera(10000))
        .filter(({ genus }) => GENUS_TO_ABBREVIATION[genus])
        .map(({ genus }) => encodeURIComponent(genus.toLowerCase()));

      return entries([
        ...genera.map((g) => `/${g}`),
        ...genera.map((g) => `/learn/parentage/${g}`),
        ...trees.map((g) => `/learn/genus-tree/${g}`),
      ]);
    }

    // Everyone with a registrant page: anyone who registered or originated
    // an RHS record.
    case 'people': {
      const people = (await queryOrThrow(
        `SELECT DISTINCT p.name
         FROM core.node n
         CROSS JOIN LATERAL (VALUES (n.registrant_name), (n.originator_name)) p(name)
         WHERE n.source = 'rhs' AND p.name <> ''
         ORDER BY p.name`,
      )) as unknown as { name: string }[];

      return entries(
        people.map(({ name }) =>
          makeHrefPeople({ registrant_name: name }, 'registrant'),
        ),
      );
    }

    // Every orchid page whose id ends in the file's digit. 'na' is RHS's
    // placeholder genus; the genus list leaves it out too. Ordered by a hash
    // of the id: shuffled, so the file doesn't read as the registry in order,
    // but the same each day, so two days' files can be compared.
    default: {
      const digit = id.replace('grex-', '');
      const nodes = (await queryOrThrow(
        `SELECT id, genus, epithet
         FROM core.node
         WHERE genus <> 'na' AND right(id, 1) = $1
         ORDER BY md5(id)`,
        [digit],
      )) as unknown as { id: string; genus: string; epithet: string }[];

      // makeHrefGrex kebab-cases the name, which leaves only letters, digits
      // and hyphens; encodeURI escapes the letters outside ASCII.
      return entries(nodes.map((node) => encodeURI(makeHrefGrex(node))));
    }
  }
}
