import { ImageResponse } from 'next/og';

import {
  GREX_IMAGE_SIZE,
  GrexImage,
  hasGrexImage,
  loadGrexImageFonts,
} from 'lib/og/grex-image';
import { queryGrexTree } from 'lib/queries/grex';

type Params = Promise<{ id: string }>;

// GET /api/og/grex/:id: a registered hybrid's preview image, as a PNG.
export async function GET(_req: Request, { params }: { params: Params }) {
  const { id } = await params;
  const grex = await queryGrexTree(id);

  if (!grex || !hasGrexImage(grex)) {
    return new Response('Not found', { status: 404 });
  }

  return new ImageResponse(<GrexImage grex={grex} />, {
    ...GREX_IMAGE_SIZE,
    fonts: await loadGrexImageFonts(),
    headers: {
      'cache-control':
        'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800',
    },
  });
}
