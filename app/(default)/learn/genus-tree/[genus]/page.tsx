import React from 'react';
import { Metadata } from 'next';

import GenusTreeChart from 'components/viz/genus-tree/chart';
import Incomplete from 'components/viz/genus-tree/incomplete';
import { APP_TITLE } from 'lib/constants';
import { fetchCompleteGenera, fetchGenusTree } from 'lib/fetchers/genusTree';
import { capitalize } from 'lib/utils';

type Params = Promise<{ genus: string }>;

// Registrations change slowly; rebuild each genus's tree once a day.
export const revalidate = 86400;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { genus: rawGenus } = await params;
  const genus = capitalize(decodeURIComponent(rawGenus));

  return {
    title: `${genus} genus tree | Learn @ ${APP_TITLE}`,
    description: `Every ${genus} hybrid and the species it descends from, each shown once, linked to its seed parent and pollen parent.`,
  };
}

export default async function GenusTree({ params }: { params: Params }) {
  const { genus } = await params;
  const data = await fetchGenusTree(decodeURIComponent(genus));

  if (data.hybrids === 0 || data.complete < data.hybrids) {
    const complete = await fetchCompleteGenera(12);
    return <Incomplete data={data} complete={complete} />;
  }

  return <GenusTreeChart key={data.genus} data={data} />;
}
