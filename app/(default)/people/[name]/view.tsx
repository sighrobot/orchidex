'use client';

import React from 'react';

import Changes from 'components/people/changes';
import GeneraOverTime, { generaByYear } from 'components/people/genera';
import { Depths, Influential, Lines } from 'components/people/legacy';
import NetworkPanels, { Loading } from 'components/people/network';
import PeopleRecords from 'components/people/records';
import Timeline from 'components/people/timeline';
import {
  Empty,
  Figures,
  Panel,
  ReportBody,
  ReportHeader,
  Section,
} from 'components/report/report';
import { usePersonSection } from 'lib/hooks/usePerson';
import { PersonPage, PersonSummary } from 'lib/people';

type PersonViewProps = {
  name: string;
  summary: PersonSummary;
  firstPage: PersonPage;
};

const n = (value: number) => value.toLocaleString();
const plural = (value: number, one: string, many: string) =>
  `${n(value)} ${value === 1 ? one : many}`;

// A section's content once its data has loaded.
function Loaded<T>({
  section,
  rows,
  children,
}: {
  section: { data?: T; error?: unknown; isLoading: boolean };
  rows?: number;
  children: (data: T) => React.ReactNode;
}) {
  if (section.isLoading) return <Loading rows={rows} />;
  if (section.error || !section.data) return <Empty>Couldn’t load this.</Empty>;
  return <>{children(section.data)}</>;
}

const busiestYear = (summary: PersonSummary) => {
  const totals = new Map<number, number>();
  summary.years.forEach(({ year, c }) =>
    totals.set(year, (totals.get(year) ?? 0) + c),
  );
  let best: [number, number] | null = null;
  totals.forEach((c, year) => {
    if (!best || c > best[1]) best = [year, c];
  });
  return best as [number, number] | null;
};

export default function PersonView({
  name,
  summary,
  firstPage,
}: PersonViewProps) {
  const network = usePersonSection(name, 'network');
  const legacy = usePersonSection(name, 'legacy');
  const lines = usePersonSection(name, 'lines');
  const complexity = usePersonSection(name, 'complexity');
  const changes = usePersonSection(name, 'changes');

  const originated = summary.roles.both + summary.roles.originated;
  const registered = summary.roles.both + summary.roles.registered;
  const years =
    summary.first_year === summary.last_year
      ? `${summary.first_year ?? '—'}`
      : `${summary.first_year}–${summary.last_year}`;
  const busiest = busiestYear(summary);
  const topGenus = summary.genera[0];
  const hasChanges = !!changes.data?.length;

  const summaryLine = [
    originated > 0 &&
      `Originated ${plural(originated, 'orchid hybrid', 'orchid hybrids')}`,
    registered > 0 &&
      (originated > 0
        ? `registered ${n(registered)}`
        : `Registered ${plural(registered, 'orchid hybrid', 'orchid hybrids')}`),
  ]
    .filter(Boolean)
    .join(' and ');

  return (
    <>
      <ReportHeader
        figures={[
          { label: 'Records', value: n(summary.total) },
          { label: 'Genera', value: n(summary.num_genera) },
          { label: 'Active', value: years },
          {
            label: 'Descendants',
            value: legacy.data ? n(legacy.data.descendants) : '…',
          },
          {
            label: 'Generations',
            value: legacy.data ? n(legacy.data.generations ?? 0) : '…',
            note: 'of descendants, at most',
          },
        ]}
        summary={`${summaryLine}${summary.first_year ? `, ${years}` : ''}.`}
        title={name}
      />

      <ReportBody
        sections={[
          { id: 'activity', label: 'Activity' },
          { id: 'legacy', label: 'Legacy' },
          { id: 'people', label: 'People' },
          { id: 'pedigree', label: 'Pedigree depth' },
          { id: 'changes', label: 'Recent changes', hidden: !hasChanges },
          { id: 'records', label: 'All records' },
        ]}
      >
        <Section
          id='activity'
          lede={
            busiest && topGenus ? (
              <>
                Their busiest year was {busiest[0]}, with{' '}
                {plural(busiest[1], 'registration', 'registrations')}.{' '}
                {summary.num_genera > 1 ? (
                  <>
                    Most of their records are <em>{topGenus.genus}</em> (
                    {n(topGenus.c)} of {n(summary.total)}).
                  </>
                ) : (
                  <>
                    All of their records are <em>{topGenus.genus}</em>.
                  </>
                )}
              </>
            ) : undefined
          }
          title='Activity'
        >
          <Panel label='Registrations per year'>
            <Timeline summary={summary} />
          </Panel>
          {summary.genus_years.length > 0 && (
            <Panel
              label={`Genera per ${generaByYear(summary) ? 'year' : 'decade'}`}
              note='Their ten biggest genera, the rest together. Darker is more.'
            >
              <GeneraOverTime summary={summary} />
            </Panel>
          )}
        </Section>

        <Section
          id='legacy'
          lede={
            legacy.data &&
            (legacy.data.descendants > 0
              ? `${plural(legacy.data.descendants, 'hybrid descends', 'hybrids descend')} from ${name}’s records, up to ${plural(legacy.data.generations ?? 0, 'generation', 'generations')} on. Each is counted once, and ${name}’s own records aren’t.`
              : `No hybrids descend from ${name}’s records yet.`)
          }
          title='Legacy'
        >
          <Panel label='Most descendants' span={8}>
            <Loaded section={legacy}>
              {(data) => <Influential data={data} />}
            </Loaded>
          </Panel>
          <Panel span={4}>
            <Loaded section={legacy} rows={3}>
              {(data) => (
                <Figures
                  figures={[
                    {
                      label: 'Children',
                      value: n(data.children),
                      note: 'hybrids with a parent of theirs',
                    },
                    {
                      label: 'Parents',
                      value: n(data.with_children),
                      note: `of their ${n(summary.total)} records`,
                    },
                  ]}
                />
              )}
            </Loaded>
          </Panel>
          <Panel
            label='Their own lines'
            note={
              lines.data?.lines.length
                ? `${plural(lines.data.self_built, 'record has', 'records have')} a parent of their own. Each line runs from oldest to newest.`
                : undefined
            }
          >
            <Loaded section={lines} rows={2}>
              {(data) => <Lines data={data} name={name} />}
            </Loaded>
          </Panel>
        </Section>

        <Section
          id='people'
          lede={
            network.data &&
            (network.data.built_on_by[0] || network.data.built_on[0] ? (
              <>
                {network.data.built_on_by[0] &&
                  `${network.data.built_on_by[0].name} built on their work most, with ${plural(network.data.built_on_by[0].c, 'hybrid', 'hybrids')}. `}
                {network.data.built_on[0] &&
                  `They built most on ${network.data.built_on[0].name}’s, in ${plural(network.data.built_on[0].c, 'record', 'records')}.`}
              </>
            ) : (
              'No other breeder’s work is linked to theirs.'
            ))
          }
          title='People'
        >
          <Loaded section={network}>
            {(data) => <NetworkPanels data={data} name={name} />}
          </Loaded>
        </Section>

        <Section
          id='pedigree'
          lede={
            complexity.data?.median != null &&
            `Half of ${name}’s registrations go back ${plural(complexity.data.median, 'generation', 'generations')} or fewer to wild species; across all registrations it’s ${complexity.data.registry_median}.`
          }
          title='Pedigree depth'
        >
          <Panel
            label='Their registrations by generations back to the species'
            note='1 is a primary hybrid: both parents are species.'
          >
            <Loaded section={complexity}>
              {(data) =>
                data.depths.every(({ c }) => c === 0) ? (
                  <Empty>
                    None of their registrations has a known pedigree.
                  </Empty>
                ) : (
                  <Depths data={data} name={name} />
                )
              }
            </Loaded>
          </Panel>
        </Section>

        {hasChanges && (
          <Section
            id='changes'
            lede={`New records and RHS’s changes to ${name}’s records since Orchidex began tracking them, newest first.`}
            title='Recent changes'
          >
            <Panel>
              <Changes data={changes.data ?? []} />
            </Panel>
          </Section>
        )}

        <Section id='records' title='All records'>
          <Panel>
            <PeopleRecords
              firstPage={firstPage}
              name={name}
              summary={summary}
            />
          </Panel>
        </Section>
      </ReportBody>
    </>
  );
}
