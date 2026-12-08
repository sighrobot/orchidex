'use client';

import React from 'react';
import Link from 'next/link';
import { Disc3, Layers, Maximize, Minus, Plus, X } from 'lucide-react';
import useSWR from 'swr';

import { Button } from '@/components/ui/button';
import { H2 } from 'components/layout';
import GenusInput from 'components/genus-input';
import Toolbar from 'components/toolbar/toolbar';
import { makeHrefGrex } from 'components/link/grex';
import { useResolvedTheme } from 'lib/hooks/useResolvedTheme';
import { DARK_COLORS } from 'lib/theme';

import {
  POLLEN_OUTSIDE,
  POLLEN_UNKNOWN,
  SEED_OUTSIDE,
  SEED_UNKNOWN,
  type GenusTreeData,
  type GenusTreeStats,
} from 'lib/genusTree';
import type { Kind } from 'lib/types';

import { buildGraph, KINDS, lineage } from './graph';
import { orderBands, type Orientation } from './layout';
import { KIND_COLORS, POLLEN_COLOR, SEED_COLOR, type Theme } from './draw';
import { FamilyTreeCanvas } from './family';
import { TreeCanvas3D } from './renderer3d';
import Find from './find';
import style from './style.module.scss';

const LEGEND: { kind: Kind; label: string }[] = [
  { kind: 'species', label: 'Species' },
  { kind: 'natural', label: 'Natural hybrid' },
  { kind: 'primary', label: 'Primary hybrid' },
  { kind: 'complex', label: 'Complex hybrid' },
];

const THEMES: Record<'light' | 'dark', Theme> = {
  light: { fg: '#000', bg: '#fff' },
  dark: { fg: DARK_COLORS.fg, bg: DARK_COLORS.bg },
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

type View = '3d' | 'family';

const VIEW_NAMES: View[] = ['3d', 'family'];

const VIEWS: { value: View; label: string; title: string }[] = [
  {
    value: '3d',
    label: '3D',
    title: 'Every orchid once, in a stack of discs',
  },
  {
    value: 'family',
    label: 'Family tree',
    title:
      'One orchid’s ancestors as a family tree, an orchid appearing again each time it was bred from',
  },
];

// What runs down the 3D stack; the other is rings on each disc.
type Stack = 'generation' | 'year';

const STACKS: { value: Stack; label: string; title: string }[] = [
  {
    value: 'generation',
    label: 'By generation',
    title:
      'A disc for each generation, cut like a tree trunk: a ring for each year, the oldest in the middle',
  },
  {
    value: 'year',
    label: 'By year',
    title:
      'Time down the stack in strata, oldest first; on each, a ring for each generation, species in the middle',
  },
];

// The URL keeps the view and orientation, so a link opens the tree as it
// was shared. Defaults are left out.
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

// A hybrid's seed parent or pollen parent when it isn't in the genus.
function parentNote(
  graph: ReturnType<typeof buildGraph>,
  i: number,
  seed: boolean,
): string | null {
  const role = seed ? 'Seed parent' : 'Pollen parent';
  const f = graph.flags[i];
  if (f & (seed ? SEED_UNKNOWN : POLLEN_UNKNOWN)) return `${role} unknown`;
  if (f & (seed ? SEED_OUTSIDE : POLLEN_OUTSIDE)) {
    const p = graph.foreign.get(i)?.find(([s]) => s === seed);
    return p ? `${role}: ${p[1]} ${p[2]}` : `${role} from another genus`;
  }
  return null;
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string; title: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role='radiogroup' aria-label={label} className={style.segmented}>
      {options.map((o) => (
        <button
          key={o.value}
          type='button'
          role='radio'
          aria-checked={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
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
  const [tree, setTree] = React.useState<
    TreeCanvas3D | FamilyTreeCanvas | null
  >(null);
  const theme = THEMES[useResolvedTheme()];

  const [orientation, setOrientation] = React.useState<Orientation>('vertical');
  const [view, setView] = React.useState<View>('3d');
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
    () => buildGraph(data?.nodes ?? [], data?.edges ?? [], data?.foreign),
    [data],
  );
  const bands = React.useMemo(() => orderBands(graph), [graph]);
  const lit = React.useMemo(
    () => (selected === null ? null : lineage(graph, selected)),
    [graph, selected],
  );

  // The view and orientation from the URL, once on arrival.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const o = params.get(PARAMS.orientation);
    if (o === 'horizontal' || o === 'vertical') setOrientation(o);
    const v = params.get(PARAMS.view);
    if (VIEW_NAMES.includes(v as View)) setView(v as View);
    else if (v !== null) {
      // Views since merged into 3D (3d-year, strata) or retired (timeline,
      // boxes, dots) open 3D, the way they were if they still can.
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

  const changeView = (value: View) => {
    setView(value);
    setParam(PARAMS.view, value === '3d' ? null : value);
  };

  const changeStack = (value: Stack) => {
    setStack(value);
    setParam(PARAMS.stack, value === 'generation' ? null : value);
  };

  // A renderer for the view, on the same canvas.
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const callbacks = {
      onSelect: (i: number | null) => select.current(i),
      onHover: (i: number | null, x: number, y: number) =>
        setHovered(i === null ? null : { i, x, y }),
      onFlat: setFlat,
    };
    const next =
      view === 'family'
        ? new FamilyTreeCanvas(canvas, callbacks)
        : new TreeCanvas3D(
            canvas,
            callbacks,
            stackRef.current === 'year' ? 'strata' : 'date',
          );
    // The top view lasts until it's turned off, across views and visits.
    if (flatRef.current) next.setFlat(true, false);
    setTree(next);
    setHovered(null);
    return () => next.destroy();
  }, [view]);

  // Turning the axes moves every orchid to its place in the other.
  React.useEffect(() => {
    if (tree instanceof TreeCanvas3D)
      tree.setArrangement(stack === 'year' ? 'strata' : 'date');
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

  // What the stack is made of, for the help and the top-view button.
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

  const wild = graph.kinds.reduce((n, k) => n + (k <= 1 ? 1 : 0), 0);
  const isItalic = (i: number) => graph.kinds[i] <= 1;
  const short = stats.hybrids - stats.complete;
  const kindLabel = (i: number) =>
    LEGEND.find((l) => l.kind === KINDS[graph.kinds[i]])?.label ?? 'Hybrid';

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
            names={graph.epithets}
            italic={isItalic}
            placeholder={`Find an orchid in ${genus}`}
            picked={selected}
            onPick={find}
          />
        }
        secondary={
          <>
            <Segmented<View>
              label='View'
              options={VIEWS}
              value={view}
              onChange={changeView}
            />
            {view === '3d' && (
              <Segmented<Stack>
                label='Down the stack'
                options={STACKS}
                value={stack}
                onChange={changeStack}
              />
            )}
            <Segmented<Orientation>
              label='Orientation'
              options={ORIENTATIONS}
              value={orientation}
              onChange={changeOrientation}
            />
          </>
        }
      />

      <p className={style.summary}>
        {!data ? (
          error ? (
            error.message
          ) : (
            `Gathering ${plural(stats.hybrids, 'hybrid', 'hybrids')}…`
          )
        ) : (
          <>
            {plural(stats.hybrids, 'hybrid', 'hybrids')} over{' '}
            {plural(Math.max(0, bands.length - 1), 'generation', 'generations')}
            , bred from {fmt.format(wild)} species and natural hybrids.
            {view === 'family'
              ? ' Here one orchid’s ancestors make a family tree: the orchid at the bottom (or right), its seed parent and pollen parent beyond it, and theirs beyond them, so an orchid bred from more than once appears each time; point at one to outline everywhere it appears. A parent from another genus, or one the registry doesn’t identify, ends its branch in an outlined box. Click any orchid for its own tree.'
              : ' Each orchid appears once. Click one to see only its ancestors and descendants, and the background to see them all again.'}
            {short > 0 &&
              view !== 'family' &&
              ` ${plural(short, 'hybrid has', 'hybrids have')} a parent ${
                stats.outside && stats.unresolved
                  ? 'from another genus or unknown'
                  : stats.outside
                    ? 'from another genus'
                    : 'we can’t identify'
              }, drawn hollow.`}
            {view === '3d' &&
              stack === 'generation' &&
              ' Like the rings of a tree, each plate has the oldest orchids in the middle and the newest at the edge, a ring for each year and a darker one every five; species and others with no date fill the centre.'}
            {view === '3d' &&
              stack === 'year' &&
              ' Here time runs down the stack in strata of a span of years each (a decade, or more or less as the genus’s history needs), oldest at the top (or left), each orchid at the year it was registered; species and others with no date make the first. On each stratum the rings are generations: species in the middle, each generation a ring further out.'}
            {view === 'family'
              ? ' Drag to move it, scroll or pinch to zoom.'
              : ` Drag across the stack to spin it and along it to move through the ${layers}, ⌘- or ctrl-drag (or two fingers) to tilt it, scroll to zoom; the disc button looks straight down the stack, every ${layer} in one disc, and back.`}
          </>
        )}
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
        {short > 0 && view !== 'family' && (
          <li>
            <span className={style.hollow} />
            Parent outside the genus or unknown
          </li>
        )}
      </ul>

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
            {graph.epithets[hovered.i]}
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
          {view !== 'family' && (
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
          )}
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
            <div className={`${style.meta} ${style.detail}`}>
              {kindLabel(selected)}
              {graph.years[selected] ? `, ${graph.years[selected]}` : ''}
            </div>
            {[true, false].map((seed) => {
              const note = parentNote(graph, selected, seed);
              return (
                note && (
                  <div
                    key={String(seed)}
                    className={`${style.meta} ${style.detail}`}
                  >
                    {note}
                  </div>
                )
              );
            })}
            <div className={style.foot}>
              <span className={style.meta}>
                {plural(lit.ancestors, 'ancestor', 'ancestors')},{' '}
                {plural(lit.descendants, 'descendant', 'descendants')}
              </span>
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
          </div>
        )}
      </div>
    </div>
  );
}
