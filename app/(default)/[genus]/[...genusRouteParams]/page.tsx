import { notFound, permanentRedirect } from 'next/navigation';
import React, { cache } from 'react';

import { makeHrefGrex } from 'components/link/grex';

import { Grex } from 'lib/types';
import { queryGrexById, queryGrexByName } from 'lib/queries/grex';
import GrexView from './view';

export const maybeGetGrex = cache(async function maybeGetGrex(g: string, e: string, id: string) {
  let grex: Grex | undefined;
  if (id) {
    [grex] = await queryGrexById(id);
  }
  if (!grex && g && e) {
    grex = await queryGrexByName(g, e);
  }
  return grex;
});

export type GrexPageParams = Promise<{
  genus: string;
  genusRouteParams: [string, string];
}>;

export default async function GrexPage({ params }: { params: GrexPageParams }) {
  const { genus: g, genusRouteParams } = await params;
  const [rawE, id] = genusRouteParams;
  // route params arrive percent-encoded, so multi-word epithets
  // (e.g. `Copper%20Angel`) must be decoded before querying by name
  const e = decodeURIComponent(rawE);
  const grex = await maybeGetGrex(g, e, id);

  // An old link: an RHS species' record id, now its WCVP taxon (K…).
  if (grex && id && grex.id !== id) {
    permanentRedirect(makeHrefGrex(grex));
  }

  if (!grex) {
    notFound();
  }

  return <GrexView grex={grex} />;
}
