'use client';

import React from 'react';
import Link from 'next/link';
import { Maximize, Minus, Plus, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { H2 } from 'components/layout';
import GenusInput from 'components/genus-input';
import Toolbar from 'components/toolbar/toolbar';
import { makeHrefGrex } from 'components/link/grex';
import { useResolvedTheme } from 'lib/hooks/useResolvedTheme';
import { DARK_COLORS } from 'lib/theme';

import type { GenusTreeData } from 'lib/fetchers/genusTree';
import type { Kind } from 'lib/types';

import { buildGraph, KINDS, lineage } from './graph';
import { layOut, orderBands, type Orientation } from './layout';
import {
  KIND_COLORS,
  POLLEN_COLOR,
  SEED_COLOR,
  TreeCanvas,
  type Theme,
} from './renderer';
import Find from './find';
import style from './style.module.scss';

const LEGEND: { kind: Kind; label: string }[] = [
  { kind: 'species', label: 'Species' },
  { kind: 'natural', label: 'Natural hybrid' },
  { kind: 'primary', label: 'Primary hybrid' },
  { kind: 'complex', label: 'Complex hybrid' },
];

const THEMES: Record<'light' | 'dark', Theme> = {
  light: { fg: '#000', bg: '#fff', edge: 'rgba(0, 0, 0, 0.16)' },
  dark: {
    fg: DARK_COLORS.fg,
    bg: DARK_COLORS.bg,
    edge: 'rgba(255, 255, 255, 0.16)',
  },
};

const ORIENTATIONS: { value: Orientation; label: string; title: string }[] = [
  {
    value: 'vertical',
    label: 'Vertical',
    title: 'Generations from top to bottom',
  },
  {
    value: 'horizontal',
    label: 'Horizontal',
    title: 'Generations from left to right',
  },
];

// The URL keeps the orientation, so a link opens the tree as it was shared.
const PARAM = 'layout';

const fmt = new Intl.NumberFormat('en-US');
const plural = (n: number, one: string, many: string) =>
  `${fmt.format(n)} ${n === 1 ? one : many}`;

// The canvas's shape, rounded so small resizes don't redo the layout.
const bucket = (aspect: number) => Math.round(Math.log(aspect) * 4) / 4;

// Every orchid in a genus once, each linked to its seed parent and pollen
// parent, in one band per generation.
export default function GenusTreeChart({ data }: { data: GenusTreeData }) {
  const { genus } = data;
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const treeRef = React.useRef<TreeCanvas | null>(null);
  const theme = THEMES[useResolvedTheme()];

  const [orientation, setOrientation] =
    React.useState<Orientation>('vertical');
  const [shape, setShape] = React.useState(bucket(1.6));
  const [selected, setSelected] = React.useState<number | null>(null);
  const [hovered, setHovered] = React.useState<{
    i: number;
    x: number;
    y: number;
  } | null>(null);

  const graph = React.useMemo(
    () => buildGraph(data.nodes, data.edges),
    [data.nodes, data.edges],
  );
  const bands = React.useMemo(() => orderBands(graph), [graph]);
  const layout = React.useMemo(
    () => layOut(graph, bands, orientation, Math.exp(shape)),
    [graph, bands, orientation, shape],
  );
  const lit = React.useMemo(
    () => (selected === null ? null : lineage(graph, selected)),
    [graph, selected],
  );

  // The orientation from the URL, once on arrival.
  React.useEffect(() => {
    const value = new URLSearchParams(window.location.search).get(PARAM);
    if (value === 'horizontal' || value === 'vertical') setOrientation(value);
  }, []);

  const changeOrientation = (value: Orientation) => {
    setOrientation(value);
    const url = new URL(window.location.href);
    if (value === 'vertical') url.searchParams.delete(PARAM);
    else url.searchParams.set(PARAM, value);
    window.history.replaceState(window.history.state, '', url);
  };

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const tree = new TreeCanvas(canvas, {
      onSelect: (i) => setSelected(i),
      onHover: (i, x, y) => setHovered(i === null ? null : { i, x, y }),
    });
    treeRef.current = tree;
    const observer = new ResizeObserver(() => setShape(bucket(tree.aspect)));
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      tree.destroy();
      treeRef.current = null;
    };
  }, []);

  // A new layout moves everything: keep the chosen lineage in view. Only on
  // a new layout, not on a new selection.
  const litRef = React.useRef(lit);
  litRef.current = lit;
  React.useEffect(() => {
    treeRef.current?.setData(graph, layout);
    if (litRef.current) treeRef.current?.frameNodes(litRef.current.nodes);
  }, [graph, layout]);

  React.useEffect(() => treeRef.current?.setTheme(theme), [theme]);
  React.useEffect(
    () => treeRef.current?.setLineage(lit, selected ?? -1),
    [lit, selected],
  );

  const find = (i: number) => {
    setSelected(i);
    treeRef.current?.frameNodes(lineage(graph, i).nodes);
  };

  const clear = () => setSelected(null);

  const wild = graph.kinds.reduce((n, k) => n + (k <= 1 ? 1 : 0), 0);
  const isItalic = (i: number) => graph.kinds[i] <= 1;
  const kindLabel = (i: number) =>
    LEGEND.find((l) => l.kind === KINDS[graph.kinds[i]])?.label ?? 'Hybrid';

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
          <Find
            names={graph.epithets}
            italic={isItalic}
            placeholder={`Find an orchid in ${genus}`}
            onPick={find}
          />
        }
        secondary={
          <div
            role='radiogroup'
            aria-label='Orientation'
            className={style.segmented}
          >
            {ORIENTATIONS.map((o) => (
              <button
                key={o.value}
                type='button'
                role='radio'
                aria-checked={orientation === o.value}
                title={o.title}
                onClick={() => changeOrientation(o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
        }
      />

      <p className={style.summary}>
        {plural(data.hybrids, 'hybrid', 'hybrids')} over{' '}
        {plural(layout.bands.length - 1, 'generation', 'generations')}, bred
        from {fmt.format(wild)} species and natural hybrids. Each orchid
        appears once. Click one to light up its ancestors and descendants.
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
        <canvas
          className={style.canvas}
          ref={canvasRef}
          role='img'
          aria-label={`Genus tree of ${genus}: ${plural(graph.n, 'orchid', 'orchids')} in ${layout.bands.length} bands, ${orientation}`}
        />

        {hovered && !treeRef.current?.labelled && (
          <div
            className={style.tooltip}
            style={{ left: hovered.x, top: hovered.y }}
            data-italic={isItalic(hovered.i)}
          >
            {graph.epithets[hovered.i]}
          </div>
        )}

        <div className={style.zoom}>
          <Button
            variant='outline'
            size='icon'
            aria-label='Zoom in'
            title='Zoom in'
            onClick={() => treeRef.current?.zoomBy(1.6)}
          >
            <Plus />
          </Button>
          <Button
            variant='outline'
            size='icon'
            aria-label='Zoom out'
            title='Zoom out'
            onClick={() => treeRef.current?.zoomBy(1 / 1.6)}
          >
            <Minus />
          </Button>
          <Button
            variant='outline'
            size='icon'
            aria-label='Show the whole tree'
            title='Show the whole tree'
            onClick={() => treeRef.current?.fit()}
          >
            <Maximize />
          </Button>
        </div>

        {selected !== null && lit && (
          <div className={style.panel}>
            <button
              className={style.close}
              aria-label='Clear selection'
              onClick={clear}
            >
              <X size={16} />
            </button>
            <div className={style.name}>
              <i>{genus}</i>{' '}
              <span data-italic={isItalic(selected)}>
                {graph.epithets[selected]}
              </span>
            </div>
            <div className={style.meta}>
              {kindLabel(selected)}
              {graph.years[selected] ? `, ${graph.years[selected]}` : ''}
            </div>
            <div className={style.meta}>
              {plural(lit.ancestors, 'ancestor', 'ancestors')},{' '}
              {plural(lit.descendants, 'descendant', 'descendants')}
            </div>
            <Link
              className={style.open}
              href={makeHrefGrex({
                id: graph.ids[selected],
                genus,
                epithet: graph.epithets[selected],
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
