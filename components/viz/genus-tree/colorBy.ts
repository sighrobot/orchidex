import { KIND_COLORS } from './draw';
import type { Graph } from './graph';

// What the genus tree's dots are coloured by: Orchidex's kind colours, or
// genus, registrant or originator, each its few largest in a colour of its
// own and the rest grey. Genus only for trees with orchids of other genera.
export type ColorBy = 'kind' | 'genus' | 'registrant' | 'originator';

export const COLOR_BY_LABELS: Record<ColorBy, string> = {
  kind: 'Kind',
  genus: 'Genus',
  registrant: 'Registrant',
  originator: 'Originator',
};

// Checked as a categorical palette for every pair, since any dot can sit
// beside any other, in each theme; kept apart from the seed parent's pink
// and the pollen parent's orange. More than three can't all be told apart,
// so the rest share the grey.
const SERIES = {
  light: ['#257de0', '#00b894', '#ec4647'],
  dark: ['#338ced', '#00a888', '#eb6263'],
};
const OTHER = '#97999a';

// Kinds as the rest of Orchidex shows them; 'hybrid' with complex.
const KIND_KEY = [
  { kind: 'species', label: 'Species' },
  { kind: 'natural', label: 'Natural hybrid' },
  { kind: 'primary', label: 'Primary hybrid' },
  { kind: 'complex', label: 'Complex hybrid' },
] as const;

export type ColorKey = {
  label: string;
  color: string;
  italic?: boolean;
  // The names a grey swatch stands for.
  title?: string;
  // A registrant's or originator's place in the graph's `people`.
  person?: number;
};

export type Coloring = {
  // Each orchid's colour, by its place in `palette`.
  groupOf: Uint8Array;
  palette: string[];
  key: ColorKey[];
};

export const colorByOptions = (g: Graph): ColorBy[] =>
  g.genera.length > 1
    ? ['kind', 'genus', 'registrant', 'originator']
    : ['kind', 'registrant', 'originator'];

export const defaultColorBy = (g: Graph): ColorBy =>
  g.mixed ? 'genus' : 'kind';

const MAX_LISTED = 12;
const listed = (names: string[]) =>
  names.length > MAX_LISTED
    ? `${names.slice(0, MAX_LISTED).join(', ')} and ${names.length - MAX_LISTED} more`
    : names.join(', ');

export function coloring(
  g: Graph,
  by: ColorBy,
  theme: 'light' | 'dark',
): Coloring {
  if (by === 'kind') {
    return {
      // KINDS' order, with 'hybrid' (last) folded into complex.
      groupOf: Uint8Array.from(g.kinds, (k) => Math.min(k, 3)),
      palette: KIND_KEY.map(({ kind }) => KIND_COLORS[kind]),
      key: KIND_KEY.map(({ kind, label }) => ({
        label,
        color: KIND_COLORS[kind],
      })),
    };
  }

  const [of, names] =
    by === 'genus'
      ? [g.genusOf, g.genera]
      : by === 'registrant'
        ? [g.registrantOf, g.people]
        : [g.originatorOf, g.people];

  const counts = new Map<number, number>();
  for (let i = 0; i < g.n; i++)
    if (of[i] >= 0) counts.set(of[i], (counts.get(of[i]) ?? 0) + 1);
  // Most orchids first; the tree's own genus always first.
  const order = Array.from(counts.keys()).sort(
    (a, b) =>
      (by === 'genus' ? Number(b === 0) - Number(a === 0) : 0) ||
      counts.get(b)! - counts.get(a)! ||
      a - b,
  );
  const series = SERIES[theme];
  const top = order.slice(0, series.length);
  const rest = order.slice(series.length);

  const place = new Map(top.map((c, k) => [c, k]));
  const other = top.length;
  const groupOf = new Uint8Array(g.n);
  let unknown = 0;
  for (let i = 0; i < g.n; i++) {
    groupOf[i] = place.get(of[i]) ?? other;
    if (of[i] < 0) unknown++;
  }

  const nameOf = (c: number) =>
    names[c] === 'na' ? 'Genus unknown' : (names[c] ?? '');
  const key: ColorKey[] = top.map((c, k) => ({
    label: nameOf(c),
    color: series[k],
    italic: by === 'genus' && names[c] !== 'na',
    person: by === 'genus' ? undefined : c,
  }));
  if (rest.length || unknown) {
    const noun = by === 'genus' ? ['genus', 'genera'] : ['other', 'others'];
    const parts: string[] = [];
    if (rest.length)
      parts.push(
        by === 'genus'
          ? `${rest.length} more ${rest.length === 1 ? noun[0] : noun[1]}`
          : `${rest.length} ${rest.length === 1 ? noun[0] : noun[1]}`,
      );
    if (unknown)
      parts.push(
        by === 'genus'
          ? 'genus unknown'
          : `no ${COLOR_BY_LABELS[by].toLowerCase()}`,
      );
    key.push({
      label: parts.join(', '),
      color: OTHER,
      title: rest.length ? listed(rest.map(nameOf)) : undefined,
    });
  }
  return { groupOf, palette: [...series.slice(0, top.length), OTHER], key };
}
