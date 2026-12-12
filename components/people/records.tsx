'use client';

import React from 'react';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  GrexTable,
  GrexTableColumn,
  GrexTableSort,
} from 'components/grex/table';
import { Empty } from 'components/report/report';
import { usePersonPages } from 'lib/hooks/usePerson';
import {
  PERSON_ROLES,
  PersonGrex,
  PersonPage,
  PersonRole,
  PersonSort,
  PersonSummary,
} from 'lib/people';

import { ROLE_LABELS } from './roles';
import style from './style.module.scss';

const ALL = 'all';

const KIND_LABELS: Record<string, string> = {
  primary: 'Primary',
  complex: 'Complex',
  hybrid: 'Hybrid, parent unknown',
  natural: 'Natural hybrid',
  species: 'Species',
  intergeneric: 'Intergeneric',
};

// The table's sort, from the query's.
const TABLE_SORT: Record<PersonSort, GrexTableSort> = {
  newest: { key: 'date', direction: 'desc' },
  oldest: { key: 'date', direction: 'asc' },
  name: { key: 'name', direction: 'asc' },
  descendants: { key: 'descendants', direction: 'desc' },
};

const DESCENDANTS: GrexTableColumn<PersonGrex>[] = [
  {
    key: 'descendants',
    label: 'Descendants',
    position: 'end',
    numeric: true,
    sortKey: 'descendants',
    mobileLabel: 'descendants',
    render: (g) =>
      g.descendant_count ? g.descendant_count.toLocaleString() : '—',
  },
];

// All their records in one table: by role, genus and kind, in any order.
export default function PeopleRecords({
  name,
  summary,
  firstPage,
}: {
  name: string;
  summary: PersonSummary;
  firstPage: PersonPage;
}) {
  const [genus, setGenus] = React.useState(ALL);
  const [role, setRole] = React.useState<PersonRole | typeof ALL>(ALL);
  const [kind, setKind] = React.useState(ALL);
  const [sort, setSort] = React.useState<PersonSort>('newest');

  const { items, total, isLoading, isLoadingMore, loadMore } = usePersonPages(
    name,
    {
      role: role === ALL ? null : role,
      genus: genus === ALL ? null : genus,
      kind: kind === ALL ? null : kind,
      sort,
    },
    firstPage,
  );
  const numLeft = total - items.length;

  const onSort = (key: string) => {
    if (key === 'date') setSort(sort === 'newest' ? 'oldest' : 'newest');
    else if (key === 'name') setSort('name');
    else if (key === 'descendants') setSort('descendants');
  };

  const kinds = [
    ...summary.kinds.map(({ kind, c }) => ({ kind, c })),
    ...(summary.intergeneric
      ? [{ kind: 'intergeneric', c: summary.intergeneric }]
      : []),
  ];

  return (
    <>
      <div className={style.filters}>
        <Select value={genus} onValueChange={setGenus}>
          <SelectTrigger aria-label='Genus' size='sm'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Every genus</SelectItem>
            {summary.genera.map(({ genus: g, c }) => (
              <SelectItem key={g} value={g}>
                <em>{g}</em> ({c.toLocaleString()})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={role}
          onValueChange={(v) => setRole(v as PersonRole | typeof ALL)}
        >
          <SelectTrigger aria-label='Role' size='sm'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Every role</SelectItem>
            {PERSON_ROLES.map((r) => (
              <SelectItem disabled={!summary.roles[r]} key={r} value={r}>
                {ROLE_LABELS[r]} ({summary.roles[r].toLocaleString()})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger aria-label='Kind' size='sm'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Every kind</SelectItem>
            {kinds.map(({ kind: k, c }) => (
              <SelectItem key={k} value={k}>
                {KIND_LABELS[k] ?? k} ({c.toLocaleString()})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {!isLoading && (
          <span className={style.count}>
            {total.toLocaleString()} {total === 1 ? 'record' : 'records'}
          </span>
        )}
      </div>

      <GrexTable
        activeRegId={name}
        columns={DESCENDANTS}
        grexes={items}
        isLoading={isLoading}
        onSort={onSort}
        people='both'
        renderEmpty={() => <Empty>No records match.</Empty>}
        sort={TABLE_SORT[sort]}
        sortKeys={{ name: 'name', date: 'date' }}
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
    </>
  );
}
