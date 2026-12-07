import { KINDS, type Graph, type Lineage } from './graph';
import { layOut, type Orientation, type TreeLayout } from './layout';
import { BOXES, type Look } from './looks';

// Draws a genus tree on a canvas and handles panning, zooming and picking,
// without a graph library: thousands of nodes and links stay smooth because
// each frame draws only what's on screen, in one path per colour, and names
// only once they're big enough to read.

export const KIND_COLORS: Record<(typeof KINDS)[number], string> = {
  species: 'rgb(103, 187, 110)',
  natural: 'rgb(91, 175, 248)',
  primary: 'rgb(130, 168, 248)',
  complex: '#97999a',
  hybrid: '#97999a',
};
// The coloured edge left round a hollow node, in pixels.
const HOLLOW_RIM_PX = 2.5;

export const SEED_COLOR = 'rgb(218, 112, 214)';
export const POLLEN_COLOR = 'rgb(232, 160, 40)';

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

type Callbacks = {
  onSelect: (i: number | null) => void;
  // The node under the pointer changed; x, y is the top centre of its box
  // on screen.
  onHover: (i: number | null, x: number, y: number) => void;
};

const FONT_SIZE = 12;
// Names show once they'd be at least this many pixels tall.
const MIN_LABEL_PX = 7;
// Corners are rounded once a node is this many pixels tall.
const MIN_ROUND_PX = 10;
// Dots are named once their cell is this many pixels wide.
const MIN_DOT_LABEL_CELL = 64;
const MAX_DOT_PX = 18;
const PADDING = 24;
const CLICK_SLOP = 4;

// Above this many nodes and links on screen, frames reuse a cached picture
// of the scene while it moves, and redraw it sharp once still.
const DIRECT_LIMIT = 12000;
const IDLE_MS = 150;
// Links start fading once more than this many are on screen.
const CROWD = 4000;
const MIN_EDGE_ALPHA = 0.12;
// The cache's margin on each side, as a share of the screen.
const CACHE_MARGIN = 0.25;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export class TreeCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cb: Callbacks;
  private look: Look;
  private g: Graph | null = null;
  private bands: number[][] = [];
  // With a lineage lit, how many of it are in each generation.
  private litCounts: number[] | null = null;
  private orientation: Orientation = 'vertical';
  private layout: TreeLayout | null = null;
  // The canvas shape the layout was made for, rounded.
  private shape = 0;
  private theme: Theme = { fg: '#000', bg: '#fff' };
  private fontFamily = 'sans-serif';
  private lit: Lineage | null = null;
  private focus = -1;
  private hover = -1;
  private labels: (string | undefined)[] = [];
  private cuts = new Map<number, { room: number; text: string }>();
  private grid = new Map<number, number[]>();

  // Screen = world × k + (tx, ty), in CSS pixels.
  private k = 1;
  private tx = 0;
  private ty = 0;
  private minK = 0.01;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private moved = false; // by the visitor, since the last fit

  private frame = 0;
  private anim = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; dragged: boolean } | null = null;
  private pinch: { d: number; k: number } | null = null;
  private resizeObserver: ResizeObserver;
  private interacting = false;
  private idle = 0;
  private cache = {
    canvas: document.createElement('canvas'),
    valid: false,
    k: 1,
    tx: 0,
    ty: 0,
    mx: 0,
    my: 0,
    w: 0,
    h: 0,
    at: 0,
  };

  constructor(canvas: HTMLCanvasElement, cb: Callbacks, look: Look = BOXES) {
    this.look = look;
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
    clearTimeout(this.idle);
    this.resizeObserver.disconnect();
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointercancel', this.onPointerUp);
    c.removeEventListener('pointerleave', this.onPointerLeave);
    c.removeEventListener('wheel', this.onWheel);
  }

  private get HW() {
    return this.look.nodeWidth / 2;
  }

  private get HH() {
    return this.look.nodeHeight / 2;
  }

  // The hit-test grid's cell: about one node and its gap.
  private get cell() {
    return Math.max(
      this.look.nodeWidth + this.look.colGap,
      this.look.nodeHeight + this.look.rowGap,
    );
  }

  setGraph(g: Graph, bands: number[][], orientation: Orientation) {
    if (g !== this.g) {
      this.labels = [];
      this.cuts.clear();
    }
    this.g = g;
    this.bands = bands;
    this.countLit();
    this.orientation = orientation;
    this.relayout();
  }

  // Lays the tree out for the canvas's current shape.
  private relayout() {
    const g = this.g;
    if (!g) return;
    this.shape = shapeOf(this.aspect);
    const layout = layOut(
      g,
      this.bands,
      this.orientation,
      Math.exp(this.shape),
      this.look,
    );
    const keep = !!this.lit;
    this.layout = layout;
    this.grid.clear();
    for (let i = 0; i < g.n; i++) {
      const key = this.cellKey(layout.x[i], layout.y[i]);
      const cell = this.grid.get(key);
      if (cell) cell.push(i);
      else this.grid.set(key, [i]);
    }
    this.cache.valid = false;
    // Keep the chosen lineage in view; otherwise show it all.
    if (keep) this.frameNodes(this.lit!.nodes);
    else this.fit(false);
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    this.invalidate();
  }

  setLineage(lit: Lineage | null, focus: number) {
    this.lit = lit;
    this.focus = lit ? focus : -1;
    this.countLit();
    this.invalidate();
  }

  private countLit() {
    const lit = this.lit;
    this.litCounts = lit
      ? this.bands.map((band) => band.filter((i) => lit.nodes[i]).length)
      : null;
  }

  // The size of the screen the layout should fill, as width / height.
  get aspect() {
    return this.w && this.h ? this.w / this.h : 1.6;
  }

  fit(animate = true) {
    const l = this.layout;
    if (!l) return;
    this.moved = false;
    this.frameBox(0, 0, l.width, l.height, animate, true);
  }

  zoomBy(factor: number) {
    this.moved = true;
    this.zoomAt(this.w / 2, this.h / 2, factor, true);
  }

  // Frames the nodes flagged in `nodes`.
  frameNodes(nodes: Uint8Array) {
    const l = this.layout;
    if (!l) return;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < nodes.length; i++) {
      if (!nodes[i]) continue;
      x0 = Math.min(x0, l.x[i] - this.HW);
      x1 = Math.max(x1, l.x[i] + this.HW);
      y0 = Math.min(y0, l.y[i] - this.HH);
      y1 = Math.max(y1, l.y[i] + this.HH);
    }
    if (x0 === Infinity) return;
    this.moved = true;
    this.frameBox(x0, y0, x1, y1, true, false);
  }

  // --- view ----------------------------------------------------------------

  private frameBox(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    animate: boolean,
    setMin: boolean,
  ) {
    if (!this.w || !this.h) return;
    const bw = Math.max(1, x1 - x0);
    const bh = Math.max(1, y1 - y0);
    // Room above for the band names.
    const top = PADDING + 20;
    const k = Math.min(
      this.look.maxZoom,
      this.look.maxFit,
      (this.w - 2 * PADDING) / bw,
      (this.h - top - PADDING) / bh,
    );
    if (setMin) this.minK = Math.min(k * 0.5, 1);
    const tx = (this.w - bw * k) / 2 - x0 * k;
    const ty = top + (this.h - top - PADDING - bh * k) / 2 - y0 * k;
    this.go(k, tx, ty, animate);
  }

  private go(k: number, tx: number, ty: number, animate: boolean) {
    cancelAnimationFrame(this.anim);
    if (
      !animate ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      this.k = k;
      this.tx = tx;
      this.ty = ty;
      this.request();
      return;
    }
    const from = { k: this.k, tx: this.tx, ty: this.ty };
    const start = performance.now();
    const duration = 400;
    // Interpolate the world point at the screen centre and the log of the
    // zoom, so the motion reads as a straight move, not a swoop.
    const cx = this.w / 2;
    const cy = this.h / 2;
    const a = { x: (cx - from.tx) / from.k, y: (cy - from.ty) / from.k };
    const b = { x: (cx - tx) / k, y: (cy - ty) / k };
    const step = (now: number) => {
      const t = ease(Math.min(1, (now - start) / duration));
      const kk = Math.exp(
        Math.log(from.k) + (Math.log(k) - Math.log(from.k)) * t,
      );
      const wx = a.x + (b.x - a.x) * t;
      const wy = a.y + (b.y - a.y) * t;
      this.k = kk;
      this.tx = cx - wx * kk;
      this.ty = cy - wy * kk;
      this.touch();
      this.draw();
      if (t < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  private zoomAt(sx: number, sy: number, factor: number, animate = false) {
    const k = Math.min(this.look.maxZoom, Math.max(this.minK, this.k * factor));
    const f = k / this.k;
    if (!animate) this.touch();
    this.go(k, sx - (sx - this.tx) * f, sy - (sy - this.ty) * f, animate);
  }

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    // Keep the centre where it was.
    this.tx += (w - this.w) / 2;
    this.ty += (h - this.h) / 2;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.cache.valid = false;
    if (this.g && shapeOf(this.aspect) !== this.shape) this.relayout();
    else if (!this.moved) this.fit(false);
    else this.draw();
  }

  // --- input ---------------------------------------------------------------

  private local(e: PointerEvent | WheelEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onPointerDown = (e: PointerEvent) => {
    const p = this.local(e);
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, p);
    cancelAnimationFrame(this.anim);
    if (this.pointers.size === 1) {
      this.press = { ...p, dragged: false };
    } else if (this.pointers.size === 2) {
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
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      // Pan with the midpoint, zoom with the spread.
      this.tx += (p.x - prev.x) / 2;
      this.ty += (p.y - prev.y) / 2;
      this.moved = true;
      this.zoomAt(mx, my, (this.pinch.k * d) / this.pinch.d / this.k);
      return;
    }

    if (!this.press) return;
    if (
      !this.press.dragged &&
      Math.hypot(p.x - this.press.x, p.y - this.press.y) < CLICK_SLOP
    )
      return;
    this.press.dragged = true;
    this.moved = true;
    this.tx += p.x - prev.x;
    this.ty += p.y - prev.y;
    this.setHover(-1);
    this.canvas.style.cursor = 'grabbing';
    this.touch();
    this.request();
  };

  private onPointerUp = (e: PointerEvent) => {
    const p = this.local(e);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 0) {
      if (this.press && !this.press.dragged && e.type === 'pointerup') {
        const i = this.pick(p.x, p.y);
        this.cb.onSelect(i < 0 ? null : i);
      }
      this.press = null;
      this.canvas.style.cursor = '';
      this.setHover(this.pick(p.x, p.y));
    }
  };

  private onPointerLeave = () => {
    if (!this.pointers.size) this.setHover(-1);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = this.local(e);
    // Pinches on a trackpad arrive as wheel events with ctrlKey, in smaller
    // steps than a mouse wheel's.
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.h : 1;
    const rate = e.ctrlKey ? 0.01 : 0.0015;
    this.moved = true;
    this.setHover(-1);
    this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * unit * rate));
  };

  private setHover(i: number) {
    this.canvas.style.cursor = this.press?.dragged
      ? 'grabbing'
      : i >= 0
        ? 'pointer'
        : '';
    if (i === this.hover) return;
    this.hover = i;
    this.request();
    const l = this.layout;
    if (i < 0 || !l) this.cb.onHover(null, 0, 0);
    else
      this.cb.onHover(
        i,
        l.x[i] * this.k + this.tx,
        (l.y[i] - this.half(this.k).hh) * this.k + this.ty,
      );
  }

  // Whether names are drawn at the current zoom.
  get labelled() {
    return this.look.shape === 'dot'
      ? this.dotLabels(this.k)
      : FONT_SIZE * this.k >= MIN_LABEL_PX;
  }

  // Dots get names beneath once a cell is this wide on screen.
  private dotLabels(k: number) {
    return (this.look.nodeWidth + this.look.colGap) * k >= MIN_DOT_LABEL_CELL;
  }

  private cellKey(x: number, y: number) {
    return Math.floor(x / this.cell) * 1_000_003 + Math.floor(y / this.cell);
  }

  // The node under a screen point, or -1.
  private pick(sx: number, sy: number) {
    const l = this.layout;
    if (!l) return -1;
    const x = (sx - this.tx) / this.k;
    const y = (sy - this.ty) / this.k;
    // Small nodes get a few pixels' grace.
    const slack = 3 / this.k;
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const cell = this.grid.get((cx + dx) * 1_000_003 + (cy + dy));
        if (!cell) continue;
        for (const i of cell) {
          if (this.lit && !this.lit.nodes[i]) continue; // not drawn
          if (
            Math.abs(l.x[i] - x) <= this.HW + slack &&
            Math.abs(l.y[i] - y) <= this.HH + slack
          )
            return i;
        }
      }
    }
    return -1;
  }

  // --- drawing -------------------------------------------------------------

  private request() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private label(ctx: CanvasRenderingContext2D, i: number) {
    let s = this.labels[i];
    if (s !== undefined) return s;
    const room = this.look.nodeWidth - 10;
    s = this.g!.epithets[i];
    if (ctx.measureText(s).width > room) {
      let lo = 0;
      let hi = s.length;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ctx.measureText(s.slice(0, mid) + '…').width <= room) lo = mid;
        else hi = mid - 1;
      }
      s = s.slice(0, lo).trimEnd() + '…';
    }
    this.labels[i] = s;
    return s;
  }

  // How much a frame at the current view would draw: the share of the tree
  // on screen times its nodes and links.
  private cost() {
    const l = this.layout!;
    const g = this.g!;
    const vx0 = Math.max(0, -this.tx / this.k);
    const vy0 = Math.max(0, -this.ty / this.k);
    const vx1 = Math.min(l.width, (this.w - this.tx) / this.k);
    const vy1 = Math.min(l.height, (this.h - this.ty) / this.k);
    if (vx1 <= vx0 || vy1 <= vy0) return 0;
    const share = ((vx1 - vx0) * (vy1 - vy0)) / Math.max(1, l.width * l.height);
    return share * (g.n + g.m);
  }

  // Marks the view as moving: frames reuse the cached scene until it has
  // been still a moment.
  private touch() {
    this.interacting = true;
    clearTimeout(this.idle);
    this.idle = window.setTimeout(() => {
      this.interacting = false;
      this.invalidate();
    }, IDLE_MS);
  }

  private invalidate() {
    this.cache.valid = false;
    this.request();
  }

  draw() {
    const { ctx, g, layout: l, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (!g || !l || !this.w || !this.h) return;

    if (this.cost() <= DIRECT_LIMIT) {
      // Cheap enough to draw sharp every frame.
      this.cache.valid = false;
      this.renderScene(ctx, dpr, this.k, this.tx, this.ty, this.w, this.h);
    } else {
      const c = this.cache;
      const ratio = this.k / c.k;
      // Redraw the cache once still, or mid-gesture when it has been
      // stretched too far to stand in.
      const stale =
        !c.valid ||
        (!this.interacting &&
          (ratio !== 1 || c.tx !== this.tx || c.ty !== this.ty)) ||
        (performance.now() - c.at > 400 && (ratio > 3 || ratio < 0.4));
      if (stale) this.renderCache();
      this.blit();
    }

    this.drawOverlay();
  }

  // The scene, with a margin around the screen so a pan has something to
  // show, at up to twice the CSS resolution.
  private renderCache() {
    const c = this.cache;
    const mx = Math.round(this.w * CACHE_MARGIN);
    const my = Math.round(this.h * CACHE_MARGIN);
    const s = Math.min(this.dpr, 2);
    const cw = this.w + 2 * mx;
    const ch = this.h + 2 * my;
    if (
      c.canvas.width !== Math.round(cw * s) ||
      c.canvas.height !== Math.round(ch * s)
    ) {
      c.canvas.width = Math.round(cw * s);
      c.canvas.height = Math.round(ch * s);
    }
    const cctx = c.canvas.getContext('2d')!;
    cctx.setTransform(s, 0, 0, s, 0, 0);
    cctx.clearRect(0, 0, cw, ch);
    this.renderScene(cctx, s, this.k, this.tx + mx, this.ty + my, cw, ch);
    Object.assign(c, {
      valid: true,
      k: this.k,
      tx: this.tx,
      ty: this.ty,
      mx,
      my,
      w: cw,
      h: ch,
      at: performance.now(),
    });
  }

  // The cached scene, moved and scaled to the current view.
  private blit() {
    const { ctx, cache: c, dpr } = this;
    const r = this.k / c.k;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = r !== 1;
    ctx.drawImage(
      c.canvas,
      this.tx - (c.tx + c.mx) * r,
      this.ty - (c.ty + c.my) * r,
      c.w * r,
      c.h * r,
    );
  }

  // Links, nodes and names, for a view of `w` × `h` CSS pixels at `scale`
  // device pixels each.
  private renderScene(
    ctx: CanvasRenderingContext2D,
    scale: number,
    k: number,
    tx: number,
    ty: number,
    w: number,
    h: number,
  ) {
    const g = this.g!;
    const l = this.layout!;
    const theme = this.theme;

    // The world rectangle in view, grown by a node so links at the rim
    // still draw.
    const vx0 = -tx / k - this.look.nodeWidth;
    const vy0 = -ty / k - this.look.nodeWidth;
    const vx1 = (w - tx) / k + this.look.nodeWidth;
    const vy1 = (h - ty) / k + this.look.nodeWidth;
    const { x, y } = l;
    const vertical = l.orientation === 'vertical';
    const lit = this.lit;

    ctx.setTransform(scale * k, 0, 0, scale * k, scale * tx, scale * ty);

    // Links: parent's outgoing side to child's incoming side.
    // Links meet nodes at their drawn edge.
    const { hw: ew, hh: eh } = this.half(k);
    let drawn = 0;
    const edgePath = (pick: (e: number) => boolean) => {
      const path = new Path2D();
      for (let e = 0; e < g.m; e++) {
        if (!pick(e)) continue;
        const p = g.edgeParent[e];
        const c = g.edgeChild[e];
        const ax = vertical ? x[p] : x[p] + ew;
        const ay = vertical ? y[p] + eh : y[p];
        const bx = vertical ? x[c] : x[c] - ew;
        const by = vertical ? y[c] - eh : y[c];
        if (
          (ax < vx0 && bx < vx0) ||
          (ax > vx1 && bx > vx1) ||
          (ay < vy0 && by < vy0) ||
          (ay > vy1 && by > vy1)
        )
          continue;
        path.moveTo(ax, ay);
        path.lineTo(bx, by);
        drawn++;
      }
      return path;
    };

    // Thousands of links on screen would merge into a solid mass: fade
    // them as they crowd.
    const crowd = (count: number) =>
      Math.max(
        MIN_EDGE_ALPHA,
        Math.min(1, Math.sqrt(CROWD / Math.max(1, count))),
      );
    ctx.lineWidth = 1 / k;
    const edgeColor = (t: number) =>
      mixColor(theme.fg, theme.bg, EDGE_ALPHA * t);
    // With a lineage lit, only its links: the rest of the genus goes.
    if (lit) {
      ctx.lineWidth = 2.5 / k;
      ctx.strokeStyle = SEED_COLOR;
      ctx.stroke(edgePath((e) => !!lit.edges[e] && !!g.edgeSeed[e]));
      ctx.strokeStyle = POLLEN_COLOR;
      ctx.stroke(edgePath((e) => !!lit.edges[e] && !g.edgeSeed[e]));
    } else {
      const path = edgePath(() => true);
      ctx.strokeStyle = edgeColor(crowd(drawn));
      ctx.stroke(path);
    }

    // Nodes, one path per kind (and per faded or not).
    const round = this.look.nodeHeight * k >= MIN_ROUND_PX;
    const visible: number[] = [];
    for (let i = 0; i < g.n; i++) {
      if (x[i] < vx0 || x[i] > vx1 || y[i] < vy0 || y[i] > vy1) continue;
      if (lit && !lit.nodes[i]) continue;
      visible.push(i);
    }
    const { hw, hh } = this.half(k);
    const dot = this.look.shape === 'dot';
    // Dots too small to show as round are drawn as squares, much faster.
    const circle = dot && hw * k >= 1.5;
    const fill = () => {
      KINDS.forEach((kind, ki) => {
        const path = new Path2D();
        let any = false;
        for (const i of visible) {
          if (g.kinds[i] !== ki) continue;
          any = true;
          if (circle) {
            path.moveTo(x[i] + hw, y[i]);
            path.arc(x[i], y[i], hw, 0, 2 * Math.PI);
          } else if (round)
            path.roundRect(x[i] - hw, y[i] - hh, 2 * hw, 2 * hh, 6);
          else path.rect(x[i] - hw, y[i] - hh, 2 * hw, 2 * hh);
        }
        if (!any) return;
        ctx.fillStyle = KIND_COLORS[kind];
        ctx.fill(path);
      });
    };
    fill();
    // Hybrids short of a parent in the genus: hollowed out, once there's
    // room to see a hole.
    const rim = HOLLOW_RIM_PX / k;
    if (hw - rim >= 0.75 / k) {
      const holes = new Path2D();
      let any = false;
      for (const i of visible) {
        if (!g.flags[i]) continue;
        any = true;
        if (circle) {
          holes.moveTo(x[i] + hw - rim, y[i]);
          holes.arc(x[i], y[i], hw - rim, 0, 2 * Math.PI);
        } else if (round)
          holes.roundRect(
            x[i] - hw + rim,
            y[i] - hh + rim,
            2 * (hw - rim),
            2 * (hh - rim),
            4,
          );
        else
          holes.rect(
            x[i] - hw + rim,
            y[i] - hh + rim,
            2 * (hw - rim),
            2 * Math.max(0, hh - rim),
          );
      }
      if (any) {
        ctx.fillStyle = theme.bg;
        ctx.fill(holes);
      }
    }
    this.outline(ctx, k, this.focus, 3);

    // Names: beneath dots once there's room, inside boxes once legible.
    if (dot) {
      if (this.dotLabels(k)) this.dotNames(ctx, scale, k, tx, ty, visible);
    } else if (FONT_SIZE * k >= MIN_LABEL_PX) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'white';
      for (const italic of [false, true]) {
        ctx.font = `${italic ? 'italic ' : ''}${FONT_SIZE}px ${this.fontFamily}`;
        for (const i of visible) {
          if (g.kinds[i] <= 1 !== italic) continue; // species, natural
          // Hollow boxes take the text colour.
          ctx.fillStyle = g.flags[i] ? theme.fg : 'white';
          ctx.fillText(this.label(ctx, i), x[i], y[i] + 0.5);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  // Half a node's size at zoom k: at least a pixel, so a whole genus shows.
  // Dots stop growing past MAX_DOT_PX: zooming in spreads them out instead.
  private half(k: number) {
    if (this.look.shape === 'dot') {
      const r = Math.max(Math.min(this.HW, MAX_DOT_PX / 2 / k), 1 / k);
      return { hw: r, hh: r };
    }
    return { hw: Math.max(this.HW, 1 / k), hh: Math.max(this.HH, 0.5 / k) };
  }

  private outline(
    ctx: CanvasRenderingContext2D,
    k: number,
    i: number,
    width: number,
  ) {
    if (i < 0) return;
    const { x, y } = this.layout!;
    const { hw, hh } = this.half(k);
    ctx.lineWidth = width / k;
    ctx.strokeStyle = this.theme.fg;
    ctx.beginPath();
    if (this.look.shape === 'dot')
      ctx.arc(x[i], y[i], hw + width / 2 / k, 0, 2 * Math.PI);
    else if (this.look.nodeHeight * k >= MIN_ROUND_PX)
      ctx.roundRect(x[i] - hw, y[i] - hh, 2 * hw, 2 * hh, 6);
    else ctx.rect(x[i] - hw, y[i] - hh, 2 * hw, 2 * hh);
    ctx.stroke();
  }

  // Names beneath dots, in screen pixels, cut to their cell's width.
  private dotNames(
    ctx: CanvasRenderingContext2D,
    scale: number,
    k: number,
    tx: number,
    ty: number,
    visible: number[],
  ) {
    const g = this.g!;
    const { x, y } = this.layout!;
    const lit = this.lit;
    // Room per name, in steps so the cut names can be kept between frames.
    const room =
      Math.floor(((this.look.nodeWidth + this.look.colGap) * k - 6) / 8) * 8;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = this.theme.bg;
    ctx.fillStyle = this.theme.fg;
    for (const italic of [false, true]) {
      ctx.font = `${italic ? 'italic ' : ''}11px ${this.fontFamily}`;
      for (const i of visible) {
        if (g.kinds[i] <= 1 !== italic) continue; // species, natural
        let cut = this.cuts.get(i);
        if (!cut || cut.room !== room) {
          cut = { room, text: fitText(ctx, g.epithets[i], room) };
          this.cuts.set(i, cut);
        }
        const sx = x[i] * k + tx;
        const sy = (y[i] + this.half(k).hh) * k + ty + 2;
        ctx.strokeText(cut.text, sx, sy);
        ctx.fillText(cut.text, sx, sy);
      }
    }
    ctx.globalAlpha = 1;
  }

  // What changes without redrawing the scene: the outline under the
  // pointer, and the band names, in screen pixels, kept on screen while
  // their band is.
  private drawOverlay() {
    const { ctx, layout: l, k, tx, ty, dpr, theme } = this;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * tx, dpr * ty);
    this.outline(ctx, k, this.hover, 1.5);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `500 13px ${this.fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = theme.bg;
    ctx.fillStyle = theme.fg;
    const bands = l!.bands;
    // The last name's baseline, so names of thin bands don't pile up.
    let last = -Infinity;
    bands.forEach((b, n) => {
      const sx0 = b.x0 * k + tx;
      const sx1 = b.x1 * k + tx;
      const sy0 = b.y0 * k + ty;
      const sy1 = b.y1 * k + ty;
      if (sx1 < 0 || sx0 > this.w || sy1 < 0 || sy0 > this.h) return;
      // The room before the next band's name, side by side in horizontal.
      const next = bands[n + 1];
      const end =
        l!.orientation === 'horizontal' && next ? next.x0 * k + tx - 8 : this.w;
      const lx = Math.max(sx0, 8);
      const count = fmt.format(this.litCounts?.[b.generation] ?? b.count);
      const options = b.generation
        ? [
            `${ordinal(b.generation)} generation · ${count}`,
            `${ordinal(b.generation)} gen. · ${count}`,
            ordinal(b.generation),
          ]
        : [
            `Species and natural hybrids · ${count}`,
            `Species · ${count}`,
            'Species',
          ];
      const text = options.find((t) => lx + ctx.measureText(t).width <= end);
      if (!text) return;
      // Slide along the band's edge to stay in view.
      const tw = ctx.measureText(text).width;
      const x = Math.min(lx, Math.max(sx0, Math.min(sx1, end) - tw));
      const y = Math.max(sy0 - 6, 18);
      if (y > sy1) return;
      if (l!.orientation === 'vertical' && y - last < 16) return;
      last = y;
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    });
  }
}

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

// The canvas's shape, rounded so small resizes don't redo the layout.
const shapeOf = (aspect: number) => Math.round(Math.log(aspect) * 4) / 4;

const fmt = new Intl.NumberFormat('en-US');
const ordinal = (n: number) =>
  `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
