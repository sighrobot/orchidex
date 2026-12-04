import type { MetadataRoute } from 'next';

import { makeHrefGrex } from 'components/link/grex';
import { makeHrefPeople } from 'components/link/people';
import { GENUS_TO_ABBREVIATION } from 'lib/abbreviations';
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
];

export async function generateSitemaps() {
  return SITEMAP_IDS.map((id) => ({ id }));
}

// Next writes each url into <loc> as is, so every path is percent-encoded
// here: no raw &, < or non-ASCII reaches the XML.
const entries = (paths: string[]): MetadataRoute.Sitemap =>
  paths.map((path) => ({ url: `${SITE_URL}${path}` }));

type NodeRow = { id: string; genus: string; epithet: string };

// Orchid pages from core.node. 'na' is RHS's placeholder genus; the genus
// list leaves it out too. makeHrefGrex kebab-cases the name, which leaves
// only letters, digits and hyphens; encodeURI escapes the letters outside
// ASCII.
const orchids = async (where: string, values: unknown[] = []) => {
  const nodes = (await queryOrThrow(
    `SELECT id, genus, epithet
     FROM core.node
     WHERE genus <> 'na' AND ${where}
     ORDER BY id`,
    values,
  )) as unknown as NodeRow[];

  return entries(nodes.map((node) => encodeURI(makeHrefGrex(node))));
};

export default async function sitemap(props: {
  id: Promise<string>;
}): Promise<MetadataRoute.Sitemap> {
  const id = await props.id;

  switch (id) {
    case 'pages':
      return entries(PAGES.map((p) => `/${p}`));

    // Each genus page, which shows only genera with an abbreviation, and the
    // genus's parentage page.
    case 'genera': {
      const genera = (
        (await queryOrThrow(
          `SELECT DISTINCT genus FROM core.node WHERE genus <> 'na' ORDER BY genus`,
        )) as unknown as { genus: string }[]
      )
        .map(({ genus }) => genus)
        .filter((genus) => GENUS_TO_ABBREVIATION[genus])
        .map((genus) => encodeURIComponent(genus.toLowerCase()));

      return entries([
        ...genera.map((g) => `/${g}`),
        ...genera.map((g) => `/learn/parentage/${g}`),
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

    // WCVP's accepted taxa, natural hybrids it recognises included.
    case 'species':
      return orchids(`source = 'wcvp'`);

    // RHS records whose id ends in the file's digit: grexes, and the RHS
    // synonyms and species WCVP can't settle.
    default: {
      const digit = id.replace('hybrids-', '');
      return orchids(`source = 'rhs' AND right(id, 1) = $1`, [digit]);
    }
  }
}
