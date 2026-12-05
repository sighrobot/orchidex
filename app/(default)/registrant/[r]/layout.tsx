import { cache } from 'react';
import { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import React from 'react';

import { makeHrefPeople } from 'components/link/people';
import { APP_TITLE } from 'lib/constants';
import {
  queryRegistrantRename,
  queryRegistrantSummary,
  RegistrantSummary,
} from 'lib/queries/registrant';

export type RegistrantPageParams = Promise<{ r: string }>;

const buildDescription = (name: string, s: RegistrantSummary) => {
  const tokens: string[] = [];

  if (s.primary > 0) {
    tokens.push(`${s.primary.toLocaleString()} primary`);
  }

  if (s.intergeneric > 0) {
    tokens.push(`${s.intergeneric.toLocaleString()} intergeneric`);
  }

  const didEndThisYear = s.last_year === new Date().getFullYear();
  const timeString = didEndThisYear
    ? `Since ${s.first_year},`
    : `From ${s.first_year} to ${s.last_year},`;

  let desc = `${timeString} ${name}${
    didEndThisYear ? ' has ' : ' '
  }registered or originated ${s.total.toLocaleString()} orchid ${
    s.total === 1 ? 'hybrid' : 'hybrids'
  } in ${s.num_genera} genera`;

  if (tokens.length > 0) {
    desc += `, including ${tokens.join(' and ')}`;
  }

  return `${desc}.`;
};

export const fetchRegistrantSummary = cache(queryRegistrantSummary);
const fetchRegistrantRename = cache(queryRegistrantRename);

// No record has this name. If it is a name core has since repaired (or one
// whose repair came undone), send the reader to the name now; otherwise 404.
// Temporary, not permanent: a repair can change again as RHS's data grows,
// and a cached permanent redirect would then loop.
export const redirectOrNotFound = async (name: string): Promise<never> => {
  const renamed = await fetchRegistrantRename(name);
  if (renamed) {
    redirect(makeHrefPeople({ registrant_name: renamed }, 'registrant'));
  }
  notFound();
};

export async function generateMetadata({
  params,
}: {
  params: RegistrantPageParams;
}): Promise<Metadata> {
  const { r } = await params;
  const name = decodeURIComponent(r);
  const summary = await fetchRegistrantSummary(name);

  // Also in the page; here it runs before crawlers' responses start.
  if (summary.total === 0) {
    await redirectOrNotFound(name);
  }

  return {
    title: `${name} - ${APP_TITLE}`,
    description: buildDescription(name, summary),
  };
}

export default function RegistrantLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
