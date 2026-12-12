'use client';

import React from 'react';
import { VisualizationSpec } from 'vega-embed';

import { GrexTable, GrexTableColumn } from 'components/grex/table';
import { Name } from 'components/grex/name';
import VegaLite from 'components/vega-lite';
import { usePersonSection } from 'lib/hooks/usePerson';
import type { PersonComplexity, PersonLegacy, PersonLines } from 'lib/people';

import { Loading } from './network';
import style from './style.module.scss';

type TopGrex = PersonLegacy['top'][number];

const TOP_COLUMNS: GrexTableColumn<TopGrex>[] = [
  {
    key: 'children',
    label: 'Children',
    position: 'end',
    numeric: true,
    mobileLabel: 'children',
    render: (g) => g.child_count.toLocaleString(),
  },
  {
    key: 'descendants',
    label: 'Descendants',
    position: 'end',
    numeric: true,
    mobileLabel: 'descendants',
    render: (g) => g.descendant_count.toLocaleString(),
  },
];

const Tile = ({ value, label }: { value: React.ReactNode; label: string }) => (
  <div className={style.tile}>
    <strong>{value}</strong>
    <span>{label}</span>
  </div>
);

// What came of someone's work: the hybrids bred from it, their own lines,
// and how deep their pedigrees go.
export default function PeopleLegacy({ name }: { name: string }) {
  const legacy = usePersonSection(name, 'legacy');
  const lines = usePersonSection(name, 'lines');
  const complexity = usePersonSection(name, 'complexity');

  return (
    <div className={style.section}>
      {legacy.isLoading ? (
        <Loading />
      ) : legacy.data ? (
        <Descendants data={legacy.data} name={name} />
      ) : (
        <p className={style.empty}>Couldn’t load descendants.</p>
      )}

      <h3 className={style.sectionTitle}>Their own lines</h3>
      {lines.isLoading ? (
        <Loading />
      ) : lines.data ? (
        <Lines data={lines.data} name={name} />
      ) : (
        <p className={style.empty}>Couldn’t load their lines.</p>
      )}

      <h3 className={style.sectionTitle}>Pedigree depth</h3>
      {complexity.isLoading ? (
        <Loading />
      ) : complexity.data ? (
        <Complexity data={complexity.data} name={name} />
      ) : (
        <p className={style.empty}>Couldn’t load pedigree depths.</p>
      )}
    </div>
  );
}

const Descendants = ({ data, name }: { data: PersonLegacy; name: string }) => (
  <>
    <div className={style.tiles}>
      <Tile
        label='hybrids descend from their records'
        value={data.descendants.toLocaleString()}
      />
      <Tile
        label='generations, at most'
        value={(data.generations ?? 0).toLocaleString()}
      />
      <Tile
        label='hybrids have a parent of theirs'
        value={data.children.toLocaleString()}
      />
      <Tile
        label='of their records are parents'
        value={data.with_children.toLocaleString()}
      />
    </div>
    <p className={style.caption}>
      Descendants are counted once each, however many of {name}’s records are in
      their pedigree, and don’t include {name}’s own records.
    </p>

    {data.top.length > 0 && (
      <>
        <h3 className={style.sectionTitle}>Their most influential records</h3>
        <GrexTable
          activeRegId={name}
          columns={TOP_COLUMNS}
          grexes={data.top}
          people='both'
        />
      </>
    )}
  </>
);

const year = (date: string) => date.slice(0, 4);

const Lines = ({ data, name }: { data: PersonLines; name: string }) => {
  if (data.lines.length === 0) {
    return (
      <p className={style.empty}>
        {data.self_built > 0
          ? `${data.self_built.toLocaleString()} of their records have a parent of theirs, but none goes back two generations.`
          : `None of ${name}’s records has a parent of theirs.`}
      </p>
    );
  }

  return (
    <>
      <p className={style.caption}>
        {data.self_built.toLocaleString()} of {name}’s records have one of their
        own records as a parent. Their longest lines, each record a parent of
        the next:
      </p>
      {data.lines.map((line) => (
        <div className={style.line} key={line.map((g) => g.id).join('-')}>
          {line.map((g, i) => (
            <React.Fragment key={g.id}>
              {i > 0 && (
                <span aria-hidden className={style.arrow}>
                  →
                </span>
              )}
              <span>
                <Name grex={g} />{' '}
                {g.date_of_registration && (
                  <span className={style.year}>
                    {year(g.date_of_registration)}
                  </span>
                )}
              </span>
            </React.Fragment>
          ))}
        </div>
      ))}
    </>
  );
};

const Complexity = ({
  data,
  name,
}: {
  data: PersonComplexity;
  name: string;
}) => {
  const spec = React.useMemo((): VisualizationSpec => {
    const total = data.depths.reduce((sum, { c }) => sum + c, 0) || 1;
    const values = data.depths.map(({ depth, c, all }) => ({
      depth,
      c,
      mine: c / total,
      all,
    }));

    const x = {
      field: 'depth',
      type: 'ordinal' as const,
      title: 'Generations back to the species',
      axis: { labelAngle: 0, domain: false, ticks: false },
    };
    return {
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      config: { view: { stroke: 'transparent' } },
      background: 'transparent',
      width: 'container',
      height: 'container',
      padding: 0,
      data: { values },
      encoding: {
        x,
        tooltip: [
          { field: 'depth', type: 'ordinal', title: 'Generations' },
          { field: 'c', type: 'quantitative', title: `${name}’s records` },
          {
            field: 'mine',
            type: 'quantitative',
            title: 'Share of theirs',
            format: '.1%',
          },
          {
            field: 'all',
            type: 'quantitative',
            title: 'Share of all registrations',
            format: '.1%',
          },
        ],
      },
      layer: [
        {
          mark: { type: 'bar', cornerRadiusEnd: 2, width: { band: 0.7 } },
          encoding: {
            y: {
              field: 'mine',
              type: 'quantitative',
              title: null,
              axis: {
                format: '%',
                domain: false,
                ticks: false,
                gridColor: 'rgba(0, 0, 0, 0.05)',
              },
            },
            fill: { value: 'black' },
          },
        },
        {
          mark: { type: 'tick', thickness: 2, size: 18 },
          encoding: {
            y: { field: 'all', type: 'quantitative' },
            color: { value: 'rgba(0, 0, 0, 0.45)' },
          },
        },
      ],
    };
  }, [data, name]);

  if (data.depths.every(({ c }) => c === 0)) {
    return (
      <p className={style.empty}>
        None of their registrations has a known pedigree.
      </p>
    );
  }

  return (
    <>
      <p className={style.caption}>
        How far back each of {name}’s registrations goes to wild species: 1 is a
        primary hybrid. Half of theirs go back {data.median ?? '—'} generations
        or fewer; for all registrations it’s {data.registry_median ?? '—'}.
      </p>
      <div className={style.legend}>
        <span>
          <i style={{ background: 'currentColor' }} /> {name}
        </span>
        <span>
          <i
            className={style.tick}
            style={{ background: 'currentColor', opacity: 0.45 }}
          />{' '}
          All registrations
        </span>
      </div>
      <VegaLite id='person-complexity' height={180} spec={spec} />
    </>
  );
};
