'use client';

import cytoscape from 'cytoscape';
import dagre from 'cytoscape-dagre';
import { useRouter } from 'next/navigation';
import React from 'react';

import { makeHrefPerson } from 'components/link/people';
import { useResolvedTheme } from 'lib/hooks/useResolvedTheme';
import type { PersonCount } from 'lib/people';
import { DARK_COLORS } from 'lib/theme';

import style from './style.module.scss';

cytoscape.use(dagre);

const MAX_PER_SIDE = 8;

const COLORS = {
  light: { fg: '#000', bg: '#fff', edge: 'rgba(0, 0, 0, 0.25)' },
  dark: {
    fg: DARK_COLORS.fg,
    bg: DARK_COLORS.bg,
    edge: 'rgba(236, 236, 236, 0.3)',
  },
};

// Breeders whose work the person built on, left, and breeders who built on
// theirs, right; edges as thick as the number of crosses. A click opens that
// person's page.
export default function PeopleGraph({
  name,
  upstream,
  downstream,
}: {
  name: string;
  upstream: PersonCount[];
  downstream: PersonCount[];
}) {
  const container = React.useRef<HTMLDivElement>(null);
  const router = useRouter();
  const theme = useResolvedTheme() === 'dark' ? 'dark' : 'light';

  const up = upstream.slice(0, MAX_PER_SIDE);
  const down = downstream.slice(0, MAX_PER_SIDE);
  const height = Math.max(up.length, down.length, 1) * 34 + 40;

  React.useEffect(() => {
    if (!container.current) return;
    const colors = COLORS[theme];
    const max = Math.max(1, ...up.map((p) => p.c), ...down.map((p) => p.c));
    const width = (c: number) => 1 + (Math.sqrt(c) / Math.sqrt(max)) * 7;

    // A breeder on both sides appears twice, so the graph reads left to right.
    const elements: cytoscape.ElementDefinition[] = [
      { data: { id: 'me', label: name, person: name }, classes: 'me' },
      ...up.flatMap((p, i) => [
        { data: { id: `u${i}`, label: p.name, person: p.name } },
        {
          data: {
            id: `ue${i}`,
            source: `u${i}`,
            target: 'me',
            w: width(p.c),
            c: p.c,
          },
        },
      ]),
      ...down.flatMap((p, i) => [
        { data: { id: `d${i}`, label: p.name, person: p.name } },
        {
          data: {
            id: `de${i}`,
            source: 'me',
            target: `d${i}`,
            w: width(p.c),
            c: p.c,
          },
        },
      ]),
    ];

    const cy = cytoscape({
      container: container.current,
      elements,
      layout: {
        name: 'dagre',
        rankDir: 'LR',
        rankSep: 160,
        nodeSep: 8,
      } as cytoscape.LayoutOptions,
      userZoomingEnabled: false,
      userPanningEnabled: false,
      boxSelectionEnabled: false,
      autoungrabify: true,
      style: [
        {
          selector: 'node',
          style: {
            shape: 'round-rectangle',
            width: 'label',
            height: 22,
            padding: '4px',
            label: 'data(label)',
            'text-valign': 'center',
            'text-halign': 'center',
            'font-size': 12,
            'font-family': getComputedStyle(document.body).fontFamily,
            color: colors.fg,
            'background-color': colors.bg,
            'border-width': 1,
            'border-color': colors.edge,
          },
        },
        {
          selector: 'node.me',
          style: {
            'font-weight': 'bold',
            'border-color': colors.fg,
            'border-width': 2,
          },
        },
        {
          selector: 'edge',
          style: {
            width: 'data(w)',
            'line-color': colors.edge,
            'curve-style': 'bezier',
            'target-arrow-shape': 'none',
          },
        },
      ],
    });

    cy.on('tap', 'node', (e) => {
      const person = e.target.data('person');
      if (person && person !== name) router.push(makeHrefPerson(person));
    });
    cy.on('mouseover', 'node', (e) => {
      const el = container.current;
      if (el && e.target.data('person') !== name) el.style.cursor = 'pointer';
    });
    cy.on('mouseout', 'node', () => {
      if (container.current) container.current.style.cursor = '';
    });

    const resize = () => cy.fit(undefined, 16);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      cy.destroy();
    };
  }, [name, JSON.stringify(up), JSON.stringify(down), theme]);

  return (
    <div
      aria-label={`Breeders ${name} built on, and breeders who built on ${name}`}
      className={style.graph}
      ref={container}
      role='img'
      style={{ height }}
    />
  );
}
