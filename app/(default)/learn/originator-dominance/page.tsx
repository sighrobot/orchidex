import React from 'react';
import { Metadata } from 'next';

import DominanceChart from 'components/viz/dominance/chart';
import { APP_TITLE } from 'lib/constants';
import { fetchDominance } from 'lib/fetchers/dominance';

// Registrations change slowly; rebuild the counts once a day.
export const revalidate = 86400;

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: `Originator dominance - Learn | ${APP_TITLE}`,
    description: `A visualization depicting the dominance over time of people and
            organizations who originate orchid hybrids registered with the Royal
            Horticultural Society.`,
  };
}

export default async function OriginatorDominance() {
  const data = await fetchDominance('originator');

  return (
    <DominanceChart
      data={data}
      kind='originator'
      title='Originator dominance'
    />
  );
}
