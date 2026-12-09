import { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';

import { description, formatName } from 'lib/string';
import { makeHrefGrex } from 'components/link/grex';
import { APP_TITLE } from 'lib/constants';
import { GREX_IMAGE_SIZE, grexImageAlt, hasGrexImage } from 'lib/og/grex-image';
import { GrexPageParams, maybeGetGrex } from './page';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: GrexPageParams;
}): Promise<Metadata> {
  const { genus: g, genusRouteParams } = await params;
  const [rawE, id] = genusRouteParams;
  const e = decodeURIComponent(rawE);
  const grex = await maybeGetGrex(g, e, id);

  if (!grex) {
    notFound();
  }

  // Also in the page. Here it runs before the response starts for crawlers,
  // whose metadata Next resolves first, so they get a real 308.
  if (id && grex.id !== id) {
    permanentRedirect(makeHrefGrex(grex));
  }

  const metadata: Metadata = {
    title: `${formatName(grex).long.full} - ${APP_TITLE}`,
    description: description(grex),
  };

  // A registered hybrid's own preview image (app/api/og/grex); everything
  // else keeps the site's. Next fills in og:title and og:description from
  // the title and description above.
  if (hasGrexImage(grex)) {
    const image = {
      url: `/api/og/grex/${encodeURIComponent(grex.id)}`,
      ...GREX_IMAGE_SIZE,
      alt: grexImageAlt(grex),
    };
    metadata.openGraph = { images: [image] };
    metadata.twitter = { card: 'summary_large_image', images: [image] };
  }

  return metadata;
}

export default function GrexLayout({ children }) {
  return <>{children}</>;
}
