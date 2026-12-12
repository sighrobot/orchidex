'use client';

import React from 'react';
import { VisualizationSpec } from 'vega-embed';

import VegaLite from 'components/vega-lite';
import { PERSON_ROLES, PersonSummary } from 'lib/people';

import { AXIS_WIDTH } from './genera';
import { ROLE_ALPHA, ROLE_LABELS } from './roles';
import style from './style.module.scss';

// Registrations per year, stacked by the person's role in each, with the
// roles' totals as its legend.
export default function Timeline({ summary }: { summary: PersonSummary }) {
  const { years } = summary;

  const spec = React.useMemo((): VisualizationSpec => {
    // Every year of the career, so a year with none shows as a gap.
    const all = years.map(({ year }) => year);
    const first = Math.min(...all);
    const domain = all.length
      ? Array.from(
          { length: Math.max(...all) - first + 1 },
          (_, i) => first + i,
        )
      : [];
    const values = years.map(({ year, role, c }) => ({
      year,
      role,
      label: ROLE_LABELS[role],
      order: PERSON_ROLES.indexOf(role),
      c,
    }));

    return {
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      config: { view: { stroke: 'transparent' } },
      background: 'transparent',
      width: 'container',
      height: 'container',
      padding: 0,
      data: { values },
      mark: { type: 'bar' },
      encoding: {
        x: {
          field: 'year',
          type: 'ordinal',
          title: null,
          scale: { domain, paddingInner: 0.2 },
          axis: {
            grid: false,
            labelAngle: 0,
            labelOverlap: 'greedy',
            labelSeparation: 8,
            ticks: false,
            domainColor: 'rgba(0, 0, 0, 0.3)',
          },
        },
        y: {
          field: 'c',
          aggregate: 'sum',
          type: 'quantitative',
          title: null,
          stack: 'zero',
          axis: {
            domain: false,
            ticks: false,
            gridColor: 'rgba(0, 0, 0, 0.06)',
            tickMinStep: 1,
            tickCount: 4,
            minExtent: AXIS_WIDTH,
            maxExtent: AXIS_WIDTH,
          },
        },
        color: {
          field: 'role',
          type: 'nominal',
          legend: null,
          scale: {
            domain: PERSON_ROLES,
            range: PERSON_ROLES.map((r) => `rgba(0, 0, 0, ${ROLE_ALPHA[r]})`),
          },
        },
        order: { field: 'order' },
        tooltip: [
          { field: 'year', type: 'ordinal', title: 'Year' },
          { field: 'label', type: 'nominal', title: 'Role' },
          {
            field: 'c',
            aggregate: 'sum',
            type: 'quantitative',
            title: 'Records',
          },
        ],
      },
    };
  }, [years]);

  return (
    <>
      <ul className={style.legend}>
        {PERSON_ROLES.map((role) => (
          <li className={summary.roles[role] ? '' : style.none} key={role}>
            <i aria-hidden style={{ opacity: ROLE_ALPHA[role] }} />
            {ROLE_LABELS[role]}
            <strong>{summary.roles[role].toLocaleString()}</strong>
          </li>
        ))}
      </ul>
      <VegaLite id='person-timeline' height={180} spec={spec} />
    </>
  );
}
