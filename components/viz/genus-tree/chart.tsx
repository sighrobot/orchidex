'use client';

import React from 'react';
import Link from 'next/link';
import {
  CalendarRange,
  Columns3,
  GitFork,
  Maximize,
  Minus,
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
import { GrexCompact } from 'components/grex/compact';
import { H2 } from 'components/layout';
import GenusInput from 'components/genus-input';
import Toolbar from 'components/toolbar/toolbar';
import { makeHrefGrex } from 'components/link/grex';
import { makeHrefPeople } from 'components/link/people';
import { useResolvedTheme } from 'lib/hooks/useResolvedTheme';
import { DARK_COLORS } from 'lib/theme';

import {
  POLLEN_UNKNOWN,
  SEED_UNKNOWN,
  type GenusTreeData,
  type GenusTreeStats,
} from 'lib/genusTree';
import type { Grex, Kind } from 'lib/types';

import {
  buildGraph,
  KINDS,
  lineage,
  personCounts,
  personLineage,
  type PersonRole,
} from './graph';
import { orderBands, type Orientation } from './layout';
import { POLLEN_COLOR, SEED_COLOR, type Theme } from './draw';
import {
  COLOR_BY_LABELS,
  colorByOptions,
  coloring,
  defaultColorBy,
  type ColorBy,
} from './colorBy';
import { type Around, TreeCanvas3D } from './renderer3d';
import Find from './find';
import GenusTimeline from './timeline';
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

// The URL keeps the stack, orientation, colours, person and orchid, so a
// link opens the tree as it was shared. Defaults are left out. `view` is
// only read, from links made before the views became one.
const PARAMS = {
  mode: 'mode',
  orientation: 'layout',
  view: 'view',
  stack: 'stack',
  orchid: 'id',
  color: 'color',
  around: 'around',
  person: 'person',
  role: 'role',
  ancestors: 'anc',
};

// The tree in 3D, or flat on a timeline: years across, generations down.
type Mode = '3d' | 'timeline';
const MODES: { mode: Mode; label: string; title: string }[] = [
  { mode: '3d', label: '3D', title: 'Generations or years stacked in 3D' },
  {
    mode: 'timeline',
    label: 'Timeline',
    title: 'Registered across, by generation down',
  },
];

// Where orchids sit round their rings. Genus only for trees with
// orchids of other genera.
const AROUND_LABELS: Record<Around, string> = {
  lineage: 'Lineage',
  date: 'Date',
  registrant: 'Registrant',
  originator: 'Originator',
  genus: 'Genus',
  kind: 'Kind',
};
const AROUND_DEFAULT: Around = 'date';
const aroundOptions = (g: { genera: string[] }): Around[] =>
  (Object.keys(AROUND_LABELS) as Around[]).filter(
    (a) => a !== 'genus' || g.genera.length > 1,
  );

// The person highlight's role switch.
const ROLES: { role: PersonRole; label: string; verb: string }[] = [
  { role: 'either', label: 'Either', verb: 'registered or originated' },
  { role: 'registrant', label: 'Registrant', verb: 'registered' },
  { role: 'originator', label: 'Originator', verb: 'originated' },
];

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

// The selected orchid's full record, for its card.
const fetchGrex = async (url: string): Promise<Grex | null> => {
  const res = await fetch(url);
  if (!res.ok) return null;
  const rows: Grex[] = await res.json();
  return rows[0] ?? null;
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
  const themeName = useResolvedTheme();
  const theme = THEMES[themeName];

  const [mode, setMode] = React.useState<Mode>('3d');
  const [orientation, setOrientation] = React.useState<Orientation>('vertical');
  const [stack, setStack] = React.useState<Stack>('generation');
  const stackRef = React.useRef(stack);
  stackRef.current = stack;
  const [selected, setSelected] = React.useState<number | null>(null);
  const [hovered, setHovered] = React.useState<{
    i: number;
    x: number;
    y: number;
  } | null>(null);

  const graph = React.useMemo(
    () =>
      buildGraph(
        data?.nodes ?? [],
        data?.edges ?? [],
        data?.genera ?? [genus],
        data?.people,
      ),
    [data, genus],
  );

  // What the dots are coloured by: picked, or by default kind, or genus for
  // a tree largely of other genera. A pick the tree doesn't offer (genus,
  // in a tree of one genus) falls back to the default.
  const [colorPick, setColorPick] = React.useState<ColorBy | null>(null);
  const colorOptions = colorByOptions(graph);
  const colorDefault = defaultColorBy(graph);
  const colorBy =
    colorPick && colorOptions.includes(colorPick) ? colorPick : colorDefault;
  const colors = React.useMemo(
    () => coloring(graph, colorBy),
    [graph, colorBy],
  );
  const changeColorBy = (value: ColorBy) => {
    setColorPick(value);
    setParam(PARAMS.color, value === colorDefault ? null : value);
  };
  // Where orchids sit round their rings: picked, or by date. A pick the
  // tree doesn't offer falls back to date.
  const [aroundPick, setAroundPick] = React.useState<Around | null>(null);
  const aroundRef = React.useRef<Around>(AROUND_DEFAULT);
  const aroundChoices = aroundOptions(graph);
  const around =
    aroundPick && aroundChoices.includes(aroundPick)
      ? aroundPick
      : AROUND_DEFAULT;
  const changeAround = (value: Around) => {
    setAroundPick(value);
    setParam(PARAMS.around, value === AROUND_DEFAULT ? null : value);
  };
  const bands = React.useMemo(() => orderBands(graph), [graph]);
  // A registrant's or originator's orchids lit, by name, so it lasts while
  // the tree loads; the selected orchid's lineage, when there is one, is
  // lit over it.
  const [person, setPerson] = React.useState<string | null>(null);
  const [role, setRole] = React.useState<PersonRole>('either');
  const [withAncestors, setWithAncestors] = React.useState(false);
  const personIndex = person === null ? -1 : graph.people.indexOf(person);
  const personLit = React.useMemo(
    () =>
      personIndex < 0
        ? null
        : personLineage(graph, personIndex, role, withAncestors),
    [graph, personIndex, role, withAncestors],
  );
  // The people in the tree in the role, most orchids first, for the picker.
  const counts = React.useMemo(() => personCounts(graph, role), [graph, role]);
  const peopleOrder = React.useMemo(
    () =>
      graph.people
        .map((_, p) => p)
        .filter((p) => counts[p] > 0)
        .sort((a, b) => counts[b] - counts[a] || a - b),
    [graph, counts],
  );
  const peopleNames = React.useMemo(
    () => peopleOrder.map((p) => graph.people[p]),
    [graph, peopleOrder],
  );
  const selectedLit = React.useMemo(
    () => (selected === null ? null : lineage(graph, selected)),
    [graph, selected],
  );
  const lit = selectedLit ?? personLit;
  const fitLabel =
    selected !== null
      ? 'Fit the lineage'
      : personLit
        ? `Fit ${person}'s orchids`
        : 'Show the whole tree';

  // Settings carried over from another genus that don't fit this tree
  // leave the URL once it's loaded: a person with no orchids in it, or
  // genus colours in a tree of one genus. The rest stay.
  React.useEffect(() => {
    if (!data) return;
    if (person !== null && personIndex < 0) {
      setPerson(null);
      setParam(PARAMS.person, null);
    }
    if (colorPick && !colorOptions.includes(colorPick)) {
      setColorPick(null);
      setParam(PARAMS.color, null);
    }
    if (aroundPick && !aroundChoices.includes(aroundPick)) {
      setAroundPick(null);
      setParam(PARAMS.around, null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, graph, person, colorPick, aroundPick]);

  // The settings from the URL, once on arrival.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get(PARAMS.mode) === 'timeline') setMode('timeline');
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
    // The top view, since retired, leaves the URL.
    setParam('flat', null);
    // The ref too: the renderer, made in an effect below on this same
    // first pass, starts the way the URL says.
    if (v === 'strata' || params.get(PARAMS.stack) === 'year') {
      stackRef.current = 'year';
      setStack('year');
    }
    const c = params.get(PARAMS.color);
    if (c && c in COLOR_BY_LABELS) setColorPick(c as ColorBy);
    // The ref too, so the renderer starts that way.
    const a = params.get(PARAMS.around);
    if (a && a in AROUND_LABELS) {
      aroundRef.current = a as Around;
      setAroundPick(a as Around);
    }
    const who = params.get(PARAMS.person);
    if (who) setPerson(who);
    const r = params.get(PARAMS.role);
    if (r === 'registrant' || r === 'originator') setRole(r);
    if (params.get(PARAMS.ancestors) === '1') setWithAncestors(true);
  }, []);

  const changePerson = (name: string | null) => {
    setPerson(name);
    setParam(PARAMS.person, name);
    if (name !== null) setSelected(null);
  };
  const changeRole = (value: PersonRole) => {
    setRole(value);
    setParam(PARAMS.role, value === 'either' ? null : value);
  };
  const changeAncestors = (value: boolean) => {
    setWithAncestors(value);
    setParam(PARAMS.ancestors, value ? '1' : null);
  };

  const changeMode = (value: Mode) => {
    setMode(value);
    setHovered(null);
    setParam(PARAMS.mode, value === '3d' ? null : value);
  };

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
    };
    const next = new TreeCanvas3D(
      canvas,
      callbacks,
      stackRef.current === 'year' ? 'strata' : 'date',
      aroundRef.current,
    );
    setTree(next);
    setHovered(null);
    return () => next.destroy();
  }, []);

  // Turning the axes moves every orchid to its place in the other.
  React.useEffect(() => {
    tree?.setArrangement(stack === 'year' ? 'strata' : 'date');
  }, [tree, stack]);

  // Moving round the rings, each orchid slides to its new place.
  React.useEffect(() => {
    tree?.setAround(around);
  }, [tree, around]);

  // Theme and lineage first, so a new layout can frame the lineage.
  React.useEffect(() => tree?.setTheme(theme), [tree, theme]);
  React.useEffect(
    () => tree?.setColors(colors.groupOf, colors.palette, colors.accentOf),
    [tree, colors],
  );
  React.useEffect(
    () => tree?.setLineage(lit, selected ?? -1),
    [tree, lit, selected],
  );
  React.useEffect(() => {
    if (data) tree?.setGraph(graph, bands, orientation);
  }, [tree, data, graph, bands, orientation]);

  // A person's orchids framed when they're picked or their highlight
  // changes; not when a selection over them is cleared.
  React.useEffect(() => {
    if (data && personLit?.count) tree?.frameNodes(personLit.nodes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, data, personLit]);

  // The orchid in the URL, once the tree is laid out: selected and framed.
  // Until then the URL is left alone, so the link survives the load. Back
  // and Forward bring their orchid back the same way.
  const restored = React.useRef(false);
  React.useEffect(() => {
    if (!data || !tree) return;
    const fromUrl = () => {
      const id = new URLSearchParams(window.location.search).get(PARAMS.orchid);
      const i = id === null ? -1 : graph.ids.indexOf(id);
      if (i < 0) {
        if (id !== null) setParam(PARAMS.orchid, null);
        setSelected(null);
        return;
      }
      setSelected(i);
    };
    if (!restored.current) {
      restored.current = true;
      fromUrl();
    }
    const onPop = () => fromUrl();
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

  // Picking an orchid, in the tree or the search, lights its lineage and
  // names it in the search. The view stays; the fit button frames it.
  const find = (i: number) => setSelected(i);
  const select = React.useRef<(i: number | null) => void>(() => {});
  select.current = (i) => (i === null ? setSelected(null) : find(i));

  const clear = () => setSelected(null);

  const selectedId = selected === null ? null : graph.ids[selected];
  const { data: selectedGrex, isLoading: grexLoading } = useSWR(
    selectedId ? `/api/grex?id=${encodeURIComponent(selectedId)}` : null,
    fetchGrex,
    { revalidateOnFocus: false },
  );

  const isItalic = (i: number) => graph.kinds[i] <= 1;
  const kindLabel = (i: number) =>
    KIND_NAMES.find((l) => l.kind === KINDS[graph.kinds[i]])?.label ?? 'Hybrid';

  // A hovered orchid as a grex, from what the tree has, for the same
  // card a selected one gets.
  const hoverGrex = (i: number): Grex => {
    const parent: Record<'seed' | 'pollen', number | null> = {
      seed: null,
      pollen: null,
    };
    for (let k = graph.parentStart[i]; k < graph.parentStart[i + 1]; k++) {
      const e = graph.parentList[k];
      parent[graph.edgeSeed[e] ? 'seed' : 'pollen'] = graph.edgeParent[e];
    }
    const genusOf = (j: number) => graph.genera[graph.genusOf[j]] ?? genus;
    const about = (role: 'seed' | 'pollen') => {
      const j = parent[role];
      return j === null
        ? {}
        : {
            [`${role}_parent_id`]: graph.ids[j],
            [`${role}_parent_genus`]: genusOf(j),
            [`${role}_parent_epithet`]: graph.epithets[j],
            [`${role}_parent_kind`]: KINDS[graph.kinds[j]],
          };
    };
    const y = graph.years[i];
    const day = Number.isNaN(graph.when[i])
      ? null
      : Math.floor((graph.when[i] - (y ?? 0)) * (y! % 4 === 0 ? 366 : 365));
    const person = (p: number) => (p >= 0 ? graph.people[p] : '');
    return {
      id: graph.ids[i],
      genus: genusOf(i),
      epithet: graph.epithets[i],
      kind: KINDS[graph.kinds[i]],
      registrant_name: person(graph.registrantOf[i]),
      originator_name: person(graph.originatorOf[i]),
      date_of_registration:
        y === null || day === null
          ? ''
          : new Date(Date.UTC(y, 0, day + 1)).toISOString().slice(0, 10),
      ...about('seed'),
      ...about('pollen'),
    };
  };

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
            keepParams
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
        secondary={
          <div className={style.personFind}>
            <Find
              names={peopleNames}
              italic={() => false}
              placeholder='Highlight a registrant or originator'
              picked={(() => {
                const k = peopleOrder.indexOf(personIndex);
                return k < 0 ? null : k;
              })()}
              onPick={(k) => changePerson(peopleNames[k])}
              onClear={() => changePerson(null)}
              suggest
              detail={(k) => fmt.format(counts[peopleOrder[k]])}
            />
          </div>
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
        <div className={style.modes} role='group' aria-label='View'>
          {MODES.map((m) => (
            <button
              key={m.mode}
              type='button'
              title={m.title}
              aria-pressed={mode === m.mode}
              onClick={() => changeMode(m.mode)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <label
          className={style.colorBy}
          hidden={mode !== '3d'}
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
              {aroundChoices.map((option) => (
                <SelectItem key={option} value={option}>
                  {AROUND_LABELS[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className={style.colorBy}>
          Color by
          <Select
            value={colorBy}
            onValueChange={(v) => changeColorBy(v as ColorBy)}
          >
            <SelectTrigger size='sm' aria-label='Color by'>
              <SelectValue>{COLOR_BY_LABELS[colorBy]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {colorOptions.map((option) => (
                <SelectItem key={option} value={option}>
                  {COLOR_BY_LABELS[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <ul className={style.legend}>
          {colors.key.map((k) => (
            <li key={k.label} title={k.title}>
              {k.color && (
                <span
                  className={style.swatch}
                  style={{ background: k.color }}
                />
              )}
              {k.person !== undefined ? (
                // A person's name highlights their orchids.
                <button
                  type='button'
                  className={style.legendPerson}
                  title={`Highlight ${k.label}'s orchids`}
                  aria-pressed={k.person === personIndex}
                  onClick={() =>
                    changePerson(k.person === personIndex ? null : k.label)
                  }
                >
                  {k.label}
                </button>
              ) : k.italic ? (
                <i>{k.label}</i>
              ) : (
                k.label
              )}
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
      </div>

      {/* Above the tree. */}
      <div>
        {/* The selected orchid's card, as in Orchidex's lists, with what
          the tree adds. */}
        {selected !== null && selectedLit && (
          <div className={style.card} aria-live='polite'>
            <button
              type='button'
              className={style.cardClose}
              aria-label='Clear selection'
              title='Clear selection'
              onClick={clear}
            >
              <X size={16} />
            </button>
            {selectedGrex ? (
              <GrexCompact grex={selectedGrex} />
            ) : (
              <div className={style.cardFallback}>
                <span data-italic={isItalic(selected)}>
                  {graph.names[selected]}
                </span>
                {grexLoading ? (
                  <span className={style.cardMeta}>Loading…</span>
                ) : (
                  <span className={style.cardMeta}>
                    {kindLabel(selected)}
                    {graph.years[selected]
                      ? `, ${graph.years[selected]}`
                      : graph.published[selected]
                        ? `, published ${graph.published[selected]}`
                        : ''}
                    {' · '}
                    <Link
                      href={makeHrefGrex({
                        id: graph.ids[selected],
                        genus: graph.genera[graph.genusOf[selected]] ?? genus,
                        epithet: graph.epithets[selected],
                      })}
                    >
                      Open orchid page
                    </Link>
                  </span>
                )}
              </div>
            )}
            <p className={style.cardMeta}>
              {[true, false].map((seed) => {
                const note = parentNote(graph, selected, seed);
                return note && <span key={String(seed)}>{note} · </span>;
              })}
              {plural(selectedLit.ancestors, 'ancestor', 'ancestors')} and{' '}
              {plural(selectedLit.descendants, 'descendant', 'descendants')} in
              this tree
            </p>
          </div>
        )}

        {/* The person highlighted, when no orchid is selected over them. */}
        {selected === null && person !== null && (
          <div className={style.card} aria-live='polite'>
            <button
              type='button'
              className={style.cardClose}
              aria-label='Clear highlight'
              title='Clear highlight'
              onClick={() => changePerson(null)}
            >
              <X size={16} />
            </button>
            <div className={style.personName}>
              <Link
                href={makeHrefPeople({ registrant_name: person }, 'registrant')}
                prefetch={false}
              >
                {person}
              </Link>
            </div>
            <p className={style.cardMeta}>
              {!data
                ? 'Loading…'
                : personLit?.count
                  ? `${plural(personLit.count, 'orchid', 'orchids')} ${
                      ROLES.find((r) => r.role === role)!.verb
                    } in this tree${
                      personLit.years
                        ? personLit.years[0] === personLit.years[1]
                          ? `, ${personLit.years[0]}`
                          : `, ${personLit.years[0]}–${personLit.years[1]}`
                        : ''
                    }`
                  : `No orchids ${
                      ROLES.find((r) => r.role === role)!.verb
                    } in this tree`}
            </p>
            <div
              className={style.roles}
              role='group'
              aria-label='Their orchids'
            >
              {ROLES.map((r) => (
                <button
                  key={r.role}
                  type='button'
                  aria-pressed={role === r.role}
                  onClick={() => changeRole(r.role)}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <label className={style.check}>
              <input
                type='checkbox'
                checked={withAncestors}
                onChange={(e) => changeAncestors(e.target.checked)}
              />
              Show what they bred from
              {withAncestors && personLit
                ? ` (${plural(personLit.ancestors, 'ancestor', 'ancestors')})`
                : ''}
            </label>
          </div>
        )}

        <div className={style.canvasWrap}>
          {data && mode === 'timeline' && (
            <GenusTimeline
              graph={graph}
              bands={bands}
              lit={lit}
              focus={selected ?? -1}
              colors={colors}
              theme={theme}
              onSelect={(i) => select.current(i)}
              onHover={(i, x, y) => setHovered(i === null ? null : { i, x, y })}
            />
          )}
          <canvas
            hidden={mode !== '3d'}
            className={style.canvas}
            ref={canvasRef}
            role='img'
            aria-label={`Genus tree of ${genus}: ${plural(graph.n, 'orchid', 'orchids')} in ${bands.length} bands, ${orientation}`}
            aria-busy={!data}
          />

          {hovered && (
            <div
              className={style.tooltip}
              style={{ left: hovered.x, top: hovered.y }}
            >
              <GrexCompact grex={hoverGrex(hovered.i)} links={false} />
              {graph.publishedText[hovered.i] && (
                <div className={style.tooltipMeta}>
                  First published {graph.publishedText[hovered.i]}
                </div>
              )}
            </div>
          )}

          <div className={style.zoom} hidden={mode !== '3d'}>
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
              onClick={() =>
                changeStack(stack === 'generation' ? 'year' : 'generation')
              }
            >
              {stack === 'generation' ? <CalendarRange /> : <GitFork />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
