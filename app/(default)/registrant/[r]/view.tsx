'use client';

import React from 'react';

import { Button } from '@/components/ui/button';
import { ButtonSimple } from 'components/button-simple/button-simple';
import { Padded } from 'components/container/container';
import { GrexTable } from 'components/grex/table';
import { H2 } from 'components/layout';
import { StatCard } from 'components/stat/stat';
import { Tabs } from 'components/tabs/tabs';
import VizList from 'components/viz/list';
import { useRegistrantPages } from 'lib/hooks/useRegistrant';
import type {
  GenusCount,
  RegistrantPage,
  RegistrantRole,
  RegistrantSummary,
} from 'lib/queries/registrant';
import { Grex } from 'lib/types';

import style from './style.module.scss';

const ALL = 'All genera';

type RegistrantViewProps = {
  name: string;
  summary: RegistrantSummary;
  firstPages: Record<RegistrantRole, RegistrantPage>;
};

// One tab: genera on the side, the records in the chosen one, newest first.
function RegistrantList({
  name,
  role,
  genera,
  firstPage,
}: {
  name: string;
  role: RegistrantRole;
  genera: GenusCount[];
  firstPage: RegistrantPage;
}) {
  const [genus, setGenus] = React.useState(ALL);
  const { items, total, isLoading, isLoadingMore, loadMore } =
    useRegistrantPages(name, role, genus === ALL ? null : genus, firstPage);
  const numLeft = total - items.length;

  const facets = genera
    .map(({ genus, c }) => ({ score: c, grex: { genus, epithet: '' }, id: genus }))
    .concat([
      {
        score: genera.reduce((sum, { c }) => sum + c, 0),
        grex: { genus: ALL, epithet: '' },
        id: ALL,
      },
    ]);

  return (
    <section className={style.columns}>
      <VizList
        activeId={genus}
        className={style.genusFacet}
        data={facets}
        renderField={({ grex: g = {} }) => (
          <ButtonSimple
            onClick={() => setGenus(g.genus)}
            style={{
              textOverflow: 'ellipsis',
              overflow: 'hidden',
              whiteSpace: 'nowrap',
              width: '100%',
              textAlign: 'left',
              textDecoration: 'none',
            }}
          >
            {g.genus === ALL ? g.genus : <em>{g.genus}</em>}
          </ButtonSimple>
        )}
        getCount={(d) => d.score}
        showBars={false}
      />

      <section className={style.list}>
        <GrexTable
          activeRegId={name}
          people={role === 'registrant' ? 'originator' : 'registrant'}
          grexes={items}
          isLoading={isLoading}
        />

        {numLeft > 0 && (
          <div className={style.more}>
            <Button
              className='cursor-pointer'
              disabled={isLoadingMore}
              onClick={loadMore}
              variant='outline'
            >
              {isLoadingMore
                ? 'Loading…'
                : `Show more (${numLeft.toLocaleString()} left)`}
            </Button>
          </div>
        )}
      </section>
    </section>
  );
}

export default function RegistrantView({
  name,
  summary,
  firstPages,
}: RegistrantViewProps) {
  const tab = (label: string, role: RegistrantRole) => {
    const genera = summary[`${role}_genera`];
    const count = genera.reduce((sum, { c }) => sum + c, 0);
    return {
      label,
      count,
      disabled: count === 0,
      component: () => (
        <RegistrantList
          name={name}
          role={role}
          genera={genera}
          firstPage={firstPages[role]}
        />
      ),
    };
  };

  return (
    <>
      <Padded>
        <H2>{name}</H2>

        <div className={style.quickStats}>
          <span>
            <strong>{summary.total.toLocaleString()}</strong>{' '}
            {summary.total === 1 ? 'record' : 'records'} across{' '}
            <strong>{summary.num_genera}</strong>{' '}
            {summary.num_genera === 1 ? 'genus' : 'genera'}
          </span>
        </div>
        <div className={style.quickStats}>
          First registered in <strong>{summary.first_year}</strong>
        </div>
      </Padded>

      <Tabs
        renderToSide={
          <aside className={style.sidebar}>
            {(
              [
                'seed_parent_registrants',
                'seed_parent_originators',
                'pollen_parent_registrants',
                'pollen_parent_originators',
              ] as const
            ).map((stat) => (
              <StatCard
                key={stat}
                activeId={name}
                stat={stat}
                grex={{ registrant_name: name } as Grex}
              />
            ))}
          </aside>
        }
        config={[tab('Registrant', 'registrant'), tab('Originator', 'originator')]}
      />
    </>
  );
}
