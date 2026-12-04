import React from 'react';

import { Name as GrexName } from 'components/grex/name';
import { makeHrefGrex } from 'components/link/grex';
import { GENUS_TO_ABBREVIATION } from 'lib/abbreviations';
import { makeHrefPeople } from 'components/link/people';
import { NodeRef, People } from 'lib/queries/errata';

import style from './style.module.scss';

export const fmt = (n: number) => n.toLocaleString('en-US');

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${fmt(n)} ${n === 1 ? one : many}`;

export const groupBy = <T, K>(items: T[], key: (item: T) => K) => {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    groups.set(k, [...(groups.get(k) ?? []), item]);
  }
  return Array.from(groups.values());
};

// "2026-12-04 01:54 UTC" from an ISO time.
export const formatCountedAt = (iso: string) =>
  `${iso.slice(0, 16).replace('T', ' ')} UTC`;

// How many characters a name takes as Name and Text show it (genus
// abbreviated), with anything shown after it.
export const nameLength = (genus: string | null, epithet: string, after = '') =>
  ((genus && GENUS_TO_ABBREVIATION[genus]) || genus || '').length +
  1 +
  epithet.length +
  after.length;

// A column width in ch that fits the longest of these lengths, so the names in
// it never wrap and the column doesn't move when a table pages. A ch (the
// width of "0") is a little wider than an average letter.
export const fitCh = (lengths: number[]) => Math.max(0, ...lengths) + 2;

// A linked name, genus abbreviated (the full name on hover). It never breaks
// across lines; a list of names wraps between them. A plain <a>, not
// next/link: a page lists hundreds, and each next/link would add its props to
// the page's payload.
export const Name = ({ grex }: { grex: NodeRef }) => (
  <a
    className={style.text}
    href={makeHrefGrex(grex)}
    title={`${grex.genus} ${grex.epithet}`}
  >
    <GrexName grex={grex} link={false} abbreviate />
  </a>
);

// "Registrant (Originator)" as the site's tables show it: the originator only
// when it differs, each linked to their page except "O/U" (unknown).
export const peopleText = ({ registrant_name: r, originator_name: o }: People) =>
  r ? (o && o !== r ? `${r} (${o})` : r) : '';

const Person = ({ people, kind }: { people: People; kind: 'registrant' | 'originator' }) => {
  const name = people[`${kind}_name`] ?? '';
  return name === 'O/U' ? (
    <>{name}</>
  ) : (
    // Registrants and originators share one page per name.
    <a href={makeHrefPeople({ registrant_name: name }, 'registrant')}>{name}</a>
  );
};

export const PeopleCell = ({ people }: { people: People }) =>
  people.registrant_name ? (
    <span className={style.text}>
      <Person people={people} kind='registrant' />
      {people.originator_name &&
        people.originator_name !== people.registrant_name && (
          <span className={style.muted}>
            {' '}
            (<Person people={people} kind='originator' />)
          </span>
        )}
    </span>
  ) : (
    <span className={style.muted}>—</span>
  );

// A name as a source wrote it, which may mean nothing on this site.
export const Text = ({
  genus,
  epithet,
}: {
  genus: string | null;
  epithet: string;
}) => (
  <span className={style.text} title={genus ? `${genus} ${epithet}` : undefined}>
    <em>{(genus && GENUS_TO_ABBREVIATION[genus]) || genus}</em> {epithet}
  </span>
);

export const Year = ({ year }: { year: number | null }) => (
  <span className={style.muted}> ({year ?? 'no date'})</span>
);

export const List = ({ items }: { items: React.ReactNode[] }) => (
  <>
    {items.map((item, i) => (
      <React.Fragment key={i}>
        {i > 0 && ', '}
        {item}
      </React.Fragment>
    ))}
  </>
);

// Items one per line.
export const Lines = ({ items }: { items: React.ReactNode[] }) => (
  <>
    {items.map((item, i) => (
      <div key={i}>{item}</div>
    ))}
  </>
);

export const Names = ({ nodes }: { nodes: NodeRef[] }) => (
  <List items={nodes.map((n) => <Name key={n.id} grex={n} />)} />
);
