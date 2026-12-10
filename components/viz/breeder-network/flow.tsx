'use client';

import React from 'react';
import Link from 'next/link';

import { makeHrefPeople } from 'components/link/people';

import { POLLEN_COLOR, SEED_COLOR } from '../genus-tree/draw';
import { partners, type Partner } from './graph';
import style from './style.module.scss';
import type { ViewProps } from './views';

// One breeder at a time, as a flow: on the left the breeders whose plants
// went into their crosses, on the right those who used their plants, each
// band as thick as its crosses, seed parent and pollen parent in their
// colours. Partners run oldest at the top. Clicking one moves to them, so
// the network can be walked a breeder at a time.

const SHOWN = 12;
const GAP = 6;
const BAR = 10;
const LABEL = 190;
const HEADER = 44;
const MIN_BAND = 2;
// Room each partner's name needs, so thin bands' names don't meet.
const SLOT = 30;
const NARROW_SLOT = 16;

type Item = Partner & { other?: number };

// The `SHOWN` biggest, oldest first, and the rest as one.
function arrange(list: Partner[], yearOf: (i: number) => number): Item[] {
  const top: Item[] = list
    .slice(0, SHOWN)
    .sort((a, b) => yearOf(a.node) - yearOf(b.node) || a.node - b.node);
  const rest = list.slice(SHOWN);
  if (rest.length)
    top.push({
      node: -1,
      seed: rest.reduce((s, p) => s + p.seed, 0),
      pollen: rest.reduce((s, p) => s + p.pollen, 0),
      other: rest.length,
    });
  return top;
}

const fmt = new Intl.NumberFormat('en-US');

export default function BreederFlow({
  net,
  data,
  min,
  colors,
  selected,
  onSelect,
}: ViewProps) {
  const { graph } = net;
  const ref = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(900);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Without a pick, the breeder whose plants were used most.
  const me = React.useMemo(() => {
    if (selected !== null) return selected;
    let best = -1;
    for (let i = 0; i < graph.n; i++)
      if (best < 0 || net.usedBy[i] > net.usedBy[best]) best = i;
    return best;
  }, [selected, graph, net]);

  const yearOf = (i: number) => graph.years[i] ?? 9999;
  const left = React.useMemo(
    () => (me < 0 ? [] : arrange(partners(net, data, me, min, 'from'), yearOf)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [net, data, me, min],
  );
  const right = React.useMemo(
    () => (me < 0 ? [] : arrange(partners(net, data, me, min, 'by'), yearOf)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [net, data, me, min],
  );

  if (me < 0) return <div ref={ref} className={style.flow} />;

  const total = (list: Item[]) => list.reduce((s, p) => s + p.seed + p.pollen, 0);
  const tl = total(left);
  const tr = total(right);
  // One scale for both sides, so a band's thickness means the same on each.
  const room = 520;
  const gaps = (list: Item[]) => Math.max(0, list.length - 1) * GAP;
  const scale = Math.min(
    tl ? (room - gaps(left)) / tl : Infinity,
    tr ? (room - gaps(right)) / tr : Infinity,
    40,
  );
  const thick = (p: Item) => Math.max(MIN_BAND, (p.seed + p.pollen) * scale);
  const narrow = width < 640;
  const slot = (p: Item) => Math.max(thick(p), narrow ? NARROW_SLOT : SLOT);
  const sideHeight = (list: Item[]) =>
    list.reduce((s, p) => s + slot(p), 0) + gaps(list);
  const coreHeight = Math.max(
    left.reduce((s, p) => s + thick(p), 0),
    right.reduce((s, p) => s + thick(p), 0),
    MIN_BAND,
  );
  const height = Math.max(sideHeight(left), sideHeight(right), coreHeight) + HEADER + 24;
  const label = narrow ? 110 : LABEL;
  const xL = label;
  const xR = width - label - BAR;
  const xC = width / 2 - BAR / 2;
  const coreTop = HEADER + (height - HEADER - 24 - coreHeight) / 2;

  const color = (i: number) =>
    i < 0 ? '#97999a' : colors.palette[colors.groupOf[i]];
  const years = (i: number) => {
    const [, , y0, y1] = data.people[net.personOf[i]];
    return y0 === null ? '' : y0 === y1 ? String(y0) : `${y0}–${y1}`;
  };

  // A band from (x0, a0..a1) to (x1, b0..b1).
  const band = (x0: number, a0: number, a1: number, x1: number, b0: number, b1: number) => {
    const m = (x0 + x1) / 2;
    return `M${x0},${a0} C${m},${a0} ${m},${b0} ${x1},${b0} L${x1},${b1} C${m},${b1} ${m},${a1} ${x0},${a1} Z`;
  };

  const side = (list: Item[], isLeft: boolean) => {
    const out: React.ReactNode[] = [];
    let y = HEADER + (height - HEADER - 24 - sideHeight(list)) / 2;
    let core = coreTop + (coreHeight - list.reduce((s, p) => s + thick(p), 0)) / 2;
    list.forEach((p) => {
      const t = thick(p);
      const sl = slot(p);
      const top = y;
      // The bar in the middle of its slot.
      y = top + (sl - t) / 2;
      const seedT = (t * p.seed) / Math.max(1, p.seed + p.pollen);
      const x = isLeft ? xL : xR;
      const [from, to] = isLeft ? [x + BAR, xC] : [xC + BAR, x];
      const parts = [
        { t: seedT, color: SEED_COLOR },
        { t: t - seedT, color: POLLEN_COLOR },
      ];
      let off = 0;
      const key = p.node < 0 ? 'rest' : p.node;
      out.push(
        <g key={`${isLeft}-${key}`}>
          {parts.map(({ t: pt, color: c }, k) => {
            if (pt <= 0) return null;
            const a0 = y + off;
            const b0 = core + off;
            off += pt;
            return (
              <path
                key={k}
                d={
                  isLeft
                    ? band(from, a0, a0 + pt, to, b0, b0 + pt)
                    : band(from, b0, b0 + pt, to, a0, a0 + pt)
                }
                fill={c}
                fillOpacity={0.4}
              />
            );
          })}
          <rect x={x} y={y} width={BAR} height={t} rx={2} fill={color(p.node)}>
            <title>{crossesText(p)}</title>
          </rect>
          {p.node < 0 ? (
            <text
              x={isLeft ? x - 8 : x + BAR + 8}
              y={y + t / 2}
              textAnchor={isLeft ? 'end' : 'start'}
              dominantBaseline='middle'
              className={style.flowMuted}
            >
              {fmt.format(p.other!)} more · {fmt.format(p.seed + p.pollen)}
            </text>
          ) : (
            <g
              role='button'
              tabIndex={0}
              className={style.flowPartner}
              onClick={() => onSelect(p.node)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(p.node);
                }
              }}
            >
              <title>{`${graph.names[p.node]}: ${crossesText(p)}`}</title>
              <text
                x={isLeft ? x - 8 : x + BAR + 8}
                y={y + t / 2 - (narrow ? 0 : 6)}
                textAnchor={isLeft ? 'end' : 'start'}
                dominantBaseline='middle'
              >
                {clip(graph.names[p.node], narrow ? 16 : 26)}
              </text>
              {!narrow && (
                <text
                  x={isLeft ? x - 8 : x + BAR + 8}
                  y={y + t / 2 + 8}
                  textAnchor={isLeft ? 'end' : 'start'}
                  dominantBaseline='middle'
                  className={style.flowMuted}
                >
                  {[years(p.node), `${fmt.format(p.seed + p.pollen)} crosses`]
                    .filter(Boolean)
                    .join(' · ')}
                </text>
              )}
            </g>
          )}
        </g>,
      );
      y = top + sl + GAP;
      core += t;
    });
    return out;
  };

  const people = (n: number) => `${fmt.format(n)} ${n === 1 ? 'breeder' : 'breeders'}`;
  const nLeft = left.reduce((s, p) => s + (p.other ?? 1), 0);
  const nRight = right.reduce((s, p) => s + (p.other ?? 1), 0);

  return (
    <div ref={ref} className={style.flow}>
      {selected === null && (
        <p className={style.flowHint}>
          Pick a breeder, here or in the search, to follow their plants.
          Showing the breeder whose plants were used most.
        </p>
      )}
      <svg
        width={width}
        height={height}
        role='img'
        aria-label={`${graph.names[me]}: used plants of ${people(nLeft)}; plants used by ${people(nRight)}`}
      >
        <text x={xL + BAR} y={18} textAnchor='end' className={style.flowHead}>
          Used plants of {people(nLeft)}
        </text>
        <text x={xR} y={18} className={style.flowHead}>
          Plants used by {people(nRight)}
        </text>
        {side(left, true)}
        {side(right, false)}
        <rect x={xC} y={coreTop} width={BAR} height={coreHeight} rx={2} fill={color(me)} />
        <foreignObject x={xC - 120} y={Math.max(0, coreTop - 44)} width={250} height={40}>
          <div className={style.flowCore}>
            <Link href={makeHrefPeople({ registrant_name: graph.names[me] }, 'registrant')} prefetch={false}>
              {graph.names[me]}
            </Link>
            <span>{years(me)}</span>
          </div>
        </foreignObject>
      </svg>
      {!tl && !tr && <p className={style.flowHint}>No links{min > 1 ? ` of ${min} or more crosses` : ''}.</p>}
    </div>
  );
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const crossesText = ({ seed, pollen }: Item) =>
  [
    seed && `${fmt.format(seed)} as seed parent`,
    pollen && `${fmt.format(pollen)} as pollen parent`,
  ]
    .filter(Boolean)
    .join(', ');
