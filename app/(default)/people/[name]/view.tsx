'use client';

import React from 'react';

import { Padded } from 'components/container/container';
import { H2 } from 'components/layout';
import PeopleChanges from 'components/people/changes';
import GeneraOverTime from 'components/people/genera';
import PeopleLegacy from 'components/people/legacy';
import PeopleNetwork from 'components/people/network';
import PeopleRecords from 'components/people/records';
import { ROLE_COLORS, ROLE_LABELS } from 'components/people/roles';
import Timeline from 'components/people/timeline';
import { Tabs } from 'components/tabs/tabs';
import { useResolvedTheme } from 'lib/hooks/useResolvedTheme';
import { PERSON_ROLES, PersonPage, PersonSummary } from 'lib/people';

import style from './style.module.scss';

type PersonViewProps = {
  name: string;
  summary: PersonSummary;
  firstPage: PersonPage;
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export default function PersonView({
  name,
  summary,
  firstPage,
}: PersonViewProps) {
  const theme = useResolvedTheme() === 'dark' ? 'dark' : 'light';
  const years =
    summary.first_year === summary.last_year
      ? `${summary.first_year ?? ''}`
      : `${summary.first_year}–${summary.last_year}`;

  return (
    <>
      <section className={style.top}>
        <Padded>
          <H2>{name}</H2>

          <p className={style.quickStats}>
            <strong>{summary.total.toLocaleString()}</strong>{' '}
            {plural(summary.total, 'record', 'records')} across{' '}
            <strong>{summary.num_genera}</strong>{' '}
            {plural(summary.num_genera, 'genus', 'genera')}
            {summary.first_year && (
              <>
                , <strong>{years}</strong>
              </>
            )}
          </p>

          {/* What they did: also the timeline's legend. */}
          <ul className={style.roles}>
            {PERSON_ROLES.map((role) => (
              <li className={summary.roles[role] ? '' : style.none} key={role}>
                <span
                  aria-hidden
                  className={style.swatch}
                  style={{ background: ROLE_COLORS[theme][role] }}
                />
                {ROLE_LABELS[role]}
                <strong>{summary.roles[role].toLocaleString()}</strong>
              </li>
            ))}
          </ul>
        </Padded>

        <div className={style.chart}>
          <h3 className={style.chartTitle}>Registrations per year</h3>
          <Timeline years={summary.years} />
        </div>
      </section>

      <Tabs
        config={[
          {
            label: 'Records',
            count: summary.total,
            component: () => (
              <PeopleRecords
                name={name}
                summary={summary}
                firstPage={firstPage}
              />
            ),
          },
          {
            label: 'Genera',
            count: summary.num_genera,
            component: () => <GeneraOverTime summary={summary} />,
          },
          { label: 'People', component: () => <PeopleNetwork name={name} /> },
          { label: 'Legacy', component: () => <PeopleLegacy name={name} /> },
          { label: 'Changes', component: () => <PeopleChanges name={name} /> },
        ]}
      />
    </>
  );
}
