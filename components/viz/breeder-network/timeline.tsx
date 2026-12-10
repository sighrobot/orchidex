'use client';

import React from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';

import { fitText, mixColor, POLLEN_COLOR, SEED_COLOR } from '../genus-tree/draw';
import treeStyle from '../genus-tree/style.module.scss';
import { partners } from './graph';
import { PanZoomCanvas } from '../panzoom';
import type { ViewProps } from './views';

// Every breeder by when they bred (the median year of their registrations,
// across) and how many breeders used their plants (up, on a log scale), a
// dot as big as how many they registered. The great houses stand out at
// the top; a picked breeder's links arc to the breeders whose plants they
// used and who used theirs, mostly back in time and forward.

const LABELS = 30;
// Room for the year axis at the bottom.
const AXIS = 22;
const Y_TICKS = [0, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
const YEAR_STEPS = [1, 2, 5, 10, 20, 50, 100];

// Up the chart, in log units: a breeder used by u others, or a tick.
const up = (u: number) => -Math.log10(u + 1);

// A fixed scatter in [-0.5, 0.5) per breeder, so dots in the same year and
// count spread out the same way every time.
const jitter = (i: number, salt: number) => {
  let h = (i + 1) * 2654435761 + salt * 40503;
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
};

export default function BreederTimeline({
  net,
  data,
  min,
  colors,
  theme,
  selected,
  onSelect,
  onHover,
}: ViewProps) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [pz, setPz] = React.useState<PanZoomCanvas | null>(null);
  const { graph } = net;

  // World positions: x in years, y in log units (up is negative).
  const pos = React.useMemo(() => {
    const n = graph.n;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    const r = new Float32Array(n);
    let x0 = Infinity;
    let x1 = -Infinity;
    let top = 0;
    for (let i = 0; i < n; i++) {
      const year = graph.years[i];
      const u = net.usedBy[i];
      x[i] = (year ?? NaN) + 0.8 * jitter(i, 1);
      // Spread within half the gap to the next count up.
      y[i] = up(u) + (0.24 / (1 + u)) * jitter(i, 2);
      const regs = data.people[net.personOf[i]][4];
      r[i] = Math.min(7, 1.5 + Math.sqrt(regs) / 5);
      if (year !== null) {
        x0 = Math.min(x0, year);
        x1 = Math.max(x1, year);
      }
      top = Math.min(top, up(u));
    }
    // Biggest drawn first, so small dots stay visible on top.
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => r[b] - r[a]);
    return { x, y, r, x0, x1, top, order };
  }, [graph, net, data]);

  const labelled = React.useMemo(
    () =>
      Array.from({ length: graph.n }, (_, i) => i)
        .sort((a, b) => net.usedBy[b] - net.usedBy[a])
        .slice(0, LABELS),
    [graph, net],
  );

  const links = React.useMemo(() => {
    if (selected === null) return [];
    return [
      ...partners(net, data, selected, min, 'from'),
      ...partners(net, data, selected, min, 'by'),
    ];
  }, [net, data, selected, min]);

  const screen = React.useRef({ x: new Float32Array(0), y: new Float32Array(0) });
  const state = React.useRef({ selected, theme, colors, links });
  state.current = { selected, theme, colors, links };

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const c = canvas.current;
    if (!c || !graph.n) return;
    const { selected, theme, colors, links } = state.current;
    const font = getComputedStyle(c.canvas).fontFamily;
    const { x, y, r, order } = pos;
    const n = graph.n;
    const sx = (screen.current.x = new Float32Array(n));
    const sy = (screen.current.y = new Float32Array(n));
    for (let i = 0; i < n; i++) {
      sx[i] = c.sx(x[i]);
      sy[i] = c.sy(y[i]);
    }

    // Grid: counts across, years down.
    ctx.font = `11px ${font}`;
    ctx.lineWidth = 1;
    ctx.strokeStyle = mixColor(theme.fg, theme.bg, 0.08);
    ctx.fillStyle = mixColor(theme.fg, theme.bg, 0.55);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const u of Y_TICKS) {
      const ty = c.sy(up(u));
      if (ty < 8 || ty > h - AXIS) continue;
      ctx.beginPath();
      ctx.moveTo(0, ty);
      ctx.lineTo(w, ty);
      ctx.stroke();
      ctx.fillText(u === 0 ? 'Used by none' : `Used by ${u.toLocaleString()}`, 8, ty - 7);
    }
    const perYear = c.view.k;
    const step = YEAR_STEPS.find((s) => s * perYear >= 70) ?? 100;
    const from = Math.floor((-c.view.x / perYear) / step) * step;
    ctx.textAlign = 'center';
    for (let yr = from; c.sx(yr) < w; yr += step) {
      const tx = c.sx(yr);
      ctx.beginPath();
      ctx.moveTo(tx, 0);
      ctx.lineTo(tx, h - AXIS);
      ctx.stroke();
      ctx.fillText(String(yr), tx, h - AXIS / 2);
    }

    // Dots; with a breeder picked, the rest faded.
    const near = new Uint8Array(n);
    if (selected !== null) {
      near[selected] = 1;
      for (const p of links) near[p.node] = 1;
    }
    const paths = colors.palette.map(() => new Path2D());
    const fadedPath = new Path2D();
    for (const i of order) {
      if (Number.isNaN(x[i])) continue;
      const rr = r[i];
      if (sx[i] < -rr || sx[i] > w + rr) continue;
      const path = selected !== null && !near[i] ? fadedPath : paths[colors.groupOf[i]];
      path.moveTo(sx[i] + rr, sy[i]);
      path.arc(sx[i], sy[i], rr, 0, 2 * Math.PI);
    }
    ctx.fillStyle = mixColor(theme.fg, theme.bg, 0.12);
    ctx.fill(fadedPath);
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = theme.bg;
    paths.forEach((p, g) => {
      ctx.fillStyle = colors.palette[g];
      ctx.fill(p);
      // A thin ring of the background, so overlapping dots stay apart.
      ctx.stroke(p);
    });

    // A picked breeder's links: arcs, as thick as their crosses.
    if (selected !== null) {
      const most = Math.max(1, ...links.map((p) => p.seed + p.pollen));
      for (const p of links) {
        const a = p.node;
        if (Number.isNaN(x[a]) || Number.isNaN(x[selected])) continue;
        const mx = (sx[a] + sx[selected]) / 2;
        const lift = Math.min(160, Math.abs(sx[a] - sx[selected]) * 0.35 + 12);
        // Up, unless that would leave the chart: then down.
        const high = Math.min(sy[a], sy[selected]) - lift;
        const my = high > 4 ? high : Math.max(sy[a], sy[selected]) + lift;
        ctx.beginPath();
        ctx.moveTo(sx[a], sy[a]);
        ctx.quadraticCurveTo(mx, my, sx[selected], sy[selected]);
        ctx.lineWidth = 0.75 + 3 * Math.sqrt((p.seed + p.pollen) / most);
        ctx.strokeStyle = p.seed >= p.pollen ? SEED_COLOR : POLLEN_COLOR;
        ctx.globalAlpha = links.length > 40 ? 0.4 : 0.6;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = theme.fg;
      ctx.beginPath();
      ctx.arc(sx[selected], sy[selected], r[selected] + 2, 0, 2 * Math.PI);
      ctx.stroke();
    }

    // Names: the most used, or the picked breeder and their partners.
    const names = selected !== null ? [selected, ...links.map((p) => p.node)] : labelled;
    ctx.font = `11px ${font}`;
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.bg;
    ctx.fillStyle = theme.fg;
    const taken: number[] = [];
    for (const i of names.slice(0, 80)) {
      if (Number.isNaN(x[i])) continue;
      const tx = sx[i] + r[i] + 3;
      const ty = sy[i];
      if (tx > w || ty < 0 || ty > h - AXIS) continue;
      const text = fitText(ctx, graph.names[i], 160);
      const tw = ctx.measureText(text).width;
      let free = true;
      for (let t = 0; t < taken.length && free; t += 4)
        if (taken[t] < tx + tw && tx < taken[t + 2] && taken[t + 1] < ty + 7 && ty - 7 < taken[t + 3])
          free = false;
      if (!free) continue;
      taken.push(tx, ty - 7, tx + tw, ty + 7);
      ctx.strokeText(text, tx, ty);
      ctx.fillText(text, tx, ty);
    }
  };

  const drawRef = React.useRef(draw);
  drawRef.current = draw;
  const handlers = React.useRef({ onSelect, onHover });
  handlers.current = { onSelect, onHover };
  const canvas = React.useRef<PanZoomCanvas | null>(null);

  const pick = (px: number, py: number) => {
    const { x, y } = screen.current;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < x.length; i++) {
      const rr = Math.max(4, pos.r[i] + 1);
      const d = (x[i] - px) ** 2 + (y[i] - py) ** 2;
      if (d <= rr * rr && d < bestD) {
        best = i;
        bestD = d;
      }
    }
    return best;
  };
  const pickRef = React.useRef(pick);
  pickRef.current = pick;

  const fitAll = (animate: boolean) => {
    if (pos.x0 > pos.x1) return;
    canvas.current?.fit(pos.x0 - 2, pos.x1 + 2, pos.top - 0.15, 0.2, 24, animate);
  };
  const fitRef = React.useRef(fitAll);
  fitRef.current = fitAll;

  React.useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const c = new PanZoomCanvas(el, {
      draw: (ctx, w, h) => drawRef.current(ctx, w, h),
      pick: (x, y) => pickRef.current(x, y),
      onHover: (i, x, y) => {
        const s = screen.current;
        handlers.current.onHover(i === null ? null : { i, x: s.x[i], y: s.y[i] - 8 });
      },
      onSelect: (i) => handlers.current.onSelect(i),
      xOnly: true,
    });
    // The bottom AXIS pixels hold the years.
    c.onResize = () => fitRef.current(false);
    canvas.current = c;
    setPz(c);
    return () => c.destroy();
  }, []);

  React.useEffect(() => {
    if (pz) fitAll(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pz, pos]);
  React.useEffect(() => pz?.request(), [pz, selected, theme, colors, links, pos]);

  return (
    <>
      <canvas
        ref={canvasRef}
        className={treeStyle.canvas}
        role='img'
        aria-label={`Timeline of ${graph.n.toLocaleString()} breeders: when each bred, against how many breeders used their plants`}
      />
      <div className={treeStyle.zoom}>
        <Button variant='outline' size='icon' aria-label='Zoom in on the years' title='Zoom in on the years' onClick={() => pz?.zoomBy(1.6)}>
          <Plus />
        </Button>
        <Button variant='outline' size='icon' aria-label='Zoom out' title='Zoom out' onClick={() => pz?.zoomBy(1 / 1.6)}>
          <Minus />
        </Button>
        <Button variant='outline' size='icon' aria-label='Show every year' title='Show every year' onClick={() => fitAll(true)}>
          <Maximize />
        </Button>
      </div>
    </>
  );
}
