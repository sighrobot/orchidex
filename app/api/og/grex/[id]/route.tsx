import { ImageResponse } from 'next/og';

import {
  GREX_IMAGE_SIZE,
  GrexImage,
  hasGrexImage,
  loadGrexImageFonts,
} from 'lib/og/grex-image';
import { queryGrexTree } from 'lib/queries/grex';

type Params = Promise<{ id: string }>;

// GET /api/og/grex/:id
// A registered hybrid's preview image, 1200×630 PNG: see lib/og/grex-image.
// The grex pages link it as their og:image. Anything else is a 404.
export async function GET(_req: Request, { params }: { params: Params }) {
  const { id } = await params;
  const grex = await queryGrexTree(id);

  if (!grex || !hasGrexImage(grex)) {
    return new Response('Not found', { status: 404 });
  }

  return new ImageResponse(<GrexImage grex={grex} />, {
    ...GREX_IMAGE_SIZE,
    fonts: await loadGrexImageFonts(),
    // A registration rarely changes: a day at the edge, then a week of
    // serving the old copy while a new one renders.
    headers: {
      'cache-control':
        'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800',
    },
  });
}
