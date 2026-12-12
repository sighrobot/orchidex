import { cache } from 'react';
import { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import React from 'react';

import { makeHrefPerson } from 'components/link/people';
import { APP_TITLE } from 'lib/constants';
import type { PersonSummary } from 'lib/people';
import { queryPersonRename, queryPersonSummary } from 'lib/queries/people';

export type PersonPageParams = Promise<{ name: string }>;

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

const buildDescription = (name: string, s: PersonSummary) => {
  const originated = s.roles.both + s.roles.originated;
  const registered = s.roles.both + s.roles.registered;
  const didEndThisYear = s.last_year === new Date().getFullYear();
  const timeString = !s.first_year
    ? ''
    : didEndThisYear
      ? `Since ${s.first_year}, `
      : `From ${s.first_year} to ${s.last_year}, `;

  const roles = [
    originated > 0 &&
      `originated ${plural(originated, 'orchid hybrid', 'orchid hybrids')}`,
    registered > 0 && `registered ${registered.toLocaleString()}`,
  ].filter(Boolean);

  const tokens = [
    s.primary > 0 && `${s.primary.toLocaleString()} primary`,
    s.intergeneric > 0 && `${s.intergeneric.toLocaleString()} intergeneric`,
  ].filter(Boolean);

  let desc = `${timeString}${name}${didEndThisYear ? ' has ' : ' '}${roles.join(
    ' and ',
  )} in ${plural(s.num_genera, 'genus', 'genera')}`;

  if (tokens.length > 0) {
    desc += `, including ${tokens.join(' and ')}`;
  }

  return `${desc}.`;
};

export const fetchPersonSummary = cache(queryPersonSummary);
const fetchPersonRename = cache(queryPersonRename);

// No record has this name. If it is a name core has since repaired (or one
// whose repair came undone), send the reader to the name now; otherwise 404.
// Temporary, not permanent: a repair can change again as RHS's data grows,
// and a cached permanent redirect would then loop.
export const redirectOrNotFound = async (name: string): Promise<never> => {
  const renamed = await fetchPersonRename(name);
  if (renamed) {
    redirect(makeHrefPerson(renamed));
  }
  notFound();
};

export async function generateMetadata({
  params,
}: {
  params: PersonPageParams;
}): Promise<Metadata> {
  const { name: raw } = await params;
  const name = decodeURIComponent(raw);
  const summary = await fetchPersonSummary(name);

  // Also in the page; here it runs before crawlers' responses start.
  if (summary.total === 0) {
    await redirectOrNotFound(name);
  }

  return {
    title: `${name} - ${APP_TITLE}`,
    description: buildDescription(name, summary),
  };
}

export default function PersonLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
