import React from 'react';

import { queryRegistrantPage } from 'lib/queries/registrant';

import {
  fetchRegistrantSummary,
  redirectOrNotFound,
  RegistrantPageParams,
} from './layout';
import RegistrantView from './view';

export default async function RegistrantPage({
  params,
}: {
  params: RegistrantPageParams;
}) {
  const { r } = await params;
  const name = decodeURIComponent(r);

  // The first page of each tab renders on the server; the rest load as asked.
  const [summary, registrations, originations] = await Promise.all([
    fetchRegistrantSummary(name),
    queryRegistrantPage(name, 'registrant'),
    queryRegistrantPage(name, 'originator'),
  ]);

  // No one by that name has registered or originated anything.
  if (summary.total === 0) {
    await redirectOrNotFound(name);
  }

  return (
    <RegistrantView
      name={name}
      summary={summary}
      firstPages={{ registrant: registrations, originator: originations }}
    />
  );
}
