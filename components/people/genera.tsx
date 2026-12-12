'use client';

import React from 'react';
import { VisualizationSpec } from 'vega-embed';

import VegaLite from 'components/vega-lite';
import { PersonSummary } from 'lib/people';

const TOP = 10;

// The y axis's width here and in the timeline above, so their years line up.
export const AXIS_WIDTH = 120;

// Whether the chart shows years, not decades: for a career of 20 years or
// less.
export const generaByYear = ({ genus_years: rows }: PersonSummary) => {
  const years = rows.map(({ year }) => year);
  return !years.length || Math.max(...years) - Math.min(...years) <= 20;
};
const OTHER = 'Other genera';

// Which genera they worked in, and when: their top genera by period, the
// rest together, darker for more. Periods are decades, or years for a career
// of 20 years or less.
export default function GeneraOverTime({
  summary,
}: {
  summary: PersonSummary;
}) {
  const { genus_years: rows, genera } = summary;

  const { spec, height } = React.useMemo(() => {
    const top = new Set(genera.slice(0, TOP).map(({ genus }) => genus));
    const years = rows.map(({ year }) => year);
    const byYear = generaByYear(summary);

    const cells = new Map<
      string,
      { genus: string; period: number; c: number }
    >();
    rows.forEach(({ year, genus, c }) => {
      const g = top.has(genus) ? genus : OTHER;
      const period = byYear ? year : Math.floor(year / 10) * 10;
      const key = `${g}|${period}`;
      const cell = cells.get(key) ?? { genus: g, period, c: 0 };
      cell.c += c;
      cells.set(key, cell);
    });

    const order = [...genera.slice(0, TOP).map(({ genus }) => genus)];
    if (Array.from(cells.values()).some(({ genus }) => genus === OTHER))
      order.push(OTHER);

    const label = (period: number) => (byYear ? `${period}` : `${period}s`);
    const values = Array.from(cells.values()).map((cell) => ({
      ...cell,
      label: label(cell.period),
    }));

    // Every period of the career, so one with none shows as a gap.
    const step = byYear ? 1 : 10;
    const first = byYear
      ? Math.min(...years)
      : Math.floor(Math.min(...years) / 10) * 10;
    const periods: string[] = [];
    for (let p = first; p <= Math.max(...years); p += step)
      periods.push(label(p));

    const spec: VisualizationSpec = {
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      config: { view: { stroke: 'transparent' }, axis: { labelFontSize: 12 } },
      background: 'transparent',
      width: 'container',
      height: 'container',
      padding: 0,
      data: { values },
      mark: {
        type: 'rect',
        cornerRadius: 2,
        stroke: 'transparent',
        strokeWidth: 2,
      },
      encoding: {
        x: {
          field: 'label',
          type: 'ordinal',
          scale: { domain: periods, paddingInner: 0.2 },
          title: null,
          axis: {
            labelAngle: 0,
            domain: false,
            ticks: false,
            labelOverlap: true,
          },
        },
        y: {
          field: 'genus',
          type: 'nominal',
          sort: order,
          scale: { paddingInner: 0.15 },
          title: null,
          axis: {
            domain: false,
            ticks: false,
            labelFontStyle: {
              expr: `datum.value === '${OTHER}' ? 'normal' : 'italic'`,
            },
            labelLimit: AXIS_WIDTH - 10,
            minExtent: AXIS_WIDTH,
            maxExtent: AXIS_WIDTH,
          },
        },
        fill: { value: 'black' },
        opacity: {
          field: 'c',
          type: 'quantitative',
          scale: { type: 'sqrt', range: [0.08, 1], zero: false },
          legend: null,
        },
        tooltip: [
          { field: 'genus', type: 'nominal', title: 'Genus' },
          {
            field: 'label',
            type: 'ordinal',
            title: byYear ? 'Year' : 'Decade',
          },
          { field: 'c', type: 'quantitative', title: 'Records' },
        ],
      },
    };

    return { spec, height: order.length * 24 + 24 };
  }, [summary]);

  return <VegaLite id='person-genera' height={height} spec={spec} />;
}
