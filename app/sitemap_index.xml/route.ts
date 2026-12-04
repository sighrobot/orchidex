import { SITEMAP_IDS, sitemapUrl } from 'lib/sitemap';

// The sitemap index: one URL to submit to search engines, listing every
// sitemap app/sitemap.ts serves. Next makes no index for generateSitemaps,
// and it reserves /sitemap.xml for app/sitemap.ts, hence the name. The list
// is fixed, so the file is built once.
export const dynamic = 'force-static';

export function GET() {
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...SITEMAP_IDS.map(
      (id) => `<sitemap>\n<loc>${sitemapUrl(id)}</loc>\n</sitemap>`,
    ),
    '</sitemapindex>',
    '',
  ].join('\n');

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml' },
  });
}
