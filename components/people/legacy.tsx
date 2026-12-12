'use client';

import React from 'react';
import { VisualizationSpec } from 'vega-embed';

import { Name } from 'components/grex/name';
import { BarList, Empty } from 'components/report/report';
import VegaLite from 'components/vega-lite';
import type { PersonComplexity, PersonLegacy, PersonLines } from 'lib/people';

import style from './style.module.scss';

// Their records with the most descendants.
export const Influential = ({ data }: { data: PersonLegacy }) =>
  data.top.length === 0 ? (
    <Empty>None of their records is a parent yet.</Empty>
  ) : (
    <BarList
      bars={data.top.map((g) => ({
        key: g.id,
        label: <Name grex={g} />,
        value: g.descendant_count,
      }))}
      limit={10}
      unit={['descendant', 'descendants']}
    />
  );

const year = (date: string) => date.slice(0, 4);

// Their longest chains of their own records, each a parent of the next.
export const Lines = ({ data, name }: { data: PersonLines; name: string }) => {
  if (data.lines.length === 0) {
    return (
      <Empty>
        {data.self_built > 0
          ? `${data.self_built.toLocaleString()} of their records have a parent of theirs, but no line goes back two generations.`
          : `None of ${name}’s records has a parent of theirs.`}
      </Empty>
    );
  }

  return (
    <ol className={style.lines}>
      {data.lines.map((line) => (
        <li key={line.map((g) => g.id).join('-')}>
          <span className={style.lineLength}>{line.length} generations</span>
          <ol className={style.line}>
            {line.map((g) => (
              <li key={g.id}>
                <Name grex={g} />
                {g.date_of_registration && (
                  <span className={style.year}>
                    {year(g.date_of_registration)}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ol>
  );
};

// Their registrations by pedigree depth, beside every registration's.
export const Depths = ({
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

    return {
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      config: { view: { stroke: 'transparent' } },
      background: 'transparent',
      width: 'container',
      height: 'container',
      padding: 0,
      data: { values },
      encoding: {
        x: {
          field: 'depth',
          type: 'ordinal',
          title: 'Generations back to the species',
          axis: {
            labelAngle: 0,
            ticks: false,
            domainColor: 'rgba(0, 0, 0, 0.3)',
            titleFontWeight: 'normal',
            titleColor: 'rgba(0, 0, 0, 0.65)',
          },
        },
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
          mark: { type: 'bar', width: { band: 0.6 } },
          encoding: {
            y: {
              field: 'mine',
              type: 'quantitative',
              title: null,
              axis: {
                format: '%',
                domain: false,
                ticks: false,
                tickCount: 4,
                gridColor: 'rgba(0, 0, 0, 0.06)',
              },
            },
            fill: { value: 'rgba(0, 0, 0, 0.75)' },
          },
        },
        {
          mark: { type: 'tick', thickness: 2, size: 22 },
          encoding: {
            y: { field: 'all', type: 'quantitative' },
            color: { value: 'rgba(0, 0, 0, 0.35)' },
          },
        },
      ],
    };
  }, [data, name]);

  return (
    <>
      <ul className={style.legend}>
        <li>
          <i aria-hidden style={{ opacity: 0.75 }} /> {name}
        </li>
        <li>
          <i aria-hidden className={style.tick} /> All registrations
        </li>
      </ul>
      <VegaLite id='person-depths' height={200} spec={spec} />
    </>
  );
};
