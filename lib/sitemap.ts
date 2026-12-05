// The sitemaps and robots.txt name pages on the live site, wherever they're
// built.
export const SITE_URL = 'https://orchidex.org';

// One sitemap each for the site's pages, genera and people, so Search
// Console reports them apart. Orchids, species and hybrids alike, are too
// many for one file (Google allows 50,000 URLs), so they're split by the
// last digit of their id, which every id has: grex-0 has the ids ending in
// 0, and so on. That keeps each file near a tenth of them, under 50,000
// until there are about 500,000 orchids, and an orchid never moves between
// files.
export const GREX_FILES = 10;

export const SITEMAP_IDS = [
  'pages',
  'genera',
  'people',
  ...Array.from({ length: GREX_FILES }, (_, d) => `grex-${d}`),
];

export const sitemapUrl = (id: string) => `${SITE_URL}/sitemap/${id}.xml`;

// Lists every sitemap; robots.txt points here.
export const SITEMAP_INDEX_URL = `${SITE_URL}/sitemap_index.xml`;
