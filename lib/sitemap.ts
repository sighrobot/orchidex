// The sitemaps and robots.txt name pages on the live site, wherever they're
// built.
export const SITE_URL = 'https://orchidex.org';

// Sitemap 0 lists the site's pages, genera and people. Sitemaps 1 to 10 list
// the orchids by the last digit of their id (sitemap 1 has the ids ending in
// 0, and so on), which every id has: about a tenth each, so each file stays
// under Google's 50,000 URLs until there are about 500,000 orchids, and an
// orchid never moves between files.
export const SITEMAP_IDS = Array.from({ length: 11 }, (_, id) => id);

export const sitemapUrl = (id: number) => `${SITE_URL}/sitemap/${id}.xml`;
