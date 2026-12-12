'use client';

import React from 'react';

import { Name } from 'components/grex/name';
import type { PersonChange } from 'lib/people';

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

// What RHS has added to, or changed in, someone's records, newest first.
export default function Changes({ data }: { data: PersonChange[] }) {
  return (
    <ol className={style.changes}>
      {data.map((change, i) => (
        <li key={`${change.record.id}-${change.at}-${i}`}>
          <time dateTime={change.at}>{change.at}</time>
          <div>
            <Name grex={change.record} />
            {change.kind === 'new' ? (
              <span className={style.muted}> · new record</span>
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
  );
}
