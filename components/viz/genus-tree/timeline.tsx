'use client';

import React from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';

import { PanZoomCanvas } from '../panzoom';
import {
  fillAccent,
  fitText,
  MIN_ACCENT_R,
  mixColor,
  POLLEN_COLOR,
  SEED_COLOR,
  type Theme,
} from './draw';
import type { Graph, Lineage } from './graph';
import style from './style.module.scss';

// The genus tree flat, on a timeline: across, when each orchid was
// registered, or for a species or natural hybrid, when its name was
// published; down, its generation, a row each. Within a row, orchids sit
// in the band's order, so parents and children line up. Orchids with no
// date stand in a column of their own before the first year. A lineage or a person's orchids light up as in
// the 3D view, their links drawn from parent to child. Each dot's area
// grows with its progeny: the orchids in the tree it is a parent of.
//
// Scroll or pinch zooms the years; drag pans them.

// Room for the year axis at the bottom.
const AXIS = 22;
const YEAR_STEPS = [1, 2, 5, 10, 20, 25, 50, 100];
// The lineage is named when it's no bigger than this.
const MAX_LINEAGE_NAMES = 80;
const MAX_NAMES = 400;
// The orchid with the most progeny is drawn this many times as wide as one
// with none.
const MAX_GROWTH = 5;

const ordinal = (n: number) =>
  `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
const fmt = new Intl.NumberFormat('en-US');

// A fixed scatter in [-0.5, 0.5) per orchid.
const jitter = (i: number) => {
  let h = Math.imul(i + 1, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
};

export default function GenusTimeline({
  graph,
  bands,
  lit,
  focus,
  colors,
  theme,
  onSelect,
  onHover,
}: {
  graph: Graph;
  bands: number[][];
  lit: Lineage | null;
  focus: number;
  colors: { groupOf: Uint8Array; palette: string[]; accentOf?: Uint8Array };
  theme: Theme;
  onSelect: (i: number | null) => void;
  onHover: (i: number | null, x: number, y: number) => void;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [pz, setPz] = React.useState<PanZoomCanvas | null>(null);

  // World positions: x in years, y in generations.
  const pos = React.useMemo(() => {
    const n = graph.n;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    const gen = new Int32Array(n);
    // When registered, or else published, mid-year.
    const when = Float64Array.from(graph.when, (w, i) =>
      Number.isNaN(w) && graph.published[i] !== null ? graph.published[i]! + 0.5 : w,
    );
    let first = Infinity;
    let last = -Infinity;
    let undated = 0;
    for (let i = 0; i < n; i++) {
      const w = when[i];
      if (Number.isNaN(w)) undated++;
      else {
        first = Math.min(first, w);
        last = Math.max(last, w);
      }
    }
    if (first === Infinity) first = last = 2000;
    const span = Math.max(1, last - first);
    // The no-date column: as wide as a twentieth of the years, at least
    // four, a little before the first.
    const noDateW = undated ? Math.max(4, span * 0.06) : 0;
    const noDateX = first - Math.max(1.5, span * 0.02) - noDateW / 2;
    bands.forEach((band, g) =>
      band.forEach((i, k) => {
        gen[i] = g;
        y[i] = g + 0.76 * ((band.length > 1 ? k / (band.length - 1) : 0.5) - 0.5);
        x[i] = Number.isNaN(when[i]) ? noDateX + noDateW * 0.9 * jitter(i) : when[i];
      }),
    );
    return { x, y, gen, first, last, undated, noDateX, noDateW, rows: bands.length };
  }, [graph, bands]);

  // Each orchid's size against the smallest's: 1 with no progeny, up to
  // MAX_GROWTH, so a dot's area grows with its count. An orchid that is
  // both parents of a child counts it once.
  const growth = React.useMemo(() => {
    const g = graph;
    const progeny = new Int32Array(g.n);
    let most = 0;
    for (let i = 0; i < g.n; i++) {
      const seen = new Set<number>();
      for (let k = g.childStart[i]; k < g.childStart[i + 1]; k++)
        seen.add(g.edgeChild[g.childList[k]]);
      progeny[i] = seen.size;
      most = Math.max(most, seen.size);
    }
    const out = new Float32Array(g.n);
    for (let i = 0; i < g.n; i++)
      out[i] = 1 + (MAX_GROWTH - 1) * Math.sqrt(most ? progeny[i] / most : 0);
    return out;
  }, [graph]);

  const screen = React.useRef({
    x: new Float32Array(0),
    y: new Float32Array(0),
    r: new Float32Array(0),
  });
  const state = React.useRef({ lit, focus, colors, theme, hover: -1 });
  state.current = { ...state.current, lit, focus, colors, theme };
  const canvas = React.useRef<PanZoomCanvas | null>(null);
  const k0 = React.useRef(1);

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const c = canvas.current;
    const g = graph;
    if (!c || !g.n) return;
    const { lit, focus, colors, theme, hover } = state.current;
    const font = getComputedStyle(c.canvas).fontFamily;
    const n = g.n;
    const sx = new Float32Array(n);
    const sy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      sx[i] = c.sx(pos.x[i]);
      sy[i] = c.sy(pos.y[i]);
    }
    const rowPx = c.view.ky;
    const base = n > 20000 ? 1.2 : n > 5000 ? 1.6 : n > 1000 ? 2.2 : 3;
    const r = Math.max(
      1,
      Math.min(rowPx * 0.3, base * Math.min(3, Math.sqrt(c.view.k / k0.current))),
    );
    // Each dot's radius, no bigger than most of a row.
    const sr = new Float32Array(n);
    for (let i = 0; i < n; i++) sr[i] = Math.max(r, Math.min(rowPx * 0.45, r * growth[i]));
    screen.current = { x: sx, y: sy, r: sr };

    // Rows, every other one tinted, and the no-date column.
    ctx.fillStyle = mixColor(theme.fg, theme.bg, 0.035);
    for (let row = 1; row < pos.rows; row += 2) {
      const y0 = c.sy(row - 0.5);
      ctx.fillRect(0, y0, w, rowPx);
    }
    if (pos.undated) {
      const x0 = c.sx(pos.noDateX - pos.noDateW / 2);
      const x1 = c.sx(pos.noDateX + pos.noDateW / 2);
      ctx.fillStyle = mixColor(theme.fg, theme.bg, 0.05);
      ctx.fillRect(x0, 0, x1 - x0, h - AXIS);
    }

    // Years along the bottom, a faint line each.
    ctx.font = `11px ${font}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.lineWidth = 1;
    ctx.strokeStyle = mixColor(theme.fg, theme.bg, 0.08);
    ctx.fillStyle = mixColor(theme.fg, theme.bg, 0.55);
    const perYear = c.view.k;
    const step = YEAR_STEPS.find((s) => s * perYear >= 64) ?? 100;
    const noDateEnd = pos.undated ? pos.noDateX + pos.noDateW / 2 : -Infinity;
    for (let yr = Math.ceil(Math.max(pos.first - 1, c.view.x / -perYear) / step) * step; c.sx(yr) < w; yr += step) {
      const tx = c.sx(yr);
      if (yr <= noDateEnd || tx > w - 16) continue;
      ctx.beginPath();
      ctx.moveTo(tx, 0);
      ctx.lineTo(tx, h - AXIS);
      ctx.stroke();
      ctx.fillText(String(yr), tx, h - AXIS / 2);
    }
    if (pos.undated) ctx.fillText('No date', c.sx(pos.noDateX), h - AXIS / 2);

    // Dots by colour; with something lit, the rest faded.
    const paths = colors.palette.map(() => new Path2D());
    const fadedPath = new Path2D();
    const accented: number[] = [];
    const square = c.moving && n > 5000;
    for (let i = 0; i < n; i++) {
      const ri = sr[i];
      if (sx[i] < -ri || sx[i] > w + ri || sy[i] < -ri || sy[i] > h + ri) continue;
      const path = lit && !lit.nodes[i] ? fadedPath : paths[colors.groupOf[i]];
      if (!path) continue;
      if (square || ri < 1.5) path.rect(sx[i] - ri, sy[i] - ri, 2 * ri, 2 * ri);
      else {
        path.moveTo(sx[i] + ri, sy[i]);
        path.arc(sx[i], sy[i], ri, 0, 2 * Math.PI);
        if (colors.accentOf?.[i] && path !== fadedPath && ri >= MIN_ACCENT_R)
          accented.push(i);
      }
    }
    ctx.fillStyle = mixColor(theme.fg, theme.bg, 0.1);
    ctx.fill(fadedPath);
    paths.forEach((p, k) => {
      ctx.fillStyle = colors.palette[k];
      ctx.fill(p);
    });
    for (const i of accented)
      fillAccent(ctx, sx[i], sy[i], sr[i], colors.accentOf![i]);

    // Links: the lineage's, or the hovered orchid's to its parents and
    // children; parent to child, seed parents in one colour, pollen
    // parents in the other.
    if (lit || hover >= 0) {
      for (const seed of [1, 0]) {
        const path = new Path2D();
        for (let e = 0; e < g.m; e++) {
          if (g.edgeSeed[e] !== seed) continue;
          const a = g.edgeParent[e];
          const b = g.edgeChild[e];
          if (lit ? !lit.edges[e] : a !== hover && b !== hover) continue;
          if ((sx[a] < 0 && sx[b] < 0) || (sx[a] > w && sx[b] > w)) continue;
          const dy = (sy[b] - sy[a]) / 2;
          path.moveTo(sx[a], sy[a]);
          path.bezierCurveTo(sx[a], sy[a] + dy, sx[b], sy[b] - dy, sx[b], sy[b]);
        }
        ctx.lineWidth = 1.25;
        ctx.globalAlpha = 0.6;
        ctx.strokeStyle = seed ? SEED_COLOR : POLLEN_COLOR;
        ctx.stroke(path);
        ctx.globalAlpha = 1;
      }
    }
    for (const [i, width] of [
      [hover, 1.5],
      [focus, 3],
    ]) {
      if (i < 0) continue;
      ctx.lineWidth = width;
      ctx.strokeStyle = theme.fg;
      ctx.beginPath();
      ctx.arc(sx[i], sy[i], Math.max(3, sr[i]) + width / 2 + 1, 0, 2 * Math.PI);
      ctx.stroke();
    }

    // Names: a small lineage's all; otherwise, close enough in, any with
    // room, nearest the middle first.
    let named: number[] = [];
    if (lit) {
      for (let i = 0; i < n && named.length <= MAX_LINEAGE_NAMES; i++)
        if (lit.nodes[i]) named.push(i);
      if (named.length > MAX_LINEAGE_NAMES) named = focus >= 0 ? [focus] : [];
    } else if (r >= 3) {
      for (let i = 0; i < n; i++)
        if (sx[i] > 0 && sx[i] < w && sy[i] > 0 && sy[i] < h - AXIS) named.push(i);
      const cx = w / 2;
      const cy = h / 2;
      named = named
        .sort((a, b) => Math.hypot(sx[a] - cx, sy[a] - cy) - Math.hypot(sx[b] - cx, sy[b] - cy))
        .slice(0, 3000);
    }
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.bg;
    ctx.fillStyle = theme.fg;
    const taken: number[] = [];
    let drawn = 0;
    for (const i of named) {
      if (drawn >= MAX_NAMES) break;
      const tx = sx[i] + Math.max(3, sr[i]) + 3;
      const ty = sy[i];
      if (tx > w || ty < 0 || ty > h - AXIS) continue;
      ctx.font = `${g.kinds[i] <= 1 ? 'italic ' : ''}11px ${font}`;
      const text = fitText(ctx, g.names[i], g.mixed ? 180 : 140);
      const tw = ctx.measureText(text).width;
      let free = true;
      for (let t = 0; t < taken.length && free; t += 4)
        if (taken[t] < tx + tw && tx < taken[t + 2] && taken[t + 1] < ty + 7 && ty - 7 < taken[t + 3])
          free = false;
      if (!free) continue;
      taken.push(tx, ty - 7, tx + tw, ty + 7);
      ctx.strokeText(text, tx, ty);
      ctx.fillText(text, tx, ty);
      drawn++;
    }

    // Each row's name and count at its left edge, over the dots.
    ctx.font = `500 12px ${font}`;
    ctx.textAlign = 'left';
    ctx.lineWidth = 4;
    for (let row = 0; row < pos.rows; row++) {
      const ty = c.sy(row - 0.5) + 10;
      if (ty < 0 || ty > h - AXIS) continue;
      const count = lit ? bands[row].filter((i) => lit.nodes[i]).length : bands[row].length;
      const text = `${row ? `${ordinal(row)} gen.` : 'Species'} · ${fmt.format(count)}`;
      ctx.strokeText(text, 8, ty);
      ctx.fillText(text, 8, ty);
    }
  };

  const drawRef = React.useRef(draw);
  drawRef.current = draw;
  const handlers = React.useRef({ onSelect, onHover });
  handlers.current = { onSelect, onHover };

  const pick = (px: number, py: number) => {
    const { x, y, r } = screen.current;
    const { lit } = state.current;
    // The nearest dot within reach of its edge.
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < x.length; i++) {
      if (lit && !lit.nodes[i]) continue;
      const d = Math.hypot(x[i] - px, y[i] - py);
      if (d <= Math.max(5, r[i] + 2) && d < bestD) {
        best = i;
        bestD = d;
      }
    }
    return best;
  };
  const pickRef = React.useRef(pick);
  pickRef.current = pick;

  // Every year, and every generation.
  const fitAll = (animate: boolean) => {
    const c = canvas.current;
    if (!c) return;
    const x0 = pos.undated ? pos.noDateX - pos.noDateW / 2 - 1 : pos.first - 1;
    c.fit(x0, pos.last + 1, -0.5, pos.rows - 0.5, 24, animate);
    k0.current = c.view.k;
  };
  // A lineage's years, at the same rows.
  const frameLit = () => {
    const c = canvas.current;
    const l = state.current.lit;
    if (!c || !l) return fitAll(true);
    let x0 = Infinity;
    let x1 = -Infinity;
    for (let i = 0; i < graph.n; i++)
      if (l.nodes[i]) {
        x0 = Math.min(x0, pos.x[i]);
        x1 = Math.max(x1, pos.x[i]);
      }
    if (x0 > x1) return;
    const k = Math.min((c.w - 120) / Math.max(1, x1 - x0), k0.current * 40);
    c.view = { ...c.view, k, x: c.w / 2 - ((x0 + x1) / 2) * k };
    c.request();
  };
  const fitRef = React.useRef(fitAll);
  fitRef.current = fitAll;

  React.useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const c = new PanZoomCanvas(el, {
      draw: (ctx, w, h) => drawRef.current(ctx, w, h),
      pick: (x, y) => pickRef.current(x, y),
      onHover: (i) => {
        state.current.hover = i ?? -1;
        c.request();
        const s = screen.current;
        if (i === null) handlers.current.onHover(null, 0, 0);
        else handlers.current.onHover(i, s.x[i], s.y[i] - Math.max(3, s.r[i]));
      },
      onSelect: (i) => handlers.current.onSelect(i),
      xOnly: true,
    });
    c.onResize = () => fitRef.current(false);
    canvas.current = c;
    setPz(c);
    return () => c.destroy();
  }, []);

  React.useEffect(() => {
    if (pz) fitAll(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pz, pos]);
  React.useEffect(() => pz?.request(), [pz, lit, focus, colors, theme]);

  const fitLabel = lit ? 'Fit what’s lit' : 'Show every year';
  return (
    <>
      <canvas
        ref={canvasRef}
        className={style.canvas}
        role='img'
        aria-label={`Timeline of ${fmt.format(graph.n)} orchids: registered across, by generation down, in ${pos.rows} rows`}
      />
      <div className={style.zoom}>
        <Button variant='outline' size='icon' aria-label='Zoom in on the years' title='Zoom in on the years' onClick={() => pz?.zoomBy(1.6)}>
          <Plus />
        </Button>
        <Button variant='outline' size='icon' aria-label='Zoom out' title='Zoom out' onClick={() => pz?.zoomBy(1 / 1.6)}>
          <Minus />
        </Button>
        <Button variant='outline' size='icon' aria-label={fitLabel} title={fitLabel} onClick={() => (lit ? frameLit() : fitAll(true))}>
          <Maximize />
        </Button>
      </div>
    </>
  );
}
