import type { MetadataRoute } from 'next';

import { SITEMAP_IDS, sitemapUrl } from 'lib/sitemap';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: SITEMAP_IDS.map(sitemapUrl),
  };
}
