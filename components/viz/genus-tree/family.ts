import {
  POLLEN_OUTSIDE,
  POLLEN_UNKNOWN,
  SEED_OUTSIDE,
  SEED_UNKNOWN,
} from 'lib/genusTree';

import {
  EDGE_ALPHA,
  fitText,
  KIND_COLORS,
  mixColor,
  POLLEN_COLOR,
  SEED_COLOR,
  type Theme,
} from './draw';
import { KINDS, type Graph, type Lineage } from './graph';
import type { Orientation } from './layout';

// One orchid's ancestors as a traditional family tree: the orchid at the
// bottom (vertical) or the right (horizontal), its seed parent and pollen
// parent beyond it, theirs beyond them. Unlike the genus views, an orchid
// appears once for every time it was bred from, so a box is a place in the
// pedigree, not an orchid. Links run at right angles ("taxicab").
//
// A parent from another genus, or one the registry doesn't identify, ends
// its branch in a box of its own. Past MAX_BOXES, an orchid met again is
// drawn but not followed further ("folded"), or a deep line of complex
// hybrids would need millions of boxes.
//
// Drag to move it, wheel or pinch to zoom; clicking a box picks that orchid,
// which grows its own tree.

type Callbacks = {
  onSelect: (i: number | null) => void;
  onHover: (i: number | null, x: number, y: number) => void;
  onFlat?: (on: boolean) => void;
};

type Box = {
  // The orchid, or -1 for a parent outside the genus or unknown.
  node: number;
  label: string;
  italic: boolean;
  outside: boolean;
  folded: boolean;
  // The box it's a parent of, -1 for the orchid itself, and as which.
  child: number;
  seed: boolean;
  depth: number;
  x: number;
  y: number;
};

const MAX_BOXES = 1500;
// A box's size and the room between them, in world units.
const BOX_W = 136;
const BOX_H = 30;
const GAP = 14;
const ROW = 76; // between generations, vertical
const COLUMN = BOX_W + 56; // between generations, horizontal
const PADDING = 48;
const CLICK_SLOP = 4;
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 6;
// Names show once a box is this many pixels tall.
const MIN_TEXT_PX = 12;
const FONT_SIZE = 13;

export class FamilyTreeCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cb: Callbacks;
  private fontFamily: string;
  private theme: Theme = { fg: '#000', bg: '#fff' };
  private g: Graph | null = null;
  private orientation: Orientation = 'vertical';
  private root = -1;
  private boxes: Box[] = [];
  private foldedCount = 0;
  private hover = -1; // a box
  private w = 0;
  private h = 0;
  private dpr = 1;
  private k = 1;
  private tx = 0;
  private ty = 0;
  private frame = 0;
  private anim = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; dragged: boolean } | null = null;
  private pinch: { d: number; k: number } | null = null;
  private resizeObserver: ResizeObserver;

  constructor(canvas: HTMLCanvasElement, cb: Callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.cb = cb;
    this.fontFamily = getComputedStyle(canvas).fontFamily || 'sans-serif';
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.anim);
    this.resizeObserver.disconnect();
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointercancel', this.onPointerUp);
    c.removeEventListener('pointerleave', this.onPointerLeave);
    c.removeEventListener('wheel', this.onWheel);
    c.style.cursor = '';
  }

  // --- the same face as the 3D views, for the chart --------------------------

  setGraph(g: Graph, _bands: number[][], orientation: Orientation) {
    this.g = g;
    this.orientation = orientation;
    this.build();
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    this.request();
  }

  // The lit orchid is the tree's: its ancestors grow from it.
  setLineage(_lit: Lineage | null, focus: number) {
    if (focus === this.root) return;
    this.root = focus;
    this.build();
  }

  setFlat(_on?: boolean, _animate?: boolean) {}

  get canFlatten() {
    return false;
  }

  // Names are drawn once legible; the chart's tooltip covers the rest.
  get labelled() {
    return BOX_H * this.k >= MIN_TEXT_PX;
  }

  frameNodes(_nodes: Uint8Array, animate = true) {
    this.fit(animate);
    return this.k;
  }

  fit(animate = true) {
    if (!this.boxes.length || !this.w) return;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const b of this.boxes) {
      x0 = Math.min(x0, b.x - BOX_W / 2);
      x1 = Math.max(x1, b.x + BOX_W / 2);
      y0 = Math.min(y0, b.y - BOX_H / 2);
      y1 = Math.max(y1, b.y + BOX_H / 2);
    }
    const k = Math.min(
      1.4,
      (this.w - 2 * PADDING) / (x1 - x0),
      (this.h - 2 * PADDING) / (y1 - y0),
    );
    // Too big to fit legibly: start at the orchid itself, names readable,
    // its ancestors running off the top (or left) to be explored.
    const legible = (MIN_TEXT_PX / BOX_H) * 1.2;
    if (k < legible) {
      const r = this.boxes[0];
      if (this.orientation === 'vertical')
        this.go(
          legible,
          this.w / 2 - r.x * legible,
          this.h - PADDING - (r.y + BOX_H / 2) * legible,
          animate,
        );
      else
        this.go(
          legible,
          this.w - PADDING - (r.x + BOX_W / 2) * legible,
          this.h / 2 - r.y * legible,
          animate,
        );
      return;
    }
    this.go(
      k,
      this.w / 2 - ((x0 + x1) / 2) * k,
      this.h / 2 - ((y0 + y1) / 2) * k,
      animate,
    );
  }

  zoomBy(factor: number) {
    this.zoomAt(this.w / 2, this.h / 2, factor, true);
  }

  // --- the tree --------------------------------------------------------------

  private parentsOf(v: number) {
    const g = this.g!;
    let seed = -1;
    let pollen = -1;
    for (let p = g.parentStart[v]; p < g.parentStart[v + 1]; p++) {
      const e = g.parentList[p];
      if (g.edgeSeed[e]) seed = g.edgeParent[e];
      else pollen = g.edgeParent[e];
    }
    return { seed, pollen };
  }

  private build() {
    const g = this.g;
    this.boxes = [];
    this.foldedCount = 0;
    this.hover = -1;
    if (!g || this.root < 0 || this.root >= g.n) {
      this.request();
      return;
    }

    // How many boxes each orchid's full tree takes, to know whether it
    // can be drawn whole. Doubles: a long line overflows any int.
    const size = new Float64Array(g.n);
    const state = new Uint8Array(g.n); // 1 on the path, 2 done
    const measure = (v: number): number => {
      if (state[v] === 2) return size[v];
      if (state[v] === 1) return 1; // a loop in bad data
      state[v] = 1;
      const { seed, pollen } = this.parentsOf(v);
      let s = 1;
      for (const [p, out, unknown] of [
        [seed, SEED_OUTSIDE, SEED_UNKNOWN],
        [pollen, POLLEN_OUTSIDE, POLLEN_UNKNOWN],
      ])
        if (p >= 0) s += measure(p);
        else if (g.flags[v] & (out | unknown)) s += 1;
      state[v] = 2;
      size[v] = s;
      return s;
    };
    const whole = measure(this.root) <= MAX_BOXES;

    const expanded = new Uint8Array(g.n);
    const onPath = new Uint8Array(g.n);
    const boxes = this.boxes;
    const add = (b: Omit<Box, 'x' | 'y'>) => {
      boxes.push({ ...b, x: 0, y: 0 });
      return boxes.length - 1;
    };
    const grow = (v: number, child: number, seed: boolean, depth: number) => {
      const fold = onPath[v] || (!whole && expanded[v]);
      const me = add({
        node: v,
        label: g.epithets[v],
        italic: g.kinds[v] <= 1,
        outside: false,
        folded: false,
        child,
        seed,
        depth,
      });
      const { seed: sp, pollen: pp } = this.parentsOf(v);
      const has = sp >= 0 || pp >= 0 || g.flags[v] !== 0;
      if (fold) {
        if (has) {
          boxes[me].folded = true;
          this.foldedCount++;
        }
        return;
      }
      expanded[v] = 1;
      onPath[v] = 1;
      for (const [p, isSeed, out] of [
        [sp, true, SEED_OUTSIDE],
        [pp, false, POLLEN_OUTSIDE],
      ] as const) {
        if (p >= 0) grow(p, me, isSeed, depth + 1);
        else if (
          g.flags[v] &
          (isSeed
            ? SEED_OUTSIDE | SEED_UNKNOWN
            : POLLEN_OUTSIDE | POLLEN_UNKNOWN)
        ) {
          const f =
            g.flags[v] & out && g.foreign.get(v)?.find(([s]) => s === isSeed);
          add({
            node: -1,
            label: f ? `${f[1]} ${f[2]}` : 'Unknown',
            italic: !!f,
            outside: true,
            folded: false,
            child: me,
            seed: isSeed,
            depth: depth + 1,
          });
        }
      }
      onPath[v] = 0;
    };
    grow(this.root, -1, true, 0);
    this.place();
    this.fit(false);
    this.request();
  }

  // Each box sits midway between its two parents, and the parents sit as close
  // as their own trees allow: every row of the two trees is compared, so a
  // parent with no ancestors gets a branch as long as its partner's. Contours
  // hold, per row above a box, its tree's leftmost and rightmost centre.
  private place() {
    const boxes = this.boxes;
    const parents: number[][] = boxes.map(() => []);
    boxes.forEach((b, i) => b.child >= 0 && parents[b.child].push(i));
    const vertical = this.orientation === 'vertical';
    const step = vertical ? BOX_W + GAP : BOX_H + GAP;
    const offset: number[] = new Array(boxes.length).fill(0);
    const contour = (i: number): [number[], number[]] => {
      const ps = parents[i];
      if (!ps.length) return [[0], [0]];
      if (ps.length === 1) {
        const [l, r] = contour(ps[0]);
        return [
          [0, ...l],
          [0, ...r],
        ];
      }
      const [al, ar] = contour(ps[0]);
      const [bl, br] = contour(ps[1]);
      let s = step / 2;
      for (let k = 0; k < Math.min(ar.length, bl.length); k++) {
        s = Math.max(s, (step + ar[k] - bl[k]) / 2);
      }
      offset[ps[0]] = -s;
      offset[ps[1]] = s;
      const left = [0];
      const right = [0];
      for (let k = 0; k < Math.max(al.length, bl.length); k++) {
        left.push(k < al.length ? al[k] - s : bl[k] + s);
        right.push(k < br.length ? br[k] + s : ar[k] - s);
      }
      return [left, right];
    };
    contour(0);
    const along: number[] = new Array(boxes.length);
    // Boxes are added depth first, so a child always comes before its parents.
    for (let i = 0; i < boxes.length; i++) {
      const c = boxes[i].child;
      along[i] = (c >= 0 ? along[c] : 0) + offset[i];
    }
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (vertical) {
        b.x = along[i];
        b.y = -b.depth * ROW;
      } else {
        b.x = -b.depth * COLUMN;
        b.y = along[i];
      }
    }
  }

  // --- view ------------------------------------------------------------------

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    const first = !this.w;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (first) this.fit(false);
    this.draw();
  }

  private go(k: number, tx: number, ty: number, animate: boolean) {
    cancelAnimationFrame(this.anim);
    if (
      !animate ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      Object.assign(this, { k, tx, ty });
      this.request();
      return;
    }
    const from = { k: this.k, tx: this.tx, ty: this.ty };
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 400);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      this.k = Math.exp(
        Math.log(from.k) + (Math.log(k) - Math.log(from.k)) * e,
      );
      this.tx = from.tx + (tx - from.tx) * e;
      this.ty = from.ty + (ty - from.ty) * e;
      this.draw();
      if (t < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  private zoomAt(sx: number, sy: number, factor: number, animate = false) {
    const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.k * factor));
    const f = k / this.k;
    this.go(k, sx - (sx - this.tx) * f, sy - (sy - this.ty) * f, animate);
  }

  // --- input -----------------------------------------------------------------

  private local(e: PointerEvent | WheelEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private pick(px: number, py: number) {
    const x = (px - this.tx) / this.k;
    const y = (py - this.ty) / this.k;
    const slack = 3 / this.k;
    for (let i = this.boxes.length - 1; i >= 0; i--) {
      const b = this.boxes[i];
      if (
        Math.abs(b.x - x) <= BOX_W / 2 + slack &&
        Math.abs(b.y - y) <= BOX_H / 2 + slack
      )
        return i;
    }
    return -1;
  }

  private setHover(i: number) {
    this.canvas.style.cursor = this.press?.dragged
      ? 'grabbing'
      : i >= 0 && this.boxes[i].node >= 0
        ? 'pointer'
        : 'grab';
    if (i === this.hover) return;
    this.hover = i;
    this.request();
    const b = this.boxes[i];
    if (!b || b.node < 0) this.cb.onHover(null, 0, 0);
    else
      this.cb.onHover(
        b.node,
        b.x * this.k + this.tx,
        (b.y - BOX_H / 2) * this.k + this.ty,
      );
  }

  private onPointerDown = (e: PointerEvent) => {
    const p = this.local(e);
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, p);
    cancelAnimationFrame(this.anim);
    if (this.pointers.size === 1) this.press = { ...p, dragged: false };
    else if (this.pointers.size === 2) {
      const [a, b] = Array.from(this.pointers.values());
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.k };
      if (this.press) this.press.dragged = true;
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    const p = this.local(e);
    const prev = this.pointers.get(e.pointerId);
    if (!prev) {
      this.setHover(this.pick(p.x, p.y));
      return;
    }
    this.pointers.set(e.pointerId, p);
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = Array.from(this.pointers.values());
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      this.tx += (p.x - prev.x) / 2;
      this.ty += (p.y - prev.y) / 2;
      this.zoomAt(
        (a.x + b.x) / 2,
        (a.y + b.y) / 2,
        (this.pinch.k * d) / this.pinch.d / this.k,
      );
      return;
    }
    if (!this.press) return;
    if (
      !this.press.dragged &&
      Math.hypot(p.x - this.press.x, p.y - this.press.y) < CLICK_SLOP
    )
      return;
    this.press.dragged = true;
    this.tx += p.x - prev.x;
    this.ty += p.y - prev.y;
    this.setHover(-1);
    this.canvas.style.cursor = 'grabbing';
    this.request();
  };

  private onPointerUp = (e: PointerEvent) => {
    const p = this.local(e);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size) return;
    // A click on an orchid's box picks it; elsewhere, nothing: the tree
    // stays until another orchid is picked or the selection is cleared.
    if (this.press && !this.press.dragged && e.type === 'pointerup') {
      const b = this.boxes[this.pick(p.x, p.y)];
      if (b && b.node >= 0) this.cb.onSelect(b.node);
    }
    this.press = null;
    this.setHover(this.pick(p.x, p.y));
  };

  private onPointerLeave = () => {
    if (!this.pointers.size) this.setHover(-1);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = this.local(e);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.h : 1;
    const rate = e.ctrlKey ? 0.01 : 0.0015;
    this.setHover(-1);
    this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * unit * rate));
  };

  // --- drawing ---------------------------------------------------------------

  private request() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  draw() {
    const { ctx, dpr, w, h, theme, k, tx, ty, boxes } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!w || !h) return;
    if (!boxes.length) {
      ctx.font = `14px ${this.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = mixColor(theme.fg, theme.bg, 0.6);
      ctx.fillText(
        'Pick an orchid, in the search or another view, to see its family tree.',
        w / 2,
        h / 2,
      );
      return;
    }
    const vertical = this.orientation === 'vertical';
    // The world rectangle in view, grown by a box.
    const vx0 = -tx / k - BOX_W;
    const vx1 = (w - tx) / k + BOX_W;
    const vy0 = -ty / k - ROW;
    const vy1 = (h - ty) / k + ROW;
    const seen = (b: Box) =>
      b.x >= vx0 && b.x <= vx1 && b.y >= vy0 && b.y <= vy1;

    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * tx, dpr * ty);

    // Links, at right angles: a stem out of the child, in the line colour,
    // to a bar across the gap between generations, and from it a branch in
    // the parent's colour (seed or pollen) into each parent.
    const stems = new Path2D();
    const branches = [new Path2D(), new Path2D()]; // seed, pollen
    const stemmed = new Set<number>();
    for (const b of boxes) {
      if (b.child < 0) continue;
      const c = boxes[b.child];
      if (!seen(b) && !seen(c)) continue;
      const branch = branches[b.seed ? 0 : 1];
      if (vertical) {
        const y0 = c.y - BOX_H / 2;
        const y1 = b.y + BOX_H / 2;
        const mid = (y0 + y1) / 2;
        if (!stemmed.has(b.child)) {
          stems.moveTo(c.x, y0);
          stems.lineTo(c.x, mid);
        }
        branch.moveTo(c.x, mid);
        branch.lineTo(b.x, mid);
        branch.lineTo(b.x, y1);
      } else {
        const x0 = c.x - BOX_W / 2;
        const x1 = b.x + BOX_W / 2;
        const mid = (x0 + x1) / 2;
        if (!stemmed.has(b.child)) {
          stems.moveTo(x0, c.y);
          stems.lineTo(mid, c.y);
        }
        branch.moveTo(mid, c.y);
        branch.lineTo(mid, b.y);
        branch.lineTo(x1, b.y);
      }
      stemmed.add(b.child);
    }
    ctx.lineWidth = Math.max(1, 1.5 / k);
    ctx.strokeStyle = mixColor(theme.fg, theme.bg, EDGE_ALPHA * 2.5);
    ctx.stroke(stems);
    branches.forEach((path, n) => {
      ctx.strokeStyle = mixColor(n ? POLLEN_COLOR : SEED_COLOR, theme.bg, 0.8);
      ctx.stroke(path);
    });

    // Boxes, one path per colour.
    const r = Math.min(6, BOX_H / 3);
    KINDS.forEach((kind, ki) => {
      const path = new Path2D();
      for (const b of boxes)
        if (b.node >= 0 && this.g!.kinds[b.node] === ki && seen(b))
          path.roundRect(b.x - BOX_W / 2, b.y - BOX_H / 2, BOX_W, BOX_H, r);
      ctx.fillStyle = KIND_COLORS[kind];
      ctx.fill(path);
    });
    // Outside the genus or unknown: an outline only; dashed when unknown.
    const outer = new Path2D();
    const unknown = new Path2D();
    for (const b of boxes) {
      if (b.node >= 0 || !seen(b)) continue;
      (b.italic ? outer : unknown).roundRect(
        b.x - BOX_W / 2,
        b.y - BOX_H / 2,
        BOX_W,
        BOX_H,
        r,
      );
    }
    ctx.fillStyle = theme.bg;
    ctx.fill(outer);
    ctx.fill(unknown);
    ctx.lineWidth = Math.max(1, 1.25 / k);
    ctx.strokeStyle = mixColor(theme.fg, theme.bg, 0.45);
    ctx.stroke(outer);
    ctx.setLineDash([4, 3]);
    ctx.stroke(unknown);
    ctx.setLineDash([]);

    // The orchid under the pointer, everywhere it appears; and the tree's
    // own orchid.
    const ring = (b: Box, width: number) => {
      ctx.lineWidth = width / k;
      ctx.strokeStyle = theme.fg;
      ctx.beginPath();
      ctx.roundRect(
        b.x - BOX_W / 2 - width / 2 / k,
        b.y - BOX_H / 2 - width / 2 / k,
        BOX_W + width / k,
        BOX_H + width / k,
        r + width / 2 / k,
      );
      ctx.stroke();
    };
    const hovered = boxes[this.hover];
    if (hovered && hovered.node >= 0)
      for (const b of boxes) if (b.node === hovered.node && seen(b)) ring(b, 2);
    ring(boxes[0], 3);

    // Names, once legible, in screen pixels so they stay crisp.
    if (BOX_H * k >= MIN_TEXT_PX) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const size = Math.min(FONT_SIZE, BOX_H * k * 0.45);
      const room = BOX_W * k - 12;
      for (const italic of [false, true]) {
        ctx.font = `${italic ? 'italic ' : ''}${size}px ${this.fontFamily}`;
        for (const b of boxes) {
          if (b.italic !== italic || !seen(b)) continue;
          const text = fitText(ctx, b.folded ? `${b.label} …` : b.label, room);
          ctx.fillStyle =
            b.node >= 0 ? 'white' : mixColor(theme.fg, theme.bg, 0.7);
          ctx.fillText(text, b.x * k + tx, b.y * k + ty + 0.5);
        }
      }
    }

    // How it was cut short, if it was.
    if (this.foldedCount) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `12px ${this.fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = mixColor(theme.fg, theme.bg, EDGE_ALPHA * 3.5);
      ctx.fillText(
        `Too big to draw whole: orchids met again end in “…”, their parents shown where they first appear (${this.foldedCount.toLocaleString('en-US')} folded).`,
        10,
        10,
      );
    }
  }
}
