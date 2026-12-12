'use client';

import Link from 'next/link';
import React from 'react';

import { makeHrefPerson } from 'components/link/people';
import Loader from 'components/loader';
import { usePersonSection } from 'lib/hooks/usePerson';
import type { PersonCount } from 'lib/people';

import PeopleGraph from './graph';
import style from './style.module.scss';

const RankedList = ({
  title,
  caption,
  people,
  unit,
}: {
  title: string;
  caption: string;
  people: PersonCount[];
  unit: [string, string];
}) => (
  <section>
    <h3 className={style.sectionTitle}>{title}</h3>
    <p className={style.caption}>{caption}</p>
    {people.length === 0 ? (
      <p className={style.empty}>No one.</p>
    ) : (
      <ol className={style.ranked}>
        {people.map(({ name, c }) => (
          <li key={name}>
            <Link href={makeHrefPerson(name)} prefetch={false}>
              {name}
            </Link>
            <span className={style.count}>
              {c.toLocaleString()} {c === 1 ? unit[0] : unit[1]}
            </span>
          </li>
        ))}
      </ol>
    )}
  </section>
);

// The people around someone: who bred from their crosses, whose crosses
// they bred from, and who registered for whom.
export default function PeopleNetwork({ name }: { name: string }) {
  const { data, error, isLoading } = usePersonSection(name, 'network');

  if (isLoading) return <Loading />;
  if (error || !data)
    return <p className={style.empty}>Couldn’t load this section.</p>;

  const hasBreeders = data.built_on.length > 0 || data.built_on_by.length > 0;

  return (
    <div className={style.section}>
      {hasBreeders && (
        <>
          <h3 className={style.sectionTitle}>Breeders before and after</h3>
          <p className={style.caption}>
            Whose crosses {name} used as parents (left), and who used crosses of
            theirs as parents (right). Thicker lines are more crosses. Select a
            name to open that person’s page.
          </p>
          <PeopleGraph
            downstream={data.built_on_by}
            name={name}
            upstream={data.built_on}
          />
        </>
      )}

      <div className={style.grid}>
        <RankedList
          caption={`Breeders of hybrids with a parent from ${name}, by how many.`}
          people={data.built_on_by}
          title='Who built on their work'
          unit={['hybrid', 'hybrids']}
        />
        <RankedList
          caption={`Breeders whose hybrids ${name} used as parents, by how many of their records.`}
          people={data.built_on}
          title='Whose work they built on'
          unit={['record', 'records']}
        />
        <RankedList
          caption={`Who registered crosses that ${name} originated.`}
          people={data.registered_by}
          title='Registered their crosses'
          unit={['record', 'records']}
        />
        <RankedList
          caption={`Originators whose crosses ${name} registered.`}
          people={data.registered_for}
          title='Registered crosses for'
          unit={['record', 'records']}
        />
      </div>

      {(data.species_parents > 0 || data.unknown_originator > 0) && (
        <p className={style.note}>
          {data.species_parents > 0 &&
            `${data.records_with_species_parent.toLocaleString()} of their records have a species as a parent, from ${data.species_parents.toLocaleString()} species in all. `}
          {data.unknown_originator > 0 &&
            `RHS doesn’t know the originator of ${data.unknown_originator.toLocaleString()} of the records they registered.`}
        </p>
      )}
    </div>
  );
}

export const Loading = () => (
  <div className={style.section}>
    {Array.from({ length: 6 }, (_, i) => (
      <Loader height={16} index={i} key={i} />
    ))}
  </div>
);
