import { KINDS as DOMINANCE } from 'components/viz/dominance/kinds';

import {
  ACCENT_NATURAL,
  ACCENT_PRIMARY,
  INTERGENERIC_COLOR,
  KIND_COLORS,
} from './draw';
import type { Graph } from './graph';

// What the genus tree's dots are coloured by: Orchidex's kind colours, or
// genus, registrant or originator in the dominance charts' palettes. Genus
// only for trees with orchids of other genera.
export type ColorBy = 'kind' | 'genus' | 'registrant' | 'originator';

export const COLOR_BY_LABELS: Record<ColorBy, string> = {
  kind: 'Kind',
  genus: 'Genus',
  registrant: 'Registrant',
  originator: 'Originator',
};

// Genus, registrant and originator take the dominance charts' colors: each
// group the color at its rank in the tree, by orchids, cycling. Orchids
// with none (species have no registrant) are grey.
const NONE = '#97999a';

// Registrants and originators in the legend before "and N more". Genera
// are all listed.
const MAX_KEYS = 6;

// Kinds as the rest of Orchidex shows them; 'hybrid' with complex.
const KIND_KEY = [
  { kind: 'species', label: 'Species' },
  { kind: 'natural', label: 'Natural hybrid' },
  { kind: 'primary', label: 'Primary hybrid' },
  { kind: 'complex', label: 'Complex hybrid' },
] as const;

export type ColorKey = {
  label: string;
  // A CSS background: a color, or a gradient. None for the note on the
  // rest, whose colors repeat.
  color?: string;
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
  // By kind: intergeneric primary and natural hybrids, drawn with a
  // gradient (ACCENT_PRIMARY, ACCENT_NATURAL; 0 for none).
  accentOf?: Uint8Array;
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

// Each orchid's group (genus, registrant, originator or kind; -1 for
// none), and the groups in order: kinds as Orchidex lists them ('hybrid'
// with complex), the rest most orchids first, the tree's own genus always
// first.
export function groupsOf(
  g: Graph,
  by: ColorBy,
): { of: ArrayLike<number>; order: number[] } {
  if (by === 'kind')
    return {
      of: Uint8Array.from(g.kinds, (k) => Math.min(k, 3)),
      order: KIND_KEY.map((_, k) => k),
    };
  const of =
    by === 'genus'
      ? g.genusOf
      : by === 'registrant'
        ? g.registrantOf
        : g.originatorOf;
  const counts = new Map<number, number>();
  for (let i = 0; i < g.n; i++)
    if (of[i] >= 0) counts.set(of[i], (counts.get(of[i]) ?? 0) + 1);
  const order = Array.from(counts.keys()).sort(
    (a, b) =>
      (by === 'genus' ? Number(b === 0) - Number(a === 0) : 0) ||
      counts.get(b)! - counts.get(a)! ||
      a - b,
  );
  return { of, order };
}

export function coloring(g: Graph, by: ColorBy): Coloring {
  if (by === 'kind') {
    // KINDS' order, with 'hybrid' (last) folded into complex, and
    // intergeneric complex hybrids pink, after them.
    const pink = KIND_KEY.length;
    const groupOf = new Uint8Array(g.n);
    const accentOf = new Uint8Array(g.n);
    // Which of the intergeneric styles the tree has, for the legend.
    const has = new Set<string>();
    for (let i = 0; i < g.n; i++) {
      const kind = Math.min(g.kinds[i], 3);
      const ig = g.intergeneric[i] && KIND_KEY[kind].kind !== 'species';
      if (ig) has.add(KIND_KEY[kind].kind);
      groupOf[i] = ig && KIND_KEY[kind].kind === 'complex' ? pink : kind;
      if (ig && KIND_KEY[kind].kind === 'primary') accentOf[i] = ACCENT_PRIMARY;
      if (ig && KIND_KEY[kind].kind === 'natural') accentOf[i] = ACCENT_NATURAL;
    }
    const key: ColorKey[] = KIND_KEY.map(({ kind, label }) => ({
      label,
      color: KIND_COLORS[kind],
    }));
    // The dots' gradients, as CSS for the swatches.
    const gradient = (kind: 'primary' | 'natural') =>
      `linear-gradient(to bottom right, ${INTERGENERIC_COLOR}, ${KIND_COLORS[kind]})`;
    if (has.has('natural'))
      key.push({ label: 'Intergeneric natural', color: gradient('natural') });
    if (has.has('primary'))
      key.push({ label: 'Intergeneric primary', color: gradient('primary') });
    if (has.has('complex'))
      key.push({ label: 'Intergeneric complex', color: INTERGENERIC_COLOR });
    return {
      groupOf,
      palette: [
        ...KIND_KEY.map(({ kind }) => KIND_COLORS[kind]),
        INTERGENERIC_COLOR,
      ],
      accentOf,
      key,
    };
  }

  const names = by === 'genus' ? g.genera : g.people;
  const colors = DOMINANCE[by].palette;
  const { of, order } = groupsOf(g, by);
  const rank = new Map(order.map((c, k) => [c, k]));
  // One palette entry per color, the last for orchids with none.
  const none = colors.length;
  const groupOf = new Uint8Array(g.n);
  let unknown = 0;
  for (let i = 0; i < g.n; i++) {
    const k = rank.get(of[i]);
    groupOf[i] = k === undefined ? none : k % colors.length;
    if (k === undefined) unknown++;
  }

  const nameOf = (c: number) =>
    names[c] === 'na' ? 'Genus unknown' : (names[c] ?? '');
  const shown = by === 'genus' ? order.length : MAX_KEYS;
  const key: ColorKey[] = order.slice(0, shown).map((c, k) => ({
    label: nameOf(c),
    color: colors[k % colors.length],
    italic: by === 'genus' && names[c] !== 'na',
    person: by === 'genus' ? undefined : c,
  }));
  const rest = order.slice(shown);
  if (rest.length)
    key.push({
      label: `and ${rest.length} more`,
      title: listed(rest.map(nameOf)),
    });
  if (unknown)
    key.push({
      label:
        by === 'genus'
          ? 'Genus unknown'
          : `No ${COLOR_BY_LABELS[by].toLowerCase()}`,
      color: NONE,
    });
  return { groupOf, palette: [...colors, NONE], key };
}
