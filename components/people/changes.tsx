'use client';

import React from 'react';

import { Name } from 'components/grex/name';
import { usePersonSection } from 'lib/hooks/usePerson';

import { Loading } from './network';
import style from './style.module.scss';

// RHS's field names, as its data has them.
const FIELD_LABELS: Record<string, string> = {
  genus: 'Genus',
  epithet: 'Epithet',
  registrant_name: 'Registrant',
  originator_name: 'Originator',
  date_of_registration: 'Registered',
  seed_parent_genus: 'Seed parent genus',
  seed_parent_epithet: 'Seed parent epithet',
  pollen_parent_genus: 'Pollen parent genus',
  pollen_parent_epithet: 'Pollen parent epithet',
  synonym_genus_name: 'RHS synonym genus',
  synonym_epithet_name: 'RHS synonym epithet',
  is_synonym: 'RHS synonym',
};

const label = (field: string) =>
  FIELD_LABELS[field] ??
  field.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

const show = (value: string | null) =>
  value === null || value === '' ? '(blank)' : String(value);

// What RHS has added to, or changed in, someone's records lately.
export default function PeopleChanges({ name }: { name: string }) {
  const { data, error, isLoading } = usePersonSection(name, 'changes');

  if (isLoading) return <Loading />;
  if (error || !data)
    return <p className={style.empty}>Couldn’t load this section.</p>;

  if (data.length === 0) {
    return (
      <p className={style.empty}>
        RHS hasn’t added or changed any of {name}’s records since Orchidex began
        tracking its changes.
      </p>
    );
  }

  return (
    <div className={style.section}>
      <p className={style.caption}>
        New records and RHS’s changes to {name}’s records since Orchidex began
        tracking them, newest first, including changes that credited a record to
        {` ${name}`} or to someone else.
      </p>
      <ol className={style.changes}>
        {data.map((change, i) => (
          <li key={`${change.record.id}-${change.at}-${i}`}>
            <time dateTime={change.at}>{change.at}</time>
            <div>
              <Name grex={change.record} />{' '}
              {change.kind === 'new' ? (
                <span>— new record</span>
              ) : (
                <dl>
                  {change.fields.map(({ field, old, new: next }) => (
                    <React.Fragment key={field}>
                      <dt>{label(field)}</dt>
                      <dd>
                        <del>{show(old)}</del> → {show(next)}
                      </dd>
                    </React.Fragment>
                  ))}
                </dl>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
