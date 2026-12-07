import { KINDS, type Graph, type Lineage } from './graph';
import type { Orientation } from './layout';
import {
  EDGE_ALPHA,
  fitText,
  KIND_COLORS,
  mixColor,
  POLLEN_COLOR,
  SEED_COLOR,
  type Theme,
} from './renderer';

// The genus tree in perspective: each generation a square plate of dots,
// the plates stacked top to bottom (vertical) or front to back along the
// width (horizontal), the links running between them. Drawn on a plain 2D
// canvas: nodes are projected each frame, plates painted far to near so
// nearer ones veil what's behind, and a large tree draws a sample of its
// links while it moves, all of them once still.
//
// Drag to turn it, shift-drag (or right-drag, or two fingers) to move it,
// wheel or pinch to zoom.

type Callbacks = {
  onSelect: (i: number | null) => void;
  onHover: (i: number | null, x: number, y: number) => void;
  onSpin?: (on: boolean) => void;
};

// Spacing of dots on a plate, and their size, in world units.
const SPACING = 10;
const DOT = 6;
const FADED = 0.1;
const PADDING = 24;
const CLICK_SLOP = 4;
const IDLE_MS = 150;
// While moving, at most this many links are drawn.
const MOVING_EDGES = 20000;
const CROWD = 4000;
const MIN_EDGE_ALPHA = 0.1;
// Names show beside dots this many pixels wide or more.
const MIN_NAMED_DOT = 16;
const MAX_NAMES = 600;
// The lineage is named when it's no bigger than this.
const MAX_LINEAGE_NAMES = 80;
const MAX_ZOOM = 40;
const MAX_FIT = 12;

const VIEWS: Record<Orientation, { yaw: number; pitch: number }> = {
  vertical: { yaw: 0.6, pitch: 0.5 },
  horizontal: { yaw: -0.55, pitch: 0.28 },
};

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// How orchids sit on a plate: in a square grid, or along a time axis
// shared by every plate, by the year they were registered.
export type Arrangement = 'grid' | 'date';

// Columns between the undated block and the first year.
const UNDATED_GAP = 3;

type TimeAxis = {
  first: number;
  last: number;
  // Columns per year, and in the undated block; columns and rows in all.
  perYear: number;
  undated: number;
  columns: number;
  rows: number;
};

type Plate = {
  generation: number;
  // Where the plate sits on the generation axis.
  b: number;
  count: number;
  members: number[];
  // Corners, in world units.
  corners: [number, number, number][];
  centre: [number, number, number];
};

export class TreeCanvas3D {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cb: Callbacks;
  private g: Graph | null = null;
  private orientation: Orientation = 'vertical';
  private theme: Theme = { fg: '#000', bg: '#fff' };
  private fontFamily = 'sans-serif';
  private lit: Lineage | null = null;
  private focus = -1;
  private hover = -1;

  // World positions, and their projection this frame.
  private wx = new Float32Array(0);
  private wy = new Float32Array(0);
  private wz = new Float32Array(0);
  private sx = new Float32Array(0);
  private sy = new Float32Array(0);
  private sd = new Float32Array(0); // depth
  private ss = new Float32Array(0); // pixels per world unit
  private plates: Plate[] = [];
  private arrangement: Arrangement;
  private time: TimeAxis | null = null;
  // Where this frame's plate names went, for the year labels to avoid.
  private nameBoxes: { y0: number; y1: number; x0: number; x1: number }[] =
    [];
  private radius = 1;

  // Camera: turned by yaw and pitch about the tree's centre, seen from
  // `dist` away, magnified by `zoom`, moved on screen by (panX, panY).
  private yaw = VIEWS.vertical.yaw;
  private pitch = VIEWS.vertical.pitch;
  private dist = 1;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private minZoom = 0.05;

  private w = 0;
  private h = 0;
  private dpr = 1;
  private frame = 0;
  private anim = 0;
  private spinFrame = 0;
  private spinning = false;
  private interacting = false;
  private idle = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private press: {
    x: number;
    y: number;
    dragged: boolean;
    pan: boolean;
  } | null = null;
  private pinch: { d: number; zoom: number } | null = null;
  private resizeObserver: ResizeObserver;

  constructor(
    canvas: HTMLCanvasElement,
    cb: Callbacks,
    arrangement: Arrangement = 'grid',
  ) {
    this.arrangement = arrangement;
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
    canvas.addEventListener('contextmenu', this.onContextMenu);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.anim);
    cancelAnimationFrame(this.spinFrame);
    clearTimeout(this.idle);
    this.resizeObserver.disconnect();
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointercancel', this.onPointerUp);
    c.removeEventListener('pointerleave', this.onPointerLeave);
    c.removeEventListener('wheel', this.onWheel);
    c.removeEventListener('contextmenu', this.onContextMenu);
    c.style.cursor = '';
  }

  // --- data ----------------------------------------------------------------

  setGraph(g: Graph, bands: number[][], orientation: Orientation) {
    this.g = g;
    this.orientation = orientation;
    this.layOut(bands);
    this.yaw = VIEWS[orientation].yaw;
    this.pitch = VIEWS[orientation].pitch;
    if (this.lit) this.frameNodes(this.lit.nodes, false);
    else this.fit(false);
  }

  // Each band a square-ish plate, `SPACING` between dots; plates a fixed
  // gap apart along the generation axis, the whole centred on the origin.
  private layOut(bands: number[][]) {
    const g = this.g!;
    const n = g.n;
    this.wx = new Float32Array(n);
    this.wy = new Float32Array(n);
    this.wz = new Float32Array(n);
    this.sx = new Float32Array(n);
    this.sy = new Float32Array(n);
    this.sd = new Float32Array(n);
    this.ss = new Float32Array(n);

    this.time = null;
    this.plates =
      this.arrangement === 'date'
        ? this.byDate(bands) ?? this.inGrids(bands)
        : this.inGrids(bands);

    let r = 1;
    for (let i = 0; i < n; i++)
      r = Math.max(r, Math.hypot(this.wx[i], this.wy[i], this.wz[i]));
    this.radius = r;
    // Far enough for a gentle perspective.
    this.dist = r * 2.6;
  }

  // The generation axis and a plate's two axes, as world coordinates. In
  // horizontal, a plate stands upright with u running up it, so a time
  // axis rises rather than running away from the viewer.
  private place(b: number, u: number, v: number): [number, number, number] {
    if (this.orientation === 'vertical') return [u, b, v];
    return this.time ? [b, u, v] : [b, v, u];
  }

  // Where generation `generation` of `count` sits, plates `gap` apart and
  // centred: generation 0 at the top (vertical) or the left (horizontal).
  private bandAt(generation: number, count: number, gap: number) {
    const mid = ((count - 1) * gap) / 2;
    return this.orientation === 'vertical'
      ? mid - generation * gap
      : generation * gap - mid;
  }

  private plate(
    generation: number,
    members: number[],
    b: number,
    hu: number,
    hv: number,
  ): Plate {
    return {
      generation,
      b,
      count: members.length,
      members,
      corners: [
        this.place(b, -hu, -hv),
        this.place(b, hu, -hv),
        this.place(b, hu, hv),
        this.place(b, -hu, hv),
      ],
      centre: this.place(b, 0, 0),
    };
  }

  private put(i: number, b: number, u: number, v: number) {
    const [x, y, z] = this.place(b, u, v);
    this.wx[i] = x;
    this.wy[i] = y;
    this.wz[i] = z;
  }

  // Each band a square-ish grid in its own order.
  private inGrids(bands: number[][]): Plate[] {
    const widest = Math.max(1, ...bands.map((b) => b.length));
    const gap = Math.max(60, Math.ceil(Math.sqrt(widest)) * SPACING * 0.45);
    return bands.map((band, generation) => {
      const cols = Math.max(1, Math.ceil(Math.sqrt(band.length)));
      const rows = Math.max(1, Math.ceil(band.length / cols));
      const b = this.bandAt(generation, bands.length, gap);
      band.forEach((i, k) =>
        this.put(
          i,
          b,
          ((k % cols) - (cols - 1) / 2) * SPACING,
          (Math.floor(k / cols) - (rows - 1) / 2) * SPACING,
        ),
      );
      return this.plate(
        generation,
        band,
        b,
        (cols * SPACING) / 2,
        (rows * SPACING) / 2,
      );
    });
  }

  // Every plate the same size, across a shared time axis: an orchid's
  // place along it is its registration year, and orchids of one year on
  // one plate fill a column (or a few, if one column would be too deep)
  // in the band's order. Orchids with no date (species, natural hybrids)
  // fill a block before the first year. Null if nothing has a date.
  private byDate(bands: number[][]): Plate[] | null {
    const years = this.g!.years;
    let first = Infinity;
    let last = -Infinity;
    for (const y of years) {
      if (y === null) continue;
      first = Math.min(first, y);
      last = Math.max(last, y);
    }
    if (first === Infinity) return null;
    const span = last - first + 1;

    // The most orchids one plate has in one year, and with no date.
    let busiest = 1;
    let undatedMost = 0;
    for (const band of bands) {
      const per = new Map<number, number>();
      let undated = 0;
      for (const i of band) {
        const y = years[i];
        if (y === null) undated++;
        else per.set(y, (per.get(y) ?? 0) + 1);
      }
      for (const c of Array.from(per.values())) busiest = Math.max(busiest, c);
      undatedMost = Math.max(undatedMost, undated);
    }
    // Columns per year so a plate comes out roughly square.
    const perYear = Math.max(1, Math.round(Math.sqrt(busiest / span)));
    const rows = Math.max(1, Math.ceil(busiest / perYear));
    const undated = undatedMost ? Math.ceil(undatedMost / rows) : 0;
    const start = undated ? undated + UNDATED_GAP : 0;
    const columns = start + span * perYear;
    this.time = { first, last, perYear, undated, columns, rows };

    const plateWidth = columns * SPACING;
    const gap = Math.max(60, Math.max(columns, rows) * SPACING * 0.18);
    const u = (col: number) => (col - (columns - 1) / 2) * SPACING;
    const v = (row: number) => (row - (rows - 1) / 2) * SPACING;

    return bands.map((band, generation) => {
      const b = this.bandAt(generation, bands.length, gap);
      const filled = new Map<number, number>();
      let noDate = 0;
      for (const i of band) {
        const y = years[i];
        if (y === null) {
          // Row by row across the undated block.
          const k = noDate++;
          this.put(i, b, u(k % undated), v(Math.floor(k / undated)));
        } else {
          const k = filled.get(y) ?? 0;
          filled.set(y, k + 1);
          const col = start + (y - first) * perYear + (k % perYear);
          this.put(i, b, u(col), v(Math.floor(k / perYear)));
        }
      }
      return this.plate(
        generation,
        band,
        b,
        plateWidth / 2,
        (rows * SPACING) / 2,
      );
    });
  }

  // The centre of `year`'s columns along a plate, in world units.
  private yearU(year: number) {
    const t = this.time!;
    const start = t.undated ? t.undated + UNDATED_GAP : 0;
    const col = start + (year - t.first) * t.perYear + (t.perYear - 1) / 2;
    return (col - (t.columns - 1) / 2) * SPACING;
  }

  // Year steps that keep tick labels apart: decades, or wider for long
  // spans.
  private yearStep() {
    const t = this.time!;
    const span = t.last - t.first;
    return span > 200 ? 50 : span > 100 ? 25 : 10;
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    this.request();
  }

  setLineage(lit: Lineage | null, focus: number) {
    this.lit = lit;
    this.focus = lit ? focus : -1;
    this.request();
  }

  get labelled() {
    return this.baseScale() * DOT >= MIN_NAMED_DOT;
  }

  // --- view ----------------------------------------------------------------

  private get focal() {
    return Math.min(this.w, this.h) || 600;
  }

  // Pixels per world unit at the tree's centre.
  private baseScale() {
    return (this.zoom * this.focal) / this.dist;
  }

  // Frames the whole tree as it's seen from the current angle.
  fit(animate = true) {
    if (!this.g || !this.w) return;
    const all = new Uint8Array(this.g.n).fill(1);
    const z = this.frameNodes(all, animate, 1.6);
    if (z) this.minZoom = z * 0.3;
  }

  zoomBy(factor: number) {
    this.zoomAt(this.w / 2, this.h / 2, factor, true);
  }

  // Frames the nodes flagged in `nodes` as they're seen now.
  frameNodes(nodes: Uint8Array, animate = true, maxFit = MAX_FIT) {
    if (!this.g || !this.w) return 0;
    this.project();
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const cx = this.w / 2 + this.panX;
    const cy = this.h / 2 + this.panY;
    for (let i = 0; i < nodes.length; i++) {
      if (!nodes[i] || this.sd[i] <= 0) continue;
      // Back to unzoomed screen units, centred.
      const ux = (this.sx[i] - cx) / this.zoom;
      const uy = (this.sy[i] - cy) / this.zoom;
      x0 = Math.min(x0, ux);
      x1 = Math.max(x1, ux);
      y0 = Math.min(y0, uy);
      y1 = Math.max(y1, uy);
    }
    if (x0 === Infinity) return 0;
    const pad = PADDING * 3;
    const z = Math.min(
      maxFit,
      (this.w - 2 * pad) / Math.max(1, x1 - x0),
      (this.h - 2 * pad) / Math.max(1, y1 - y0),
    );
    this.go(z, -((x0 + x1) / 2) * z, -((y0 + y1) / 2) * z, animate);
    return z;
  }

  // Turns the tree slowly until it's touched or turned off.
  setSpin(on: boolean) {
    this.spinning = on;
    this.cb.onSpin?.(on);
    cancelAnimationFrame(this.spinFrame);
    if (!on) {
      this.request();
      return;
    }
    let last = performance.now();
    const step = (now: number) => {
      this.yaw += Math.min(50, now - last) * 0.00025;
      last = now;
      this.touch();
      this.draw();
      this.spinFrame = requestAnimationFrame(step);
    };
    this.spinFrame = requestAnimationFrame(step);
  }

  get spin() {
    return this.spinning;
  }

  private go(zoom: number, panX: number, panY: number, animate: boolean) {
    cancelAnimationFrame(this.anim);
    if (
      !animate ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      this.zoom = zoom;
      this.panX = panX;
      this.panY = panY;
      this.request();
      return;
    }
    const from = { zoom: this.zoom, panX: this.panX, panY: this.panY };
    const start = performance.now();
    const step = (now: number) => {
      const t = ease(Math.min(1, (now - start) / 400));
      this.zoom = Math.exp(
        Math.log(from.zoom) + (Math.log(zoom) - Math.log(from.zoom)) * t,
      );
      this.panX = from.panX + (panX - from.panX) * t;
      this.panY = from.panY + (panY - from.panY) * t;
      this.touch();
      this.draw();
      if (t < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  private zoomAt(sx: number, sy: number, factor: number, animate = false) {
    const zoom = Math.min(MAX_ZOOM, Math.max(this.minZoom, this.zoom * factor));
    const f = zoom / this.zoom;
    // Keep the point under (sx, sy) in place.
    const cx = sx - this.w / 2;
    const cy = sy - this.h / 2;
    if (!animate) this.touch();
    this.go(zoom, cx - (cx - this.panX) * f, cy - (cy - this.panY) * f, animate);
  }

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
    if (first && this.g) this.fit(false);
    else this.draw();
  }

  // --- projection ----------------------------------------------------------

  private project() {
    const g = this.g;
    if (!g) return;
    const cyw = Math.cos(this.yaw);
    const syw = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const f = this.focal * this.zoom;
    const cx = this.w / 2 + this.panX;
    const cy = this.h / 2 + this.panY;
    const { wx, wy, wz, sx, sy, sd, ss, dist } = this;
    for (let i = 0; i < g.n; i++) {
      const x1 = wx[i] * cyw + wz[i] * syw;
      const z1 = -wx[i] * syw + wz[i] * cyw;
      const y2 = wy[i] * cp + z1 * sp;
      const d = dist + (z1 * cp - wy[i] * sp);
      sd[i] = d;
      const s = f / d;
      ss[i] = s;
      sx[i] = cx + x1 * s;
      sy[i] = cy - y2 * s;
    }
  }

  private projectPoint([x, y, z]: [number, number, number]) {
    const cyw = Math.cos(this.yaw);
    const syw = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const x1 = x * cyw + z * syw;
    const z1 = -x * syw + z * cyw;
    const y2 = y * cp + z1 * sp;
    const d = this.dist + (z1 * cp - y * sp);
    const s = (this.focal * this.zoom) / d;
    return {
      x: this.w / 2 + this.panX + x1 * s,
      y: this.h / 2 + this.panY - y2 * s,
      d,
    };
  }

  // --- input ---------------------------------------------------------------

  private local(e: PointerEvent | WheelEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onContextMenu = (e: Event) => e.preventDefault();

  private onPointerDown = (e: PointerEvent) => {
    const p = this.local(e);
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, p);
    cancelAnimationFrame(this.anim);
    if (this.spinning) this.setSpin(false);
    if (this.pointers.size === 1) {
      this.press = {
        ...p,
        dragged: false,
        pan: e.shiftKey || e.button === 1 || e.button === 2,
      };
    } else if (this.pointers.size === 2) {
      const [a, b] = Array.from(this.pointers.values());
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom };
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
      this.panX += (p.x - prev.x) / 2;
      this.panY += (p.y - prev.y) / 2;
      this.zoomAt(
        (a.x + b.x) / 2,
        (a.y + b.y) / 2,
        (this.pinch.zoom * d) / this.pinch.d / this.zoom,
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
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    if (this.press.pan || e.shiftKey) {
      this.panX += dx;
      this.panY += dy;
    } else {
      this.yaw += dx * 0.008;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + dy * 0.006));
    }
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
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.h : 1;
    const rate = e.ctrlKey ? 0.01 : 0.0015;
    this.setHover(-1);
    this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * unit * rate));
  };

  private setHover(i: number) {
    this.canvas.style.cursor = this.press?.dragged
      ? 'grabbing'
      : i >= 0
        ? 'pointer'
        : 'grab';
    if (i === this.hover) return;
    this.hover = i;
    this.request();
    if (i < 0) this.cb.onHover(null, 0, 0);
    else
      this.cb.onHover(
        i,
        this.sx[i],
        this.sy[i] - Math.max(3, (DOT / 2) * this.ss[i]),
      );
  }

  // The nearest node to the camera under a screen point, or -1.
  private pick(px: number, py: number) {
    const g = this.g;
    if (!g) return -1;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < g.n; i++) {
      if (this.sd[i] <= 0) continue;
      const r = Math.max(4, (DOT / 2) * this.ss[i] + 2);
      const dx = this.sx[i] - px;
      const dy = this.sy[i] - py;
      if (dx * dx + dy * dy <= r * r && this.sd[i] < bestD) {
        best = i;
        bestD = this.sd[i];
      }
    }
    return best;
  }

  // --- drawing -------------------------------------------------------------

  private touch() {
    this.interacting = true;
    clearTimeout(this.idle);
    this.idle = window.setTimeout(() => {
      this.interacting = false;
      this.request();
    }, IDLE_MS);
  }

  private request() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  draw() {
    const { ctx, g, dpr, theme, w, h } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!g || !w || !h) return;
    this.project();
    const { sx, sy, sd, ss } = this;
    const lit = this.lit;

    // Links, a sample of them while moving.
    const stride =
      this.interacting && g.m > MOVING_EDGES
        ? Math.ceil(g.m / MOVING_EDGES)
        : 1;
    const off = (i: number) =>
      sd[i] <= 0 || sx[i] < 0 || sx[i] > w || sy[i] < 0 || sy[i] > h;
    let drawn = 0;
    const edgePath = (pick: (e: number) => boolean, step: number) => {
      const path = new Path2D();
      for (let e = 0; e < g.m; e += step) {
        if (!pick(e)) continue;
        const a = g.edgeParent[e];
        const b = g.edgeChild[e];
        if (off(a) && off(b)) continue;
        if (sd[a] <= 0 || sd[b] <= 0) continue;
        path.moveTo(sx[a], sy[a]);
        path.lineTo(sx[b], sy[b]);
        drawn++;
      }
      return path;
    };
    const base = edgePath(lit ? (e) => !lit.edges[e] : () => true, stride);
    ctx.lineWidth = 1;
    // Opaque, mixed ahead: see mixColor.
    ctx.strokeStyle = mixColor(
      theme.fg,
      theme.bg,
      EDGE_ALPHA *
        Math.max(
          MIN_EDGE_ALPHA,
          Math.min(1, Math.sqrt((CROWD / Math.max(1, drawn)) * stride)),
        ) *
        (lit ? 0.4 : 1),
    );
    ctx.stroke(base);

    // Plates far to near, each veiling what's behind it, with its dots.
    const order = this.plates
      .map((p) => ({ p, d: this.projectPoint(p.centre).d }))
      .sort((a, b) => b.d - a.d);
    const named: number[] = [];
    for (const { p } of order) {
      const c = p.corners.map((q) => this.projectPoint(q));
      if (c.some((q) => q.d <= 0)) continue;
      ctx.beginPath();
      c.forEach((q, k) => (k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.fillStyle = theme.bg;
      ctx.globalAlpha = 0.55;
      ctx.fill();
      ctx.fillStyle = theme.fg;
      ctx.globalAlpha = 0.035;
      ctx.fill();
      ctx.globalAlpha = 0.25;
      ctx.lineWidth = 1;
      ctx.strokeStyle = theme.fg;
      ctx.stroke();
      if (this.time) this.yearLines(p);
      ctx.globalAlpha = 1;
      this.dots(p.members, lit, named);
    }

    // The lineage over everything.
    if (lit) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = SEED_COLOR;
      ctx.stroke(edgePath((e) => !!lit.edges[e] && !!g.edgeSeed[e], 1));
      ctx.strokeStyle = POLLEN_COLOR;
      ctx.stroke(edgePath((e) => !!lit.edges[e] && !g.edgeSeed[e], 1));
      const members: number[] = [];
      for (let i = 0; i < g.n; i++) if (lit.nodes[i]) members.push(i);
      this.dots(members, null, null);
    }

    this.ring(this.hover, 1.5);
    this.ring(this.focus, 3);
    this.names(named);
    this.plateNames(order.map((o) => o.p));
    if (this.time) this.yearTicks();
  }

  // Faint lines across a plate at each step of years, so a year lines up
  // from plate to plate.
  private yearLines(p: Plate) {
    const t = this.time!;
    const { ctx } = this;
    const hv = (t.rows * SPACING) / 2;
    const step = this.yearStep();
    ctx.globalAlpha = 0.12;
    ctx.beginPath();
    for (let y = Math.ceil(t.first / step) * step; y <= t.last; y += step) {
      const u = this.yearU(y);
      const a = this.projectPoint(this.place(p.b, u, -hv));
      const c = this.projectPoint(this.place(p.b, u, hv));
      if (a.d <= 0 || c.d <= 0) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(c.x, c.y);
    }
    ctx.stroke();
  }

  // Years along the front edge of the last plate (the latest generation),
  // and "No date" by the undated block.
  private yearTicks() {
    const t = this.time!;
    const p = this.plates[this.plates.length - 1];
    if (!p) return;
    const { ctx, w, h } = this;
    const hv = (t.rows * SPACING) / 2;
    // The edge nearer the camera, and a point a little beyond it.
    const near = [hv, -hv]
      .map((v) => ({ v, d: this.projectPoint(this.place(p.b, 0, v)).d }))
      .sort((a, b) => a.d - b.d)[0].v;
    const out = near + Math.sign(near) * SPACING * 2.5;

    ctx.font = `12px ${this.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    const taken: number[][] = [];
    const label = (text: string, u: number, tick: boolean) => {
      const a = this.projectPoint(this.place(p.b, u, near));
      const c = this.projectPoint(this.place(p.b, u, out));
      if (a.d <= 0 || c.d <= 0) return;
      if (c.x < 0 || c.x > w || c.y < 0 || c.y > h) return;
      const tw = ctx.measureText(text).width / 2 + 3;
      if (taken.some(([x, y]) => Math.abs(x - c.x) < tw + 18 && Math.abs(y - c.y) < 14))
        return;
      if (
        this.nameBoxes.some(
          (b) => b.x0 < c.x + tw && c.x - tw < b.x1 && b.y0 < c.y + 8 && c.y - 8 < b.y1,
        )
      )
        return;
      taken.push([c.x, c.y]);
      if (tick) {
        ctx.globalAlpha = 0.4;
        ctx.strokeStyle = this.theme.fg;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(a.x + (c.x - a.x) * 0.45, a.y + (c.y - a.y) * 0.45);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3;
      }
      ctx.strokeStyle = this.theme.bg;
      ctx.fillStyle = this.theme.fg;
      ctx.strokeText(text, c.x, c.y);
      ctx.fillText(text, c.x, c.y);
    };
    if (t.undated)
      label('No date', ((t.undated - 1) / 2 - (t.columns - 1) / 2) * SPACING, false);
    const step = this.yearStep();
    for (let y = Math.ceil(t.first / step) * step; y <= t.last; y += step)
      label(String(y), this.yearU(y), true);
  }

  // Dots, one path per kind; those outside the lineage faded. Big enough
  // dots are added to `named`.
  private dots(members: number[], lit: Lineage | null, named: number[] | null) {
    const { ctx, sx, sy, sd, ss, w, h } = this;
    const g = this.g!;
    KINDS.forEach((kind, ki) => {
      const path = new Path2D();
      let any = false;
      for (const i of members) {
        if (g.kinds[i] !== ki || sd[i] <= 0) continue;
        const r = (DOT / 2) * ss[i];
        if (sx[i] < -r || sx[i] > w + r || sy[i] < -r || sy[i] > h + r)
          continue;
        any = true;
        if (r >= 1.5) {
          path.moveTo(sx[i] + r, sy[i]);
          path.arc(sx[i], sy[i], r, 0, 2 * Math.PI);
        } else {
          const q = Math.max(0.75, r);
          path.rect(sx[i] - q, sy[i] - q, 2 * q, 2 * q);
        }
        if (named && 2 * r >= MIN_NAMED_DOT && named.length < MAX_NAMES)
          named.push(i);
      }
      if (!any) return;
      ctx.fillStyle = lit
        ? mixColor(KIND_COLORS[kind], this.theme.bg, FADED)
        : KIND_COLORS[kind];
      ctx.fill(path);
    });
  }

  private ring(i: number, width: number) {
    if (i < 0 || this.sd[i] <= 0) return;
    const { ctx } = this;
    ctx.lineWidth = width;
    ctx.strokeStyle = this.theme.fg;
    ctx.beginPath();
    ctx.arc(
      this.sx[i],
      this.sy[i],
      Math.max(3, (DOT / 2) * this.ss[i]) + width / 2,
      0,
      2 * Math.PI,
    );
    ctx.stroke();
  }

  // Names beside big dots, or beside a small lineage's dots.
  private names(named: number[]) {
    const g = this.g!;
    const lit = this.lit;
    let list = named;
    if (lit) {
      const members: number[] = [];
      for (let i = 0; i < g.n && members.length <= MAX_LINEAGE_NAMES; i++)
        if (lit.nodes[i]) members.push(i);
      list =
        members.length <= MAX_LINEAGE_NAMES
          ? members
          : named.filter((i) => lit.nodes[i]);
    }
    if (!list.length) return;
    const { ctx, sx, sy, ss, sd } = this;
    // Nearest first, and none drawn over another.
    list = [...list].sort((a, b) => sd[a] - sd[b]);
    const taken: number[] = [];
    const free = (x0: number, y0: number, x1: number, y1: number) => {
      for (let t = 0; t < taken.length; t += 4)
        if (
          taken[t] < x1 &&
          x0 < taken[t + 2] &&
          taken[t + 1] < y1 &&
          y0 < taken[t + 3]
        )
          return false;
      taken.push(x0, y0, x1, y1);
      return true;
    };
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = this.theme.bg;
    ctx.fillStyle = this.theme.fg;
    for (const italic of [false, true]) {
      ctx.font = `${italic ? 'italic ' : ''}11px ${this.fontFamily}`;
      for (const i of list) {
        if ((g.kinds[i] <= 1) !== italic || this.sd[i] <= 0) continue;
        const text = fitText(ctx, g.epithets[i], 140);
        const x = sx[i] + Math.max(3, (DOT / 2) * ss[i]) + 4;
        const tw = ctx.measureText(text).width;
        if (!free(x, sy[i] - 7, x + tw, sy[i] + 7)) continue;
        ctx.strokeText(text, x, sy[i]);
        ctx.fillText(text, x, sy[i]);
      }
    }
  }

  // Each plate's name by its leftmost corner.
  private plateNames(plates: Plate[]) {
    const { ctx, w, h } = this;
    ctx.font = `500 13px ${this.fontFamily}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = this.theme.bg;
    ctx.fillStyle = this.theme.fg;
    const taken = this.nameBoxes;
    taken.length = 0;
    for (const p of [...plates].reverse()) {
      const c = p.corners.map((q) => this.projectPoint(q));
      if (c.some((q) => q.d <= 0)) continue;
      const left = c.reduce((a, b) => (b.x < a.x ? b : a));
      const text = p.generation
        ? `${ordinal(p.generation)} gen. · ${fmt.format(p.count)}`
        : `Species · ${fmt.format(p.count)}`;
      const tw = ctx.measureText(text).width;
      let x = left.x - 8;
      if (x - tw < 8) x = tw + 8;
      const y = Math.min(h - 10, Math.max(10, left.y));
      if (x > w) continue;
      // Skip names that would land on one already drawn.
      // A little room on each side, so neighbours don't touch.
      const box = { x0: x - tw - 6, x1: x + 6, y0: y - 9, y1: y + 9 };
      if (
        taken.some(
          (t) => t.x0 < box.x1 && box.x0 < t.x1 && t.y0 < box.y1 && box.y0 < t.y1,
        )
      )
        continue;
      taken.push(box);
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    }
  }
}

const fmt = new Intl.NumberFormat('en-US');
const ordinal = (n: number) =>
  `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
