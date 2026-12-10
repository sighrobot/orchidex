'use client';

import React from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';

import { fitText, mixColor, POLLEN_COLOR, SEED_COLOR } from '../genus-tree/draw';
import treeStyle from '../genus-tree/style.module.scss';
import { ForceLayout } from './force';
import { PanZoomCanvas } from '../panzoom';
import style from './style.module.scss';
import type { ViewProps } from './views';

// The breeders with the most links, as a force-directed map: breeders who
// used each other's plants pull together, so circles of breeders form
// clusters, by genus, by place, by era. Every link drawn faintly; a
// breeder's, when picked, in the colour of the role their plants mostly
// played.

// The most breeders the map lays out: past a few thousand it's a smudge,
// and slow to settle.
export const MAP_MAX = 2500;
const TICKS_PER_FRAME = 4;
const LABELS = 40;

export default function BreederMap({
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

  // The breeders shown: the most linked, at the current filter.
  const shown = React.useMemo(() => {
    const order = Array.from({ length: graph.n }, (_, i) => i).sort(
      (a, b) =>
        net.usedBy[b] + net.used[b] - (net.usedBy[a] + net.used[a]) || a - b,
    );
    return order.slice(0, MAP_MAX);
  }, [graph, net]);

  // Pairs among them, both ways as one, by crosses.
  const map = React.useMemo(() => {
    const at = new Int32Array(graph.n).fill(-1);
    shown.forEach((i, k) => (at[i] = k));
    const byPerson = new Int32Array(data.people.length).fill(-1);
    net.personOf.forEach((p, i) => (byPerson[p] = at[i]));
    const pairs = new Map<number, { seed: number; pollen: number; a: number; b: number }>();
    for (const [src, dst, seed, pollen] of data.links) {
      if (seed + pollen < min) continue;
      const a = byPerson[src];
      const b = byPerson[dst];
      if (a < 0 || b < 0) continue;
      const key = Math.min(a, b) * MAP_MAX + Math.max(a, b);
      const p = pairs.get(key) ?? { seed: 0, pollen: 0, a, b };
      p.seed += seed;
      p.pollen += pollen;
      pairs.set(key, p);
    }
    const list = Array.from(pairs.values());
    const most = Math.max(1, ...list.map((p) => p.seed + p.pollen));
    const links = {
      a: Int32Array.from(list, (p) => p.a),
      b: Int32Array.from(list, (p) => p.b),
      w: Float32Array.from(
        list,
        (p) => Math.log1p(p.seed + p.pollen) / Math.log1p(most),
      ),
    };
    // Seed or pollen, as each pair's crosses mostly were.
    const seedish = Uint8Array.from(list, (p) => (p.seed >= p.pollen ? 1 : 0));
    // Dot size, from how many breeders used their plants.
    const size = Float32Array.from(shown, (i) => Math.sqrt(net.usedBy[i]) / 4);
    return { at, links, seedish, size };
  }, [graph, net, data, min, shown]);

  // Labelled from afar: those whose plants were used most.
  const labelled = React.useMemo(
    () =>
      shown
        .map((_, k) => k)
        .sort((a, b) => net.usedBy[shown[b]] - net.usedBy[shown[a]])
        .slice(0, LABELS),
    [shown, net],
  );

  const layout = React.useRef<ForceLayout | null>(null);
  const state = React.useRef({ selected, theme, colors });
  state.current = { selected, theme, colors };

  const radius = (k: number, scale: number) =>
    Math.max(1.5, (2 + map.size[k] * 3) * Math.min(1, Math.sqrt(scale)));

  const draw = React.useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      const f = layout.current;
      const c = canvas.current;
      if (!f || !c) return;
      const { selected, theme, colors } = state.current;
      const sel = selected === null ? -1 : map.at[selected];
      const X = (k: number) => c.sx(f.x[k]);
      const Y = (k: number) => c.sy(f.y[k]);
      const scale = c.view.k;
      const { a, b } = map.links;

      // Every link, faint; while moving, only the strongest.
      if (sel < 0) {
        const path = new Path2D();
        const cut = c.moving || !f.done ? 0.35 : 0;
        for (let e = 0; e < a.length; e++) {
          if (map.links.w[e] < cut) continue;
          path.moveTo(X(a[e]), Y(a[e]));
          path.lineTo(X(b[e]), Y(b[e]));
        }
        ctx.lineWidth = 0.6;
        ctx.strokeStyle = mixColor(theme.fg, theme.bg, 0.09);
        ctx.stroke(path);
      }

      // Dots by colour; when one is picked, the rest faded.
      const near = new Uint8Array(f.n);
      if (sel >= 0) {
        near[sel] = 1;
        for (let e = 0; e < a.length; e++)
          if (a[e] === sel) near[b[e]] = 1;
          else if (b[e] === sel) near[a[e]] = 1;
      }
      const faded = mixColor(theme.fg, theme.bg, 0.12);
      const paths = colors.palette.map(() => new Path2D());
      const fadedPath = new Path2D();
      for (let k = 0; k < f.n; k++) {
        const x = X(k);
        const y = Y(k);
        const r = radius(k, scale);
        if (x < -r || x > w + r || y < -r || y > h + r) continue;
        const path =
          sel >= 0 && !near[k] ? fadedPath : paths[colors.groupOf[shown[k]]];
        path.moveTo(x + r, y);
        path.arc(x, y, r, 0, 2 * Math.PI);
      }
      ctx.fillStyle = faded;
      ctx.fill(fadedPath);
      paths.forEach((p, g) => {
        ctx.fillStyle = colors.palette[g];
        ctx.fill(p);
      });

      // The picked breeder's links, over the dots.
      if (sel >= 0) {
        for (const seed of [1, 0]) {
          const path = new Path2D();
          for (let e = 0; e < a.length; e++) {
            if ((a[e] !== sel && b[e] !== sel) || map.seedish[e] !== seed)
              continue;
            path.moveTo(X(a[e]), Y(a[e]));
            path.lineTo(X(b[e]), Y(b[e]));
          }
          ctx.lineWidth = 1.25;
          ctx.globalAlpha = 0.7;
          ctx.strokeStyle = seed ? SEED_COLOR : POLLEN_COLOR;
          ctx.stroke(path);
          ctx.globalAlpha = 1;
        }
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = theme.fg;
        ctx.beginPath();
        ctx.arc(X(sel), Y(sel), radius(sel, scale) + 2, 0, 2 * Math.PI);
        ctx.stroke();
      }

      // Names: the most used, and the picked breeder's partners, and any
      // big enough on screen; none over another.
      const names: number[] = [];
      if (sel >= 0) {
        names.push(sel);
        for (let k = 0; k < f.n; k++) if (near[k] && k !== sel) names.push(k);
      } else names.push(...labelled);
      if (scale > 2)
        for (let k = 0; k < f.n && names.length < 400; k++)
          if (radius(k, scale) * scale > 3) names.push(k);
      ctx.font = `11px ${getComputedStyle(c.canvas).fontFamily}`;
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = theme.bg;
      ctx.fillStyle = theme.fg;
      const taken: number[] = [];
      for (const k of names) {
        const x = X(k) + radius(k, scale) + 3;
        const y = Y(k);
        if (x < 0 || x > w || y < 0 || y > h) continue;
        const text = fitText(ctx, graph.names[shown[k]], 160);
        const tw = ctx.measureText(text).width;
        let free = true;
        for (let t = 0; t < taken.length && free; t += 4)
          if (taken[t] < x + tw && x < taken[t + 2] && taken[t + 1] < y + 7 && y - 7 < taken[t + 3])
            free = false;
        if (!free) continue;
        taken.push(x, y - 7, x + tw, y + 7);
        ctx.strokeText(text, x, y);
        ctx.fillText(text, x, y);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, shown, labelled, graph],
  );

  const canvas = React.useRef<PanZoomCanvas | null>(null);
  const fitAll = (animate: boolean) => {
    const f = layout.current;
    if (!f || !canvas.current) return;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let k = 0; k < f.n; k++) {
      x0 = Math.min(x0, f.x[k]);
      x1 = Math.max(x1, f.x[k]);
      y0 = Math.min(y0, f.y[k]);
      y1 = Math.max(y1, f.y[k]);
    }
    if (x0 <= x1) canvas.current.fit(x0, x1, y0, y1, 32, animate);
  };
  // The picked breeder and their partners, framed; or the whole map.
  const frame = (animate: boolean) => {
    const f = layout.current;
    const c = canvas.current;
    const sel = state.current.selected;
    const k = sel === null ? -1 : map.at[sel];
    if (!f || !c || k < 0) return fitAll(animate);
    let x0 = f.x[k];
    let x1 = f.x[k];
    let y0 = f.y[k];
    let y1 = f.y[k];
    const { a, b } = map.links;
    for (let e = 0; e < a.length; e++) {
      const o = a[e] === k ? b[e] : b[e] === k ? a[e] : -1;
      if (o < 0) continue;
      x0 = Math.min(x0, f.x[o]);
      x1 = Math.max(x1, f.x[o]);
      y0 = Math.min(y0, f.y[o]);
      y1 = Math.max(y1, f.y[o]);
    }
    // Not closer than a fifth of the map across.
    fitAll(false);
    const whole = c.view.k;
    c.fit(x0, x1, y0, y1, 60, false);
    const k1 = Math.min(c.view.k, whole * 5);
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const to = { ...c.view, k: k1, x: c.w / 2 - cx * k1, y: c.h / 2 - cy * k1 };
    c.view = to;
    c.request();
  };

  // The canvas, once.
  const pick = React.useRef<(x: number, y: number) => number>(() => -1);
  const drawRef = React.useRef(draw);
  drawRef.current = draw;
  const handlers = React.useRef({ onSelect, onHover });
  handlers.current = { onSelect, onHover };
  React.useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const c = new PanZoomCanvas(el, {
      draw: (ctx, w, h) => drawRef.current(ctx, w, h),
      pick: (x, y) => pick.current(x, y),
      onHover: (i, x, y) => handlers.current.onHover(i === null ? null : { i, x, y: y - 8 }),
      onSelect: (i) => handlers.current.onSelect(i),
    });
    canvas.current = c;
    setPz(c);
    return () => c.destroy();
  }, []);

  pick.current = (px, py) => {
    const f = layout.current;
    const c = canvas.current;
    if (!f || !c) return -1;
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < f.n; k++) {
      const r = Math.max(5, radius(k, c.view.k) + 2);
      const d = (c.sx(f.x[k]) - px) ** 2 + (c.sy(f.y[k]) - py) ** 2;
      if (d <= r * r && d < bestD) {
        best = k;
        bestD = d;
      }
    }
    return best < 0 ? -1 : shown[best];
  };

  // A new layout for new links: started from each breeder's genus and era,
  // so like settles near like sooner, and run a few ticks a frame, framed
  // as it spreads.
  React.useEffect(() => {
    if (!pz || !shown.length) return;
    const gs = new Map<number, number>();
    shown.forEach((i) => gs.set(graph.genusOf[i], (gs.get(graph.genusOf[i]) ?? 0) + 1));
    const genusRank = new Map(
      Array.from(gs.keys())
        .sort((x, y) => gs.get(y)! - gs.get(x)!)
        .map((g, r) => [g, r]),
    );
    const f = new ForceLayout(shown.length, map.links, map.size, (k) => {
      const i = shown[k];
      const angle = (genusRank.get(graph.genusOf[i])! * 2.399963) % (2 * Math.PI);
      const year = graph.years[i] ?? 1950;
      const r = 50 + (2030 - year) * 3 + ((k * 7919) % 97);
      return [r * Math.cos(angle + k * 1e-3), r * Math.sin(angle + k * 1e-3)];
    });
    layout.current = f;
    let anim = 0;
    let frames = 0;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) f.tick(400);
    const run = () => {
      f.tick(TICKS_PER_FRAME);
      if (frames++ % 10 === 0) fitAll(false);
      pz.draw();
      if (!f.done) anim = requestAnimationFrame(run);
      else {
        frame(true);
        pz.request();
      }
    };
    if (reduced) {
      fitAll(false);
      pz.draw();
    } else anim = requestAnimationFrame(run);
    return () => cancelAnimationFrame(anim);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pz, map]);

  React.useEffect(() => pz?.request(), [pz, selected, theme, colors, draw]);
  // A new pick is framed, once the map has settled.
  React.useEffect(() => {
    if (pz && layout.current?.done) frame(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pz, selected]);

  const outside = selected !== null && map.at[selected] < 0;

  return (
    <>
      <canvas
        ref={canvasRef}
        className={treeStyle.canvas}
        role='img'
        aria-label={`Map of the ${shown.length} most linked breeders, drawn near those whose plants they shared`}
      />
      {outside && (
        <p className={style.note}>
          {graph.names[selected!]} isn’t among the {shown.length.toLocaleString()} most
          linked breeders the map shows.
        </p>
      )}
      <div className={treeStyle.zoom}>
        <Button variant='outline' size='icon' aria-label='Zoom in' title='Zoom in' onClick={() => pz?.zoomBy(1.6)}>
          <Plus />
        </Button>
        <Button variant='outline' size='icon' aria-label='Zoom out' title='Zoom out' onClick={() => pz?.zoomBy(1 / 1.6)}>
          <Minus />
        </Button>
        <Button variant='outline' size='icon' aria-label={selected === null ? 'Show the whole map' : 'Fit their links'} title={selected === null ? 'Show the whole map' : 'Fit their links'} onClick={() => frame(true)}>
          <Maximize />
        </Button>
      </div>
    </>
  );
}
