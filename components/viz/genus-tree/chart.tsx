'use client';

import React from 'react';
import Link from 'next/link';
import cytoscape from 'cytoscape';
import { RotateCcw, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { H2 } from 'components/layout';
import GenusInput from 'components/genus-input';
import Toolbar from 'components/toolbar/toolbar';
import { makeHrefGrex } from 'components/link/grex';
import { useResolvedTheme } from 'lib/hooks/useResolvedTheme';
import { DARK_COLORS } from 'lib/theme';

import type { GenusTreeData } from 'lib/fetchers/genusTree';
import type { Kind } from 'lib/types';

import { layOut, NODE_HEIGHT, NODE_WIDTH } from './layout';
import style from './style.module.scss';

// The ancestry tree's colours for each kind of orchid.
const KIND_COLORS: Record<Kind, string> = {
  species: 'rgb(103, 187, 110)',
  natural: 'rgb(91, 175, 248)',
  primary: 'rgb(130, 168, 248)',
  complex: '#97999a',
  hybrid: '#97999a',
};

const LEGEND: { kind: Kind; label: string }[] = [
  { kind: 'species', label: 'Species' },
  { kind: 'natural', label: 'Natural hybrid' },
  { kind: 'primary', label: 'Primary hybrid' },
  { kind: 'complex', label: 'Complex hybrid' },
];

const THEME_COLORS = {
  light: { fg: '#000', bg: '#fff', edge: 'rgba(0, 0, 0, 0.18)' },
  dark: {
    fg: DARK_COLORS.fg,
    bg: DARK_COLORS.bg,
    edge: 'rgba(255, 255, 255, 0.18)',
  },
};

// The two parent roles, told apart when an orchid's lineage is highlighted.
const SEED_COLOR = 'rgb(218, 112, 214)';
const POLLEN_COLOR = 'rgb(232, 160, 40)';

// The shape the layout aims for: wider than tall, like most screens.
const ASPECT = 1.6;

const ordinal = (n: number) =>
  `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;

const fmt = new Intl.NumberFormat('en-US');
const plural = (n: number, one: string, many: string) =>
  `${fmt.format(n)} ${n === 1 ? one : many}`;

type NodeData = {
  id: string;
  epithet: string;
  kind: Kind;
  year: number | null;
};

type Selected = NodeData & { ancestors: number; descendants: number };

// Every orchid in a genus once, each linked to its seed parent and pollen
// parent: species at the top, each hybrid below its parents.
export default function GenusTreeChart({ data }: { data: GenusTreeData }) {
  const { genus, nodes, edges } = data;
  const containerRef = React.useRef<HTMLDivElement>(null);
  const cyRef = React.useRef<cytoscape.Core | null>(null);
  const colors = THEME_COLORS[useResolvedTheme()];
  const [selected, setSelected] = React.useState<Selected | null>(null);
  const [query, setQuery] = React.useState('');
  const listId = React.useId();

  const byEpithet = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const [id, epithet] of nodes) m.set(epithet.toLowerCase(), id);
    return m;
  }, [nodes]);

  const layout = React.useMemo(
    () => layOut(nodes, edges, ASPECT),
    [nodes, edges],
  );
  const generations = layout.bands.length;

  const select = React.useCallback((node: cytoscape.NodeSingular | null) => {
    const cy = cyRef.current;
    if (!cy) return null;
    cy.elements().removeClass('faded lit focus');
    cy.nodes('.band').addClass('lit');
    if (!node) {
      setSelected(null);
      return null;
    }
    const up = node.predecessors();
    const down = node.successors();
    cy.elements().not('.band').addClass('faded');
    node.union(up).union(down).removeClass('faded').addClass('lit');
    node.addClass('focus');
    setSelected({
      ...(node.data() as NodeData),
      ancestors: up.nodes().length,
      descendants: down.nodes().length,
    });
    return node.union(up).union(down);
  }, []);

  React.useEffect(() => {
    if (!containerRef.current) return;
    const cy = cytoscape({
      container: containerRef.current,
      boxSelectionEnabled: false,
      autoungrabify: true,
      minZoom: 0.02,
      maxZoom: 2,
      textureOnViewport: true,
      hideEdgesOnViewport: nodes.length > 400,
      elements: [
        ...nodes.map(([id, epithet, kind, , year]) => ({
          data: { id, epithet, kind, year },
          position: layout.positions.get(id),
        })),
        // Each band's name, above its first row.
        ...layout.bands.map((b) => ({
          data: {
            id: `band-${b.generation}`,
            epithet: b.generation
              ? `${ordinal(b.generation)} generation · ${fmt.format(b.count)}`
              : `Species and natural hybrids · ${fmt.format(b.count)}`,
          },
          position: { x: 0, y: b.y - 40 },
          classes: 'band',
          selectable: false,
        })),
        ...edges.map(([source, target, role]) => ({
          data: { id: `${source}-${role}-${target}`, source, target, role },
        })),
      ],
      layout: { name: 'preset', fit: true, padding: 20 },
      style: [
        {
          selector: 'node',
          style: {
            shape: 'round-rectangle',
            width: NODE_WIDTH,
            height: NODE_HEIGHT,
            'background-color': (n) =>
              KIND_COLORS[n.data('kind') as Kind] ?? 'transparent',
            label: 'data(epithet)',
            color: 'white',
            'font-family': getComputedStyle(document.body).fontFamily,
            'font-size': 12,
            'font-style': (n) =>
              n.data('kind') === 'species' || n.data('kind') === 'natural'
                ? 'italic'
                : 'normal',
            'text-valign': 'center',
            'text-halign': 'center',
            'text-wrap': 'ellipsis',
            'text-max-width': `${NODE_WIDTH - 10}px`,
            'min-zoomed-font-size': 8,
          },
        },
        {
          selector: 'edge',
          style: {
            width: 1.5,
            'line-color': colors.edge,
            'curve-style': 'haystack',
            events: 'no',
          },
        },
        {
          selector: 'node.band',
          style: {
            width: 1,
            height: 1,
            'background-opacity': 0,
            color: colors.fg,
            'font-size': 40,
            'font-style': 'normal',
            'font-weight': 500,
            'text-halign': 'right',
            'text-wrap': 'none',
            'text-max-width': '600px',
            'min-zoomed-font-size': 4,
            events: 'no',
          },
        },
        { selector: '.faded', style: { opacity: 0.08 } },
        {
          selector: 'edge.lit',
          style: {
            width: 3,
            'line-color': (e) =>
              e.data('role') === 'seed' ? SEED_COLOR : POLLEN_COLOR,
            'z-index': 10,
          },
        },
        {
          selector: 'node.focus',
          style: {
            'border-width': 4,
            'border-color': colors.fg,
            'z-index': 20,
          },
        },
      ],
    });

    cy.on('tap', 'node[kind]', (e) => select(e.target));
    cy.on('tap', (e) => {
      if (e.target === cy) select(null);
    });
    cyRef.current = cy;

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [nodes, edges, layout, colors, select]);

  const find = (value: string) => {
    setQuery(value);
    const id = byEpithet.get(value.trim().toLowerCase());
    const cy = cyRef.current;
    if (!id || !cy) return;
    const node = cy.getElementById(id);
    const lineage = select(node);
    if (lineage) cy.animate({ fit: { eles: lineage, padding: 60 } }, { duration: 400 });
  };

  const reset = () => {
    select(null);
    setQuery('');
    cyRef.current?.fit(undefined, 20);
  };

  const wild = nodes.filter(
    ([, , kind]) => kind === 'species' || kind === 'natural',
  ).length;

  return (
    <div className={style.genusTree}>
      <H2 className='sr-only'>
        <i>{genus}</i> genus tree
      </H2>
      <Toolbar
        leading={
          <GenusInput value={genus.toLowerCase()} basePath='/learn/genus-tree' />
        }
        search={
          <>
            <input
              className={style.find}
              list={listId}
              placeholder={`Find an orchid in ${genus}`}
              value={query}
              onChange={(e) => find(e.target.value)}
            />
            <datalist id={listId}>
              {nodes.map(([id, epithet]) => (
                <option key={id} value={epithet} />
              ))}
            </datalist>
          </>
        }
        end={
          <Button variant='outline' onClick={reset}>
            <RotateCcw />
            Reset
          </Button>
        }
      />

      <p className={style.summary}>
        {plural(data.hybrids, 'hybrid', 'hybrids')} over{' '}
        {plural(generations - 1, 'generation', 'generations')}, bred from{' '}
        {fmt.format(wild)} species and natural hybrids. Each orchid appears
        once. Click one to light up its ancestors and descendants.
      </p>

      <ul className={style.legend}>
        {LEGEND.map(({ kind, label }) => (
          <li key={kind}>
            <span
              className={style.swatch}
              style={{ background: KIND_COLORS[kind] }}
            />
            {label}
          </li>
        ))}
        <li>
          <span className={style.line} style={{ background: SEED_COLOR }} />
          Seed parent
        </li>
        <li>
          <span className={style.line} style={{ background: POLLEN_COLOR }} />
          Pollen parent
        </li>
      </ul>

      <div className={style.canvasWrap}>
        <div className={style.canvas} ref={containerRef} />

        {selected && (
          <div className={style.panel}>
            <button
              className={style.close}
              aria-label='Clear selection'
              onClick={() => select(null)}
            >
              <X size={16} />
            </button>
            <div
              className={style.name}
              data-italic={
                selected.kind === 'species' || selected.kind === 'natural'
              }
            >
              <i>{genus}</i> {selected.epithet}
            </div>
            <div className={style.meta}>
              {LEGEND.find((l) => l.kind === selected.kind)?.label ??
                'Hybrid'}
              {selected.year ? `, ${selected.year}` : ''}
            </div>
            <div className={style.meta}>
              {plural(selected.ancestors, 'ancestor', 'ancestors')},{' '}
              {plural(selected.descendants, 'descendant', 'descendants')}
            </div>
            <Link
              className={style.open}
              href={makeHrefGrex({
                id: selected.id,
                genus,
                epithet: selected.epithet,
              })}
            >
              Open orchid page
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
