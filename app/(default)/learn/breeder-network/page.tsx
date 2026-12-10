import React from 'react';
import { Metadata } from 'next';

import BreederNetworkChart from 'components/viz/breeder-network/chart';
import { APP_TITLE } from 'lib/constants';

export const metadata: Metadata = {
  title: `Breeder network | Learn @ ${APP_TITLE}`,
  description:
    'Every orchid breeder in the RHS register, linked to the breeders whose hybrids they used as seed parent or pollen parent.',
};

// The chart fetches the network itself: it runs to megabytes.
export default function BreederNetwork() {
  return <BreederNetworkChart />;
}
