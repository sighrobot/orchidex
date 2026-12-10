import React from 'react';
import { Metadata } from 'next';

import GenusTreeChart from 'components/viz/genus-tree/chart';
import NoTree from 'components/viz/genus-tree/no-tree';
import { APP_TITLE } from 'lib/constants';
import { fetchGenusTreeStats, fetchHybridGenera } from 'lib/fetchers/genusTree';
import { capitalize } from 'lib/utils';

type Params = Promise<{ genus: string }>;

// Registrations change slowly; rebuild each genus's page once a day.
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

// The page carries the genus's counts; the chart fetches the tree itself,
// which runs to megabytes for the largest genera.
export default async function GenusTree({ params }: { params: Params }) {
  const { genus } = await params;
  const stats = await fetchGenusTreeStats(decodeURIComponent(genus));

  if (stats.hybrids === 0) {
    return <NoTree genus={stats.genus} genera={await fetchHybridGenera(12)} />;
  }

  return <GenusTreeChart key={stats.genus} stats={stats} />;
}
