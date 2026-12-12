'use client';

import Link from 'next/link';
import React from 'react';

import { makeHrefPerson } from 'components/link/people';
import Loader from 'components/loader';
import { BarList, Empty, Panel } from 'components/report/report';
import type { PersonCount, PersonNetwork } from 'lib/people';

const People = ({
  people,
  unit,
}: {
  people: PersonCount[];
  unit: [string, string];
}) =>
  people.length === 0 ? (
    <Empty>No one.</Empty>
  ) : (
    <BarList
      bars={people.map(({ name, c }) => ({
        key: name,
        label: (
          <Link href={makeHrefPerson(name)} prefetch={false}>
            {name}
          </Link>
        ),
        value: c,
      }))}
      unit={unit}
    />
  );

// The people around someone, as panels: who bred from their crosses and
// whose crosses they bred from, then who registered for whom.
export default function NetworkPanels({
  data,
  name,
}: {
  data: PersonNetwork;
  name: string;
}) {
  return (
    <>
      <Panel
        label='Who built on their work'
        note={`Breeders of hybrids with a parent from ${name}.`}
        span={6}
      >
        <People people={data.built_on_by} unit={['hybrid', 'hybrids']} />
      </Panel>
      <Panel
        label='Whose work they built on'
        note={
          <>
            Breeders whose hybrids are parents of {name}’s records.
            {data.species_parents > 0 &&
              ` ${data.records_with_species_parent.toLocaleString()} of their records also have a species as a parent (${data.species_parents.toLocaleString()} species).`}
          </>
        }
        span={6}
      >
        <People people={data.built_on} unit={['record', 'records']} />
      </Panel>
      <Panel label='Registered their crosses' span={6}>
        <People people={data.registered_by} unit={['record', 'records']} />
      </Panel>
      <Panel
        label='Registered crosses for'
        note={
          data.unknown_originator > 0
            ? `RHS doesn’t know the originator of ${data.unknown_originator.toLocaleString()} more.`
            : undefined
        }
        span={6}
      >
        <People people={data.registered_for} unit={['record', 'records']} />
      </Panel>
    </>
  );
}

export const Loading = ({ rows = 5 }: { rows?: number }) => (
  <div>
    {Array.from({ length: rows }, (_, i) => (
      <Loader height={14} index={i} key={i} />
    ))}
  </div>
);
