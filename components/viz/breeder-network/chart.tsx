'use client';

import React from 'react';
import Link from 'next/link';
import {
  CalendarRange,
  Columns3,
  Maximize,
  Minus,
  Network as NetworkIcon,
  Plus,
  Rows3,
  X,
} from 'lucide-react';
import useSWR from 'swr';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { H2 } from 'components/layout';
import Toolbar from 'components/toolbar/toolbar';
import { makeHrefPeople } from 'components/link/people';
import { useResolvedTheme } from 'lib/hooks/useResolvedTheme';
import { DARK_COLORS } from 'lib/theme';

import type { BreederNetworkData } from 'lib/breederNetwork';

import { POLLEN_COLOR, SEED_COLOR, type Theme } from '../genus-tree/draw';
import type { Orientation } from '../genus-tree/layout';
import { type Around, TreeCanvas3D } from '../genus-tree/renderer3d';
import Find from '../genus-tree/find';
import treeStyle from '../genus-tree/style.module.scss';
import { genusColoring } from './color';
import BreederFlow from './flow';
import {
  buildNetwork,
  MIN_CROSSES,
  neighbours,
  partners,
  REACH,
  type Partner,
} from './graph';
import BreederMap from './map';
import style from './style.module.scss';
import BreederTimeline from './timeline';
import { type Hover, type ViewName, VIEWS } from './views';

const THEMES: Record<'light' | 'dark', Theme> = {
  light: { fg: '#000', bg: '#fff' },
  dark: { fg: DARK_COLORS.fg, bg: DARK_COLORS.bg },
};

const TURN: Record<Orientation, string> = {
  vertical: 'Lay it out from left to right',
  horizontal: 'Lay it out from top to bottom',
};

// What runs down the stack: time, in strata, each a disc with the most
// used breeders in the middle; or how widely used, a plate each, with a
// ring for each year.
type Stack = 'year' | 'reach';
const RESTACK: Record<Stack, string> = {
  year: 'How widely used down the stack, and a ring for each year',
  reach: 'Years down the stack, in strata',
};

const AROUND_LABELS: Partial<Record<Around, string>> = {
  genus: 'Main genus',
  date: 'Date',
  lineage: 'Links',
};
const AROUND_CHOICES = Object.keys(AROUND_LABELS) as Around[];
const AROUND_DEFAULT: Around = 'genus';

const PARAMS = {
  view: 'view',
  orientation: 'layout',
  stack: 'stack',
  around: 'around',
  min: 'min',
  person: 'person',
};

// Partners listed on the card before "and N more".
const LISTED = 8;

const fmt = new Intl.NumberFormat('en-US');
const plural = (n: number, one: string, many: string) =>
  `${fmt.format(n)} ${n === 1 ? one : many}`;

const setParam = (name: string, value: string | null, push = false) => {
  const url = new URL(window.location.href);
  if (url.searchParams.get(name) === value) return;
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  if (push) window.history.pushState(window.history.state, '', url);
  else window.history.replaceState(window.history.state, '', url);
};

const fetchNetwork = async (url: string): Promise<BreederNetworkData> => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load the network (${res.status})`);
  return res.json();
};

const years = (y0: number | null, y1: number | null) =>
  y0 === null ? '' : y0 === y1 || y1 === null ? String(y0) : `${y0}–${y1}`;

// A partner's crosses, as the card's note and title.
const crosses = ({ seed, pollen }: Partner) => fmt.format(seed + pollen);
const crossesTitle = ({ seed, pollen }: Partner) =>
  [
    seed && plural(seed, 'cross as seed parent', 'crosses as seed parent'),
    pollen &&
      plural(pollen, 'cross as pollen parent', 'crosses as pollen parent'),
  ]
    .filter(Boolean)
    .join(', ');

// Every breeder in the RHS register linked to each breeder whose hybrids
// they used as seed parent or pollen parent: the genus tree's canvas,
// with breeders for orchids.
export default function BreederNetworkChart() {
  const { data, error } = useSWR('/api/breeder-network', fetchNetwork, {
    revalidateOnFocus: false,
  });
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [tree, setTree] = React.useState<TreeCanvas3D | null>(null);
  const theme = THEMES[useResolvedTheme()];

  const [orientation, setOrientation] = React.useState<Orientation>('vertical');
  const [stack, setStack] = React.useState<Stack>('year');
  const stackRef = React.useRef(stack);
  stackRef.current = stack;
  const [around, setAround] = React.useState<Around>(AROUND_DEFAULT);
  const aroundRef = React.useRef(around);
  aroundRef.current = around;
  const [min, setMin] = React.useState(MIN_CROSSES[0]);
  // The selected breeder by name, so it lasts while the network loads and
  // as the links shown change.
  const [person, setPerson] = React.useState<string | null>(null);
  const [hovered, setHovered] = React.useState<Hover | null>(null);
  const [view, setView] = React.useState<ViewName>('stack');

  const net = React.useMemo(() => buildNetwork(data, min), [data, min]);
  const { graph, bands } = net;
  const colors = React.useMemo(() => genusColoring(graph), [graph]);
  const selected = person === null ? null : (graph.indexOf.get(person) ?? null);
  const lit = React.useMemo(
    () => (selected === null ? null : neighbours(graph, selected)),
    [graph, selected],
  );

  // Breeders for the search, most used first.
  const findOrder = React.useMemo(
    () =>
      Array.from({ length: graph.n }, (_, i) => i).sort(
        (a, b) => net.usedBy[b] - net.usedBy[a] || a - b,
      ),
    [graph, net],
  );
  const findNames = React.useMemo(
    () => findOrder.map((i) => graph.names[i]),
    [graph, findOrder],
  );

  // The settings from the URL, once on arrival; the refs too, so the
  // renderer, made below on this same pass, starts that way.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const v = params.get(PARAMS.view) as ViewName | null;
    if (v && VIEWS.some((x) => x.view === v)) setView(v);
    const o = params.get(PARAMS.orientation);
    if (o === 'horizontal' || o === 'vertical') setOrientation(o);
    if (params.get(PARAMS.stack) === 'reach') {
      stackRef.current = 'reach';
      setStack('reach');
    }
    const a = params.get(PARAMS.around) as Around | null;
    if (a && AROUND_CHOICES.includes(a)) {
      aroundRef.current = a;
      setAround(a);
    }
    const m = Number(params.get(PARAMS.min));
    if (MIN_CROSSES.includes(m)) setMin(m);
    const who = params.get(PARAMS.person);
    if (who) setPerson(who);
    const onPop = () =>
      setPerson(new URLSearchParams(window.location.search).get(PARAMS.person));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Each pick a step in history, so Back returns to the last breeder.
  const changePerson = (name: string | null) => {
    setPerson(name);
    setParam(PARAMS.person, name, true);
  };
  const changeMin = (value: number) => {
    setMin(value);
    setParam(PARAMS.min, value === MIN_CROSSES[0] ? null : String(value));
  };
  const changeAround = (value: Around) => {
    setAround(value);
    setParam(PARAMS.around, value === AROUND_DEFAULT ? null : value);
  };
  const changeStack = (value: Stack) => {
    setStack(value);
    setParam(PARAMS.stack, value === 'year' ? null : value);
  };
  const changeView = (value: ViewName) => {
    setView(value);
    setHovered(null);
    setParam(PARAMS.view, value === 'stack' ? null : value);
  };
  const changeOrientation = (value: Orientation) => {
    setOrientation(value);
    setParam(PARAMS.orientation, value === 'vertical' ? null : value);
  };

  // The renderer, once.
  const select = React.useRef<(i: number | null) => void>(() => {});
  select.current = (i) => changePerson(i === null ? null : graph.names[i]);
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const next = new TreeCanvas3D(
      canvas,
      {
        onSelect: (i) => select.current(i),
        onHover: (i, x, y) => setHovered(i === null ? null : { i, x, y }),
      },
      stackRef.current === 'year' ? 'strata' : 'date',
      aroundRef.current,
    );
    setTree(next);
    return () => next.destroy();
  }, []);

  React.useEffect(() => {
    tree?.setArrangement(stack === 'year' ? 'strata' : 'date');
  }, [tree, stack]);
  React.useEffect(() => {
    tree?.setAround(around);
  }, [tree, around]);
  React.useEffect(() => tree?.setTheme(theme), [tree, theme]);
  React.useEffect(
    () => tree?.setColors(colors.groupOf, colors.palette),
    [tree, colors],
  );
  React.useEffect(
    () => tree?.setLineage(lit, selected ?? -1),
    [tree, lit, selected],
  );
  React.useEffect(() => {
    if (data)
      tree?.setGraph(
        graph,
        bands,
        orientation,
        REACH.map((r) => r.label),
      );
  }, [tree, data, graph, bands, orientation]);

  const usedFrom = React.useMemo(
    () =>
      data && selected !== null
        ? partners(net, data, selected, min, 'from')
        : [],
    [net, data, selected, min],
  );
  const usedBy = React.useMemo(
    () =>
      data && selected !== null ? partners(net, data, selected, min, 'by') : [],
    [net, data, selected, min],
  );

  const about = (i: number) => {
    const [, , y0, y1, count] = data!.people[net.personOf[i]];
    const genus = graph.genera[data!.people[net.personOf[i]][5]];
    return { y0, y1, count, genus };
  };

  const partnerList = (title: string, list: Partner[], none: string) => (
    <div className={style.partners}>
      <h3>{title}</h3>
      {list.length ? (
        <ul>
          {list.slice(0, LISTED).map((p) => (
            <li key={p.node}>
              <button
                type='button'
                onClick={() => changePerson(graph.names[p.node])}
              >
                {graph.names[p.node]}
              </button>
              <span title={crossesTitle(p)}>{crosses(p)}</span>
            </li>
          ))}
          {list.length > LISTED && (
            <li className={style.more}>
              and {fmt.format(list.length - LISTED)} more
            </li>
          )}
        </ul>
      ) : (
        <p>{none}</p>
      )}
    </div>
  );

  const minNote = min > 1 ? ` of ${fmt.format(min)} or more crosses` : '';
  const fitLabel =
    selected !== null ? 'Fit their links' : 'Show the whole network';

  return (
    <div className={treeStyle.genusTree}>
      <H2 className='sr-only'>Breeder network</H2>
      <Toolbar
        search={
          <Find
            names={findNames}
            italic={() => false}
            placeholder='Find a breeder'
            picked={(() => {
              const k = selected === null ? -1 : findOrder.indexOf(selected);
              return k < 0 ? null : k;
            })()}
            onPick={(k) => changePerson(findNames[k])}
            onClear={() => changePerson(null)}
            suggest
            detail={(k) => fmt.format(net.usedBy[findOrder[k]])}
          />
        }
        secondary={
          <label className={treeStyle.colorBy}>
            Links of
            <Select
              value={String(min)}
              onValueChange={(v) => changeMin(Number(v))}
            >
              <SelectTrigger size='sm' aria-label='Fewest crosses a link stands for'>
                <SelectValue>
                  {min === 1 ? 'any crosses' : `${min}+ crosses`}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {MIN_CROSSES.map((m) => (
                  <SelectItem key={m} value={String(m)}>
                    {m === 1 ? 'any crosses' : `${m}+ crosses`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        }
      />

      <p className={treeStyle.summary}>
        {error
          ? error.message
          : !data
            ? 'Gathering every breeder’s crosses…'
            : `${plural(graph.n, 'breeder', 'breeders')} linked in ${plural(
                net.pairs,
                'pair',
                'pairs',
              )}${minNote}: each to the breeders whose hybrids they used as a seed parent or pollen parent.`}
      </p>

      <div className={treeStyle.bar}>
        <div className={style.views} role='group' aria-label='View'>
          {VIEWS.map((v) => (
            <button
              key={v.view}
              type='button'
              title={v.title}
              aria-pressed={view === v.view}
              onClick={() => changeView(v.view)}
            >
              {v.label}
            </button>
          ))}
        </div>
        <label
          className={`${treeStyle.colorBy} ${view === 'stack' ? '' : style.hidden}`}
        >
          Position by
          <Select
            value={around}
            onValueChange={(v) => changeAround(v as Around)}
          >
            <SelectTrigger size='sm' aria-label='Position by'>
              <SelectValue>{AROUND_LABELS[around]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {AROUND_CHOICES.map((option) => (
                <SelectItem key={option} value={option}>
                  {AROUND_LABELS[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <ul className={treeStyle.legend} aria-label='Main genus'>
          {colors.key.map((k) => (
            <li key={k.label}>
              <span
                className={treeStyle.swatch}
                style={{ background: k.color }}
              />
              {k.italic ? <i>{k.label}</i> : k.label}
            </li>
          ))}
          <li>
            <span
              className={treeStyle.line}
              style={{ background: SEED_COLOR }}
            />
            Used as seed parent
          </li>
          <li>
            <span
              className={treeStyle.line}
              style={{ background: POLLEN_COLOR }}
            />
            Used as pollen parent
          </li>
        </ul>
      </div>

      <div>
        {person !== null && view !== 'flow' && (
          <div className={treeStyle.card} aria-live='polite'>
            <button
              type='button'
              className={treeStyle.cardClose}
              aria-label='Clear selection'
              title='Clear selection'
              onClick={() => changePerson(null)}
            >
              <X size={16} />
            </button>
            <div className={treeStyle.personName}>
              <Link
                href={makeHrefPeople({ registrant_name: person }, 'registrant')}
                prefetch={false}
              >
                {person}
              </Link>
            </div>
            {!data ? (
              <p className={treeStyle.cardMeta}>Loading…</p>
            ) : selected === null ? (
              <p className={treeStyle.cardMeta}>
                No links{minNote} to another breeder
              </p>
            ) : (
              <>
                <p className={treeStyle.cardMeta}>
                  {(() => {
                    const { y0, y1, count, genus } = about(selected);
                    return (
                      <>
                        {plural(count, 'registration', 'registrations')}{' '}
                        originated
                        {y0 !== null ? `, ${years(y0, y1)}` : ''}
                        {genus && genus !== 'na' && (
                          <>
                            , mostly <i>{genus}</i>
                          </>
                        )}
                      </>
                    );
                  })()}
                </p>
                <div className={style.partnerLists}>
                  {partnerList(
                    `Used plants of ${plural(usedFrom.length, 'breeder', 'breeders')}`,
                    usedFrom,
                    'None',
                  )}
                  {partnerList(
                    `Plants used by ${plural(usedBy.length, 'breeder', 'breeders')}`,
                    usedBy,
                    'None',
                  )}
                </div>
                <p className={treeStyle.cardMeta}>
                  Counts are crosses: hover one for seed parent and pollen
                  parent.
                </p>
              </>
            )}
          </div>
        )}

        <div className={treeStyle.canvasWrap}>
          {data && view !== 'stack' && (() => {
            const props = {
              net,
              data,
              min,
              colors,
              theme,
              selected,
              onSelect: (i: number | null) =>
                changePerson(i === null ? null : graph.names[i]),
              onHover: setHovered,
            };
            return view === 'map' ? (
              <BreederMap {...props} />
            ) : view === 'timeline' ? (
              <BreederTimeline {...props} />
            ) : (
              <BreederFlow {...props} />
            );
          })()}
          <canvas
            className={`${treeStyle.canvas} ${view === 'stack' ? '' : style.hidden}`}
            ref={canvasRef}
            role='img'
            aria-label={`Breeder network: ${plural(graph.n, 'breeder', 'breeders')} in ${plural(net.pairs, 'linked pair', 'linked pairs')}`}
            aria-busy={!data}
          />

          {hovered && data && (
            <div
              className={treeStyle.tooltip}
              style={{ left: hovered.x, top: hovered.y }}
            >
              {(() => {
                const { y0, y1, count, genus } = about(hovered.i);
                return (
                  <div className={style.hover}>
                    <strong>{graph.names[hovered.i]}</strong>
                    <span>
                      {plural(count, 'registration', 'registrations')}
                      {y0 !== null ? `, ${years(y0, y1)}` : ''}
                      {genus && genus !== 'na' && (
                        <>
                          , mostly <i>{genus}</i>
                        </>
                      )}
                    </span>
                    <span>
                      Plants used by{' '}
                      {plural(net.usedBy[hovered.i], 'breeder', 'breeders')}
                      {' · '}used plants of{' '}
                      {plural(net.used[hovered.i], 'breeder', 'breeders')}
                    </span>
                  </div>
                );
              })()}
            </div>
          )}

          <div
            className={`${treeStyle.zoom} ${view === 'stack' ? '' : style.hidden}`}
          >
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
              aria-label={fitLabel}
              title={fitLabel}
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
              onClick={() => changeStack(stack === 'year' ? 'reach' : 'year')}
            >
              {stack === 'year' ? <NetworkIcon /> : <CalendarRange />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
