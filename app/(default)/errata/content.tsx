import React from 'react';

import {
  DatedRef,
  Errata,
  NodeRef,
  OpenParentRef,
  ParentReason,
  People,
  UnlinkedSpecies,
} from 'lib/queries/errata';

import {
  fitCh,
  fmt,
  groupBy,
  Lines,
  List,
  Name,
  nameLength,
  Names,
  PeopleCell,
  peopleText,
  Text,
  Year,
} from './components';
import { Table } from './table';
import style from './style.module.scss';

// What each errata section (lib/errata.ts) counts and shows, by id.
export type ErrataContent = {
  count: (e: Errata) => number;
  body: (e: Errata) => React.ReactNode;
};

const parentText = (r: OpenParentRef) => `${r.parent_genus} ${r.parent_epithet}`;

const refsBy = (e: Errata, reason: ParentReason) =>
  e.parentRefs.filter((r) => r.reason === reason);

// Grouped by the parent's text, most children first.
const byParent = (refs: OpenParentRef[]) =>
  groupBy(refs, parentText).sort((a, b) => b.length - a.length);

// One row per child, its parents as written.
const childRows = (refs: OpenParentRef[]) =>
  groupBy(refs, (r) => r.child.id).map((g) => [
    <Name key='n' grex={g[0].child} />,
    <List
      key='p'
      items={[...g]
        .sort((a, b) => (a.role === 'seed' ? -1 : 1))
        .map((r) => (
          <span key={r.role}>
            <Text genus={r.parent_genus} epithet={r.parent_epithet} />
            <span className={style.muted}> ({r.role})</span>
          </span>
        ))}
    />,
  ]);

// A table whose first column holds names: that column fits the longest of
// them, and the second takes the rest. It scrolls once the second would be
// narrower than its longest item (`rest`, lengths of what can't wrap), or
// 24ch.
const namesFirst = (lengths: number[], rest: number[] = []) => {
  const w = fitCh(lengths);
  return {
    widths: [`${w}ch`, null],
    minWidth: `${w + Math.max(24, fitCh(rest))}ch`,
  };
};

const parentLength = (r: OpenParentRef) =>
  nameLength(r.parent_genus, r.parent_epithet, ` (${r.role})`);

const childLength = (r: OpenParentRef) =>
  nameLength(r.child.genus, r.child.epithet);

const parentSection = (
  reason: ParentReason,
  table: (refs: OpenParentRef[]) => React.ReactNode = (refs) => (
    <Table
      {...namesFirst(refs.map(childLength), refs.map(parentLength))}
      head={['Record', 'Parents as written']}
      rows={childRows(refs)}
    />
  ),
): ErrataContent => ({
  count: (e) => refsBy(e, reason).length,
  body: (e) => table(refsBy(e, reason)),
});

// One row per name that means more than one orchid: each name the RHS has
// registered more than once, and each other parent name that can't be
// resolved for that reason (a species name WCVP uses for several taxa). With
// the orchids it could mean and the progeny that name it as a parent.
type RepeatedRow = {
  genus: string;
  epithet: string;
  // People only for registrations: not for WCVP taxa.
  records: (DatedRef & Partial<People>)[];
  progeny: NodeRef[];
};

const repeatedRows = (e: Errata): RepeatedRow[] => {
  const rows = new Map<string, RepeatedRow>();
  for (const r of e.repeated) {
    rows.set(`${r.genus} ${r.epithet}`, { ...r, progeny: [] });
  }
  for (const ref of refsBy(e, 'ambiguous')) {
    const key = parentText(ref);
    const row: RepeatedRow = rows.get(key) ?? {
      genus: ref.parent_genus,
      epithet: ref.parent_epithet,
      records: ref.candidates,
      progeny: [],
    };
    row.progeny.push(ref.child);
    rows.set(key, row);
  }
  return Array.from(rows.values()).sort(
    (a, b) =>
      b.progeny.length - a.progeny.length ||
      `${a.genus} ${a.epithet}`.localeCompare(`${b.genus} ${b.epithet}`),
  );
};

// The Candidates column's width in ch (see fitCh).
const candidatesWidth = (rows: RepeatedRow[]) =>
  fitCh(
    rows.flatMap((r) => [
      nameLength(r.genus, r.epithet, ':'),
      ...r.records.map((g) =>
        nameLength(
          g.genus,
          g.epithet,
          g.id.startsWith('K') ? '' : ` (${g.year ?? 'no date'})`,
        ),
      ),
    ]),
  );

// Record (fits its names), Candidates when there are any (fits theirs), and a
// narrow Children count. The names column without candidates takes the rest.
const speciesWidths = (rows: UnlinkedSpecies[]) => {
  const record = fitCh(rows.map((s) => nameLength(s.genus, s.epithet)));
  const candidates = fitCh(
    rows.flatMap((s) => s.candidates.map((c) => nameLength(c.genus, c.epithet))),
  );
  return rows.some((s) => s.candidates.length > 0)
    ? {
        widths: [`${record}ch`, null, '10ch'],
        minWidth: `${record + candidates + 10}ch`,
      }
    : { widths: [null, '10ch'], minWidth: `${record + 10}ch` };
};

export const ERRATA_CONTENT: Record<string, ErrataContent> = {
  'unknown-parents': parentSection(
    'unmatched',
    (refs) => (
      <Table
        {...namesFirst(
          refs.map((r) => nameLength(r.parent_genus, r.parent_epithet)),
          refs.map(childLength),
        )}
        head={['Parent as written', 'Children']}
        rows={byParent(refs).map((g) => [
          <Text key='t' genus={g[0].parent_genus} epithet={g[0].parent_epithet} />,
          <Names key='k' nodes={g.map((r) => r.child)} />,
        ])}
      />
    ),
  ),

  'wild-species': parentSection(
    'wild',
  ),

  'placeholder-parents': parentSection(
    'placeholder',
  ),

  'mutual-parents': parentSection(
    'mutual',
  ),

  'self-parents': parentSection(
    'self',
  ),

  'ambiguous-species': {
    count: (e) => e.unlinked.filter((s) => s.candidates.length > 0).length,
    body: (e) => (
      <>
        <Table
          head={['Record', 'Candidates', 'Children']}
          {...speciesWidths(e.unlinked.filter((s) => s.candidates.length > 0))}
          rows={e.unlinked
            .filter((s) => s.candidates.length > 0)
            .map((s) => [
              <Name key='n' grex={s} />,
              <Lines
                key='c'
                items={s.candidates.map((c) => <Name key={c.id} grex={c} />)}
              />,
              fmt(s.child_count),
            ])}
        />
      </>
    ),
  },

  'unmatched-species': {
    count: (e) => e.unlinked.filter((s) => s.candidates.length === 0).length,
    body: (e) => (
      <>
        <Table
          head={['Record', 'Children']}
          {...speciesWidths(e.unlinked.filter((s) => s.candidates.length === 0))}
          rows={e.unlinked
            .filter((s) => s.candidates.length === 0)
            .map((s) => [<Name key='n' grex={s} />, fmt(s.child_count)])}
        />
      </>
    ),
  },

  'repeated-names': {
    count: (e) => repeatedRows(e).length,
    body: (e) => {
      const rows = repeatedRows(e);
      const candidates = candidatesWidth(rows);
      const people = fitCh(
        rows.flatMap((r) =>
          r.records.map((g) =>
            peopleText({
              registrant_name: g.registrant_name ?? null,
              originator_name: g.originator_name ?? null,
            }).length,
          ),
        ),
      );
      return (
        <>
          <Table
            head={['Candidates', 'Registrant (Originator)', 'Unlinked progeny']}
            widths={[`${candidates}ch`, `${people}ch`, null]}
            minWidth={`${candidates + people + 26}ch`}
            middle={[2]}
            rows={rows.map((r) => [
              <Lines
                key='r'
                items={[
                  // The name as written, only where the options are named
                  // otherwise (WCVP taxa).
                  r.records.some(
                    (g) => g.genus !== r.genus || g.epithet !== r.epithet,
                  ) && (
                    <span key='t' className={style.muted}>
                      <Text genus={r.genus} epithet={r.epithet} />:
                    </span>
                  ),
                  ...r.records.map((g) => (
                    <span key={g.id}>
                      <Name grex={g} />
                      {/* WCVP taxa have no registration year */}
                      {!g.id.startsWith('K') && <Year year={g.year} />}
                    </span>
                  )),
                ].filter(Boolean)}
              />,
              // One line per candidate, level with it (a blank first line
              // where the candidates have the name as written above them).
              <Lines
                key='g'
                items={[
                  r.records.some(
                    (g) => g.genus !== r.genus || g.epithet !== r.epithet,
                  ) && <span key='t'>&nbsp;</span>,
                  ...r.records.map((g) =>
                    g.id.startsWith('K') ? (
                      <span key={g.id}>&nbsp;</span>
                    ) : (
                      <PeopleCell
                        key={g.id}
                        people={{
                          registrant_name: g.registrant_name ?? null,
                          originator_name: g.originator_name ?? null,
                        }}
                      />
                    ),
                  ),
                ].filter(Boolean)}
              />,
              r.progeny.length === 0 ? (
                <span key='p' className={style.muted}>
                  None
                </span>
              ) : (
                <span key='p'>
                  <Name grex={r.progeny[0]} />
                  {r.progeny.length > 1 && (
                    <span className={style.muted}>
                      {' '}
                      +{fmt(r.progeny.length - 1)}
                    </span>
                  )}
                </span>
              ),
            ])}
          />
        </>
      );
    },
  },

  'lost-characters': {
    count: (e) => e.lost.counts.any,
    body: ({ lost }) => (
      <>
        <Table
          {...namesFirst(
            lost.records.map((r) => nameLength(r.genus, r.epithet)),
            lost.records.flatMap((r) => [
              nameLength(r.seed_parent_genus, r.seed_parent_epithet ?? ''),
              nameLength(r.pollen_parent_genus, r.pollen_parent_epithet ?? ''),
            ]),
          )}
          head={['Record', 'Parents as written']}
          rows={lost.records.map((r) => [
            <Name key='n' grex={r} />,
            <List
              key='p'
              items={[
                r.seed_parent_epithet && (
                  <Text
                    key='s'
                    genus={r.seed_parent_genus}
                    epithet={r.seed_parent_epithet}
                  />
                ),
                r.pollen_parent_epithet && (
                  <Text
                    key='p'
                    genus={r.pollen_parent_genus}
                    epithet={r.pollen_parent_epithet}
                  />
                ),
              ].filter(Boolean)}
            />,
          ])}
        />
      </>
    ),
  },

  'undated-hybrids': {
    count: (e) => e.undated.length,
    body: (e) => (
      <>
        <Table
          {...namesFirst(e.undated.map((r) => nameLength(r.genus, r.epithet)))}
          head={['Record', 'Registrant']}
          rows={e.undated.map((r) => [
            <Name key='n' grex={r} />,
            r.registrant_name ?? '',
          ])}
        />
      </>
    ),
  },
};
