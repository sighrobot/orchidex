import React from 'react';

import { queryPersonPage } from 'lib/queries/people';

import {
  fetchPersonSummary,
  PersonPageParams,
  redirectOrNotFound,
} from './layout';
import PersonView from './view';

export default async function PersonPage({
  params,
}: {
  params: PersonPageParams;
}) {
  const { name: raw } = await params;
  const name = decodeURIComponent(raw);

  // The summary and the records' first page render on the server; the
  // other sections load as their tabs open.
  const [summary, firstPage] = await Promise.all([
    fetchPersonSummary(name),
    queryPersonPage(name),
  ]);

  // No one by that name has registered or originated anything.
  if (summary.total === 0) {
    await redirectOrNotFound(name);
  }

  return <PersonView name={name} summary={summary} firstPage={firstPage} />;
}
