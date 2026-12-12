'use client';

import React from 'react';
import { VisualizationSpec } from 'vega-embed';

import VegaLite from 'components/vega-lite';
import { useResolvedTheme } from 'lib/hooks/useResolvedTheme';
import { PERSON_ROLES, PersonSummary } from 'lib/people';

import { ROLE_COLORS, ROLE_LABELS } from './roles';

// Registrations per year, stacked by the person's role in each. The roles'
// legend is the list beside it on the page.
export default function Timeline({ years }: { years: PersonSummary['years'] }) {
  const theme = useResolvedTheme() === 'dark' ? 'dark' : 'light';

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
      mark: { type: 'bar', cornerRadiusEnd: 2 },
      encoding: {
        x: {
          field: 'year',
          type: 'ordinal',
          title: null,
          scale: { domain, paddingInner: 0.15 },
          axis: {
            grid: false,
            labelAngle: 0,
            labelOverlap: 'greedy',
            labelSeparation: 6,
            ticks: false,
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
            gridColor: 'rgba(0, 0, 0, 0.05)',
            tickMinStep: 1,
          },
        },
        color: {
          field: 'role',
          type: 'nominal',
          legend: null,
          scale: {
            domain: PERSON_ROLES,
            range: PERSON_ROLES.map((r) => ROLE_COLORS[theme][r]),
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
  }, [years, theme]);

  return <VegaLite id='person-timeline' height={140} spec={spec} />;
}
