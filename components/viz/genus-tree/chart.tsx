'use client';

import React from 'react';
import Link from 'next/link';
import {
  CalendarRange,
  Columns3,
  Disc3,
  GitFork,
  Layers,
  Maximize,
  Minus,
  Plus,
  Rows3,
} from 'lucide-react';
import useSWR from 'swr';

import { Button } from '@/components/ui/button';
import { H2 } from 'components/layout';
import GenusInput from 'components/genus-input';
import Toolbar from 'components/toolbar/toolbar';
import { makeHrefGrex } from 'components/link/grex';
import { useResolvedTheme } from 'lib/hooks/useResolvedTheme';
import { DARK_COLORS } from 'lib/theme';

import {
  POLLEN_UNKNOWN,
  SEED_UNKNOWN,
  type GenusTreeData,
  type GenusTreeStats,
} from 'lib/genusTree';
import type { Kind } from 'lib/types';

import { buildGraph, KINDS, lineage } from './graph';
import { orderBands, type Orientation } from './layout';
import { GENUS_COLORS, POLLEN_COLOR, SEED_COLOR, type Theme } from './draw';
import { TreeCanvas3D } from './renderer3d';
import Find from './find';
import style from './style.module.scss';

// For the selected orchid's details.
const KIND_NAMES: { kind: Kind; label: string }[] = [
  { kind: 'species', label: 'Species' },
  { kind: 'natural', label: 'Natural hybrid' },
  { kind: 'primary', label: 'Primary hybrid' },
  { kind: 'complex', label: 'Complex hybrid' },
];

const THEMES: Record<'light' | 'dark', Theme> = {
  light: { fg: '#000', bg: '#fff' },
  dark: { fg: DARK_COLORS.fg, bg: DARK_COLORS.bg },
};

// The orientation button's name: what pressing it does.
const TURN: Record<Orientation, string> = {
  vertical: 'Lay it out from left to right',
  horizontal: 'Lay it out from top to bottom',
};

// What runs down the 3D stack; the other is rings on each disc.
type Stack = 'generation' | 'year';

// The stack button's name: what pressing it does.
const RESTACK: Record<Stack, string> = {
  generation: 'Years down the stack, in strata, and a ring for each generation',
  year: 'Generations down the stack, and a ring for each year',
};

// The URL keeps the stack, orientation, top view and orchid, so a link
// opens the tree as it was shared. Defaults are left out. `view` is only
// read, from links made before the views became one.
const PARAMS = {
  orientation: 'layout',
  view: 'view',
  stack: 'stack',
  orchid: 'id',
  flat: 'flat',
};

const fmt = new Intl.NumberFormat('en-US');
const plural = (n: number, one: string, many: string) =>
  `${fmt.format(n)} ${n === 1 ? one : many}`;

// Replaces the URL's entry in history, or with `push`, adds one, so Back
// returns to it. A value the URL already has changes nothing.
const setParam = (name: string, value: string | null, push = false) => {
  const url = new URL(window.location.href);
  if (url.searchParams.get(name) === value) return;
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  if (push) window.history.pushState(window.history.state, '', url);
  else window.history.replaceState(window.history.state, '', url);
};

const fetchTree = async (url: string): Promise<GenusTreeData> => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load the tree (${res.status})`);
  return res.json();
};

// A hybrid's seed parent or pollen parent when the registry doesn't say.
function parentNote(
  graph: ReturnType<typeof buildGraph>,
  i: number,
  seed: boolean,
): string | null {
  const role = seed ? 'Seed parent' : 'Pollen parent';
  return graph.flags[i] & (seed ? SEED_UNKNOWN : POLLEN_UNKNOWN)
    ? `${role} unknown`
    : null;
}

// The legend's genera, for a tree of several: those with a colour of their
// own, then the rest together.
function generaLegend(genera: string[]) {
  const own = GENUS_COLORS.length - 1;
  const named = genera.length <= own + 1 ? genera : genera.slice(0, own);
  const rest = genera.slice(named.length);
  return [
    ...named.map((name, k) => ({
      label: name === 'na' ? 'Genus unknown' : name,
      italic: name !== 'na',
      color: GENUS_COLORS[k],
      title: undefined as string | undefined,
    })),
    ...(rest.length
      ? [
          {
            label: `${rest.length} more genera`,
            italic: false,
            color: GENUS_COLORS[own],
            title: rest.filter((g) => g !== 'na').join(', '),
          },
        ]
      : []),
  ];
}

// Every orchid in a genus once, each linked to its seed parent and pollen
// parent, in one band per generation.
export default function GenusTreeChart({ stats }: { stats: GenusTreeStats }) {
  const { genus } = stats;
  const { data, error } = useSWR(
    `/api/genus-tree/${encodeURIComponent(genus.toLowerCase())}`,
    fetchTree,
    { revalidateOnFocus: false },
  );
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [tree, setTree] = React.useState<TreeCanvas3D | null>(null);
  const theme = THEMES[useResolvedTheme()];

  const [orientation, setOrientation] = React.useState<Orientation>('vertical');
  const [stack, setStack] = React.useState<Stack>('generation');
  const stackRef = React.useRef(stack);
  stackRef.current = stack;
  const [flat, setFlat] = React.useState(false);
  const flatRef = React.useRef(flat);
  flatRef.current = flat;
  const [selected, setSelected] = React.useState<number | null>(null);
  const [hovered, setHovered] = React.useState<{
    i: number;
    x: number;
    y: number;
  } | null>(null);

  const graph = React.useMemo(
    () =>
      buildGraph(data?.nodes ?? [], data?.edges ?? [], data?.genera ?? [genus]),
    [data, genus],
  );
  const bands = React.useMemo(() => orderBands(graph), [graph]);
  const lit = React.useMemo(
    () => (selected === null ? null : lineage(graph, selected)),
    [graph, selected],
  );

  // The settings from the URL, once on arrival.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const o = params.get(PARAMS.orientation);
    if (o === 'horizontal' || o === 'vertical') setOrientation(o);
    // Views since merged into one (3d-year, strata) or retired (3d,
    // timeline, family, boxes, dots) open it, the way they were if they
    // still can.
    const v = params.get(PARAMS.view);
    if (v !== null) {
      setParam(PARAMS.view, null);
      if (v === 'strata') setParam(PARAMS.stack, 'year');
    }
    // The refs too: the renderer, made in an effect below on this same
    // first pass, starts the way the URL says.
    if (v === 'strata' || params.get(PARAMS.stack) === 'year') {
      stackRef.current = 'year';
      setStack('year');
    }
    if (params.get(PARAMS.flat) === '1') {
      flatRef.current = true;
      setFlat(true);
    }
  }, []);
  // After reading it above, so the first render doesn't wipe it.
  React.useEffect(() => setParam(PARAMS.flat, flat ? '1' : null), [flat]);

  const changeOrientation = (value: Orientation) => {
    setOrientation(value);
    setParam(PARAMS.orientation, value === 'vertical' ? null : value);
  };

  const changeStack = (value: Stack) => {
    setStack(value);
    setParam(PARAMS.stack, value === 'generation' ? null : value);
  };

  // The renderer, once.
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const callbacks = {
      onSelect: (i: number | null) => select.current(i),
      onHover: (i: number | null, x: number, y: number) =>
        setHovered(i === null ? null : { i, x, y }),
      onFlat: setFlat,
    };
    const next = new TreeCanvas3D(
      canvas,
      callbacks,
      stackRef.current === 'year' ? 'strata' : 'date',
    );
    // The top view lasts until it's turned off, across visits.
    if (flatRef.current) next.setFlat(true, false);
    setTree(next);
    setHovered(null);
    return () => next.destroy();
  }, []);

  // Turning the axes moves every orchid to its place in the other.
  React.useEffect(() => {
    tree?.setArrangement(stack === 'year' ? 'strata' : 'date');
  }, [tree, stack]);

  // Theme and lineage first, so a new layout can frame the lineage.
  React.useEffect(() => tree?.setTheme(theme), [tree, theme]);
  React.useEffect(
    () => tree?.setLineage(lit, selected ?? -1),
    [tree, lit, selected],
  );
  React.useEffect(() => {
    if (data) tree?.setGraph(graph, bands, orientation);
  }, [tree, data, graph, bands, orientation]);

  // The orchid in the URL, once the tree is laid out: selected and framed.
  // Until then the URL is left alone, so the link survives the load. Back
  // and Forward bring their orchid back the same way.
  const restored = React.useRef(false);
  React.useEffect(() => {
    if (!data || !tree) return;
    const fromUrl = (animate: boolean) => {
      const id = new URLSearchParams(window.location.search).get(PARAMS.orchid);
      const i = id === null ? -1 : graph.ids.indexOf(id);
      if (i < 0) {
        if (id !== null) setParam(PARAMS.orchid, null);
        setSelected(null);
        return;
      }
      setSelected(i);
      setHovered(null);
      tree.frameNodes(lineage(graph, i).nodes, animate);
    };
    if (!restored.current) {
      restored.current = true;
      fromUrl(false);
    }
    const onPop = () => fromUrl(true);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [tree, data, graph]);

  // The selected orchid in the URL, so it can be linked to: each selection
  // a step in history.
  React.useEffect(() => {
    if (!restored.current) return;
    setParam(
      PARAMS.orchid,
      selected === null ? null : graph.ids[selected],
      true,
    );
  }, [selected, graph]);

  // What the stack is made of, for the top-view button.
  const [layer, layers] =
    stack === 'year' ? ['stratum', 'strata'] : ['generation', 'generations'];

  const toggleFlat = () => {
    tree?.setFlat(!flat);
  };

  // Picking an orchid, in the tree or the search, lights its lineage,
  // frames it and names it in the search.
  const find = (i: number) => {
    setSelected(i);
    // The view moves: a name shown under the pointer would be left behind.
    setHovered(null);
    tree?.frameNodes(lineage(graph, i).nodes);
  };
  const select = React.useRef<(i: number | null) => void>(() => {});
  select.current = (i) => (i === null ? setSelected(null) : find(i));

  const clear = () => setSelected(null);

  const isItalic = (i: number) => graph.kinds[i] <= 1;
  const kindLabel = (i: number) =>
    KIND_NAMES.find((l) => l.kind === KINDS[graph.kinds[i]])?.label ?? 'Hybrid';

  return (
    <div className={style.genusTree}>
      <H2 className='sr-only'>
        <i>{genus}</i> genus tree
      </H2>
      <Toolbar
        leading={
          <GenusInput
            value={genus.toLowerCase()}
            basePath='/learn/genus-tree'
          />
        }
        search={
          <Find
            names={graph.names}
            italic={isItalic}
            placeholder={
              graph.mixed
                ? `Find an orchid in the ${genus} tree`
                : `Find an orchid in ${genus}`
            }
            picked={selected}
            onPick={find}
            onClear={clear}
          />
        }
      />

      {/* Only while the tree loads, or if it couldn't. */}
      {!data && (
        <p className={style.summary}>
          {error
            ? error.message
            : `Gathering ${plural(stats.hybrids, 'hybrid', 'hybrids')}…`}
        </p>
      )}

      <div className={style.bar}>
        <ul className={style.legend}>
          {graph.mixed &&
            generaLegend(graph.genera).map((g) => (
              <li key={g.label} title={g.title}>
                <span
                  className={style.swatch}
                  style={{ background: g.color }}
                />
                {g.italic ? <i>{g.label}</i> : g.label}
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

        {/* The selected orchid: its name is in the search, the rest here. */}
        {selected !== null && lit && (
          <p className={style.selection}>
            <span>
              {kindLabel(selected)}
              {graph.years[selected] ? `, ${graph.years[selected]}` : ''}
            </span>
            {[true, false].map((seed) => {
              const note = parentNote(graph, selected, seed);
              return note && <span key={String(seed)}>{note}</span>;
            })}
            <span>
              {plural(lit.ancestors, 'ancestor', 'ancestors')},{' '}
              {plural(lit.descendants, 'descendant', 'descendants')}
            </span>
            <Link
              className={style.open}
              href={makeHrefGrex({
                id: graph.ids[selected],
                genus: graph.genera[graph.genusOf[selected]] ?? genus,
                epithet: graph.epithets[selected],
              })}
            >
              Open orchid page
            </Link>
          </p>
        )}
      </div>

      <div className={style.canvasWrap}>
        <canvas
          className={style.canvas}
          ref={canvasRef}
          role='img'
          aria-label={`Genus tree of ${genus}: ${plural(graph.n, 'orchid', 'orchids')} in ${bands.length} bands, ${orientation}`}
          aria-busy={!data}
        />

        {hovered && !tree?.labelled && (
          <div
            className={style.tooltip}
            style={{ left: hovered.x, top: hovered.y }}
            data-italic={isItalic(hovered.i)}
          >
            {graph.names[hovered.i]}
          </div>
        )}

        <div className={style.zoom}>
          <Button
            variant='outline'
            size='icon'
            aria-label='Zoom in'
            title='Zoom in'
            onClick={() => tree?.zoomBy(1.6)}
          >
            <Plus />
          </Button>
          <Button
            variant='outline'
            size='icon'
            aria-label='Zoom out'
            title='Zoom out'
            onClick={() => tree?.zoomBy(1 / 1.6)}
          >
            <Minus />
          </Button>
          <Button
            variant='outline'
            size='icon'
            aria-label='Show the whole tree'
            title='Show the whole tree'
            onClick={() => tree?.fit()}
          >
            <Maximize />
          </Button>
          <Button
            variant='outline'
            size='icon'
            aria-label={TURN[orientation]}
            title={TURN[orientation]}
            onClick={() =>
              changeOrientation(
                orientation === 'vertical' ? 'horizontal' : 'vertical',
              )
            }
          >
            {orientation === 'vertical' ? <Columns3 /> : <Rows3 />}
          </Button>
          <Button
            variant='outline'
            size='icon'
            aria-label={RESTACK[stack]}
            title={RESTACK[stack]}
            onClick={() =>
              changeStack(stack === 'generation' ? 'year' : 'generation')
            }
          >
            {stack === 'generation' ? <CalendarRange /> : <GitFork />}
          </Button>
          <Button
            variant='outline'
            size='icon'
            aria-label={
              flat
                ? `Spread the ${layers} apart`
                : `Look straight down, every ${layer} in one disc`
            }
            title={
              flat
                ? `Spread the ${layers} apart`
                : `Look straight down, every ${layer} in one disc`
            }
            aria-pressed={flat}
            onClick={toggleFlat}
          >
            {flat ? <Layers /> : <Disc3 />}
          </Button>
        </div>
      </div>
    </div>
  );
}
