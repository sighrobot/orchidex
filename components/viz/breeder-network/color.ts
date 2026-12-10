import { KINDS as DOMINANCE } from 'components/viz/dominance/kinds';

import type { Graph } from '../genus-tree/graph';

// Breeders coloured by their main genus: the most common ones in the
// genus dominance chart's colours, the rest grey.
const SHOWN = 10;
const OTHER = '#97999a';

export type GenusKey = { label: string; color: string; italic: boolean };

export function genusColoring(g: Graph) {
  const counts = new Map<number, number>();
  for (let i = 0; i < g.n; i++)
    counts.set(g.genusOf[i], (counts.get(g.genusOf[i]) ?? 0) + 1);
  // The last place holds every genus past it, when there are more: grey.
  const folded = (c: number) => c === 255 && g.genera.length > 256;
  const top = Array.from(counts.keys())
    .filter((c) => !folded(c))
    .sort((a, b) => counts.get(b)! - counts.get(a)! || a - b)
    .slice(0, SHOWN);
  const rank = new Map(top.map((c, k) => [c, k]));
  const palette = [...DOMINANCE.genus.palette.slice(0, SHOWN), OTHER];
  const groupOf = Uint8Array.from(g.genusOf, (c) => rank.get(c) ?? SHOWN);
  const key: GenusKey[] = top.map((c, k) => ({
    label: g.genera[c] === 'na' ? 'Genus unknown' : g.genera[c],
    color: palette[k],
    italic: g.genera[c] !== 'na',
  }));
  if (counts.size > top.length)
    key.push({ label: 'Other genera', color: OTHER, italic: false });
  return { groupOf, palette, key };
}
