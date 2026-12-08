import type { KINDS } from './graph';

// Colours and text helpers the genus tree's canvas shares with its chart.

export const KIND_COLORS: Record<(typeof KINDS)[number], string> = {
  species: 'rgb(103, 187, 110)',
  natural: 'rgb(91, 175, 248)',
  primary: 'rgb(130, 168, 248)',
  complex: '#97999a',
  hybrid: '#97999a',
};
export const SEED_COLOR = 'rgb(218, 112, 214)';
export const POLLEN_COLOR = 'rgb(232, 160, 40)';
// A tree made of several genera colours its dots by genus: the tree's own,
// the three with most orchids, then the rest in grey.
export const GENUS_COLORS = [
  '#3e7bfa',
  '#12a594',
  '#8e4ec6',
  '#a1683d',
  '#97999a',
];

export type Theme = { fg: string; bg: string };

// Colours mixed ahead of time, so the canvas fills and strokes opaque:
// drawing tens of thousands of shapes with transparency is many times
// slower. `t` is how much of `a` (as an opacity over `b` would give).
const rgbOf = (c: string): number[] => {
  if (c.startsWith('#')) {
    const h = c.length === 4 ? c.replace(/\w/g, (d) => d + d) : c;
    return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  return (c.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
};
export const mixColor = (a: string, b: string, t: number) => {
  const x = rgbOf(a);
  const y = rgbOf(b);
  return `rgb(${x.map((v, i) => Math.round(y[i] + (v - y[i]) * t)).join(',')})`;
};

// How dark a link is, as an opacity of the text colour, before crowding.
export const EDGE_ALPHA = 0.18;

// `text`, cut with an ellipsis to fit `room` pixels in ctx's font.
export function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  room: number,
) {
  if (ctx.measureText(text).width <= room) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + '…').width <= room) lo = mid;
    else hi = mid - 1;
  }
  return lo ? text.slice(0, lo).trimEnd() + '…' : '';
}
