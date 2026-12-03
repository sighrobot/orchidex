import { cache } from 'react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import React from 'react';

import { APP_TITLE } from 'lib/constants';
import {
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
    notFound();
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
