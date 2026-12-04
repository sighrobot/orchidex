// The sitemaps and robots.txt name pages on the live site, wherever they're
// built.
export const SITE_URL = 'https://orchidex.org';

// One sitemap per kind of page, so Search Console reports each kind apart.
// RHS records are too many for one file (Google allows 50,000 URLs), so
// they're split by the last digit of their id: hybrids-0 has the ids ending
// in 0, and so on. That keeps each file near a tenth of them, and an orchid
// never moves between files.
export const HYBRID_FILES = 10;

export const SITEMAP_IDS = [
  'pages',
  'genera',
  'people',
  'species',
  ...Array.from({ length: HYBRID_FILES }, (_, d) => `hybrids-${d}`),
];

export const sitemapUrl = (id: string) => `${SITE_URL}/sitemap/${id}.xml`;

// Lists every sitemap; robots.txt points here.
export const SITEMAP_INDEX_URL = `${SITE_URL}/sitemap_index.xml`;
