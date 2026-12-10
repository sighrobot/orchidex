import { groupsOf } from './colorBy';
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
} from './draw';

// The genus tree in perspective: plates of dots (a generation each, or a
// stratum of years; see Arrangement), the plates stacked top to bottom
// (vertical) or front to back along the width (horizontal), the links
// running between them. Drawn on a plain 2D canvas: nodes are projected
// each frame, plates painted far to near so nearer ones tint what's
// behind, every dot over them, and a large tree draws a sample of its
// links while it moves, all of them once still.
//
// Drag across the stack to spin it on its axis and along it to ride up and
// down it; cmd- or ctrl-drag, or two fingers together, to tilt it; wheel or
// pinch to zoom.

type Callbacks = {
  onSelect: (i: number | null) => void;
  onHover: (i: number | null, x: number, y: number) => void;
};

// Orchids sit on a honeycomb: SPACING between neighbouring cells' centres,
// in world units. A cell is a hexagon, pointed at 30° and every 60° on,
// and DOT across its points, a little short of touching its neighbours.
const SPACING = 10;
const DOT = ((2 * SPACING) / Math.sqrt(3)) * 0.9;
const PADDING = 24;
const CLICK_SLOP = 4;
const IDLE_MS = 150;
// While moving, at most this many links are drawn.
const MOVING_EDGES = 8000;
// While moving, dots narrower than this are drawn square.
const MOVING_ROUND_PX = 4;
const CROWD = 4000;
const MIN_EDGE_ALPHA = 0.1;
// Names show beside dots this many pixels wide or more.
const MIN_NAMED_DOT = 16;
// Dots this wide on screen read as dots; see frameNodes.
const READABLE_DOT_PX = 6;
const MAX_NAMES = 600;
// The lineage is named when it's no bigger than this.
const MAX_LINEAGE_NAMES = 80;
const MAX_ZOOM = 40;
// Dots stop growing past this zoom, so at the closest they're half the
// size; the room between them keeps growing.
const MAX_DOT_ZOOM = MAX_ZOOM / 2;
const MAX_FIT = 12;

const VIEWS: Record<Orientation, { yaw: number; pitch: number }> = {
  // Straight at the side of the stack, so the plate level with the eye is
  // seen edge on; turning about the stack's own axis only.
  vertical: { yaw: 0.6, pitch: 0 },
  horizontal: { yaw: 0, pitch: 0.28 },
};
const MORPH_MS = 900;
// A new lineage or highlight fades in over the last.
const FADE_MS = 280;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// How orchids are placed: by generation, each a plate, in rings by the
// year they were registered, like the rings of a tree; or in strata of a
// few years each, down the stack, each stratum a disc with a ring for each
// generation. With no dates at all, by generation, each spiralled out.
// Every arrangement sits on a honeycomb, each orchid a hexagonal cell.
export type Arrangement = 'date' | 'strata';

// Where orchids sit round their rings: by the band's order, so parents
// and children face the same way; by date, a ring going round once in
// its years; or in a slice for each registrant, originator, genus or
// kind, as big as its share of the tree, by date within it.
export type Around =
  | 'lineage'
  | 'date'
  | 'registrant'
  | 'originator'
  | 'genus'
  | 'kind';

// Strata are this many years thick: the fewest that makes no more than
// MAX_STRATA of them.
const STRATA_YEARS = [1, 2, 5, 10, 20, 25, 50, 100];
const MAX_STRATA = 16;
// A generation's ring is drawn from when it has this many pixels of room.
const GEN_FADE = [6, 24];

// Lineage links over the rest: see-through enough to show what's behind.
const LIT_EDGE_ALPHA = 0.6;
// A plate's fill: enough to see it as a surface, not to hide much.
const PLATE_ALPHA = 0.3;

// A darker ring every this many years; a faint one every year between.
const MAJOR = 5;
// Rings fade in as you come closer: a year's ring from when it has the
// first number of pixels of room to the next to when it has the second,
// a five-year ring likewise from the next five-year ring.
const MINOR_FADE = [7, 18];
const MAJOR_FADE = [10, 36];
const MINOR_ALPHA = 0.07;
// Ring labels: a year's or a generation's, small, along its ring, about
// every LABEL_EVERY pixels round it, wherever the rings either side are
// LABEL_ROOM pixels apart or more.
const LABEL_EVERY = 360;
const LABEL_ROOM = 22;
const LABEL_ALPHA = 0.6;
// Plates seen more edge on than this (narrowest across over widest) go
// unlabelled: their rings bunch up.
const LABEL_OPEN = 0.2;
const MAJOR_ALPHA = 0.17;
// An empty year still widens the rings by this much of a ring, so time
// keeps going: every few empty years, a ring left empty.
const EMPTY_YEAR = 0.3;
// A cell seen flatter than this (its area over face on) leans towards a
// hexagon facing the screen, so it never thins to a line.
const HEX_OPEN = 0.35;

// The honeycomb. Ring k round the middle cell holds 6k cells on a hexagon
// with corners k cells out at 0°, 60° and so on: cell j of it, counting
// anticlockwise from 0°.
const SIXTHS = Array.from({ length: 6 }, (_, c) => [
  Math.cos((c * Math.PI) / 3),
  Math.sin((c * Math.PI) / 3),
]);
function hexCell(k: number, j: number): [number, number] {
  if (k <= 0) return [0, 0];
  const side = Math.floor(j / k) % 6;
  const t = (j % k) / k;
  const a = SIXTHS[side];
  const b = SIXTHS[(side + 1) % 6];
  return [
    k * SPACING * (a[0] + (b[0] - a[0]) * t),
    k * SPACING * (a[1] + (b[1] - a[1]) * t),
  ];
}
// Cells in the middle one and the rings round it out to ring k.
const cellsTo = (k: number) => 1 + 3 * k * (k + 1);
// The fewest rings round the middle that hold `count` cells.
function ringsFor(count: number) {
  let k = 0;
  while (cellsTo(k) < count) k++;
  return k;
}
// Rings of cells filled an orchid at a time: each to the ring with the
// most room left, so every ring goes all the way round; on it, the first
// free cell from `f` (0 to 1) of the way round.
function ringFiller(rings: { k: number; cap: number }[]) {
  const fill = rings.map(() => 0);
  const taken = rings.map(({ cap }) => new Uint8Array(cap));
  return (f: number): [number, number] => {
    let pick = 0;
    for (let j = 1; j < rings.length; j++)
      if (
        fill[j] < rings[j].cap &&
        (fill[pick] >= rings[pick].cap ||
          fill[j] / rings[j].cap < fill[pick] / rings[pick].cap)
      )
        pick = j;
    const { k, cap } = rings[pick];
    fill[pick]++;
    const free = taken[pick];
    let slot = Number.isFinite(f)
      ? ((Math.round(f * cap) % cap) + cap) % cap
      : 0;
    for (let n = 0; free[slot] && n < cap; n++) slot = (slot + 1) % cap;
    free[slot] = 1;
    return hexCell(k, slot);
  };
}
// Ring 0 (the middle cell) out to ring k, as rings to fill.
const coreRings = (k: number) =>
  Array.from({ length: k + 1 }, (_, r) => ({ k: r, cap: Math.max(1, 6 * r) }));

// The c-th cell spiralling out from the middle.
function spiralCell(c: number): [number, number] {
  if (c <= 0) return [0, 0];
  const k = ringsFor(c + 1);
  return hexCell(k, c - cellsTo(k - 1));
}
// How far out (u, v) is, measured as the corner distance of the honeycomb
// hexagon through it: ring k's cells are k cells out.
function hexNorm(u: number, v: number) {
  const c = Math.sqrt(3) / 2;
  return (
    Math.max(Math.abs(u * c + v / 2), Math.abs(v), Math.abs(u * c - v / 2)) / c
  );
}

type TimeRings = {
  first: number;
  last: number;
  // Radius of the undated core, and where each year's ring starts (one
  // more entry for the outer edge), the same on every plate.
  core: number;
  starts: Float64Array;
  outer: number;
};

// Strata's generation rings: the species core's radius, and where each
// later generation's ring starts (one more entry for the outer edge),
// the same on every stratum.
type GenRings = {
  core: number;
  starts: Float64Array;
  outer: number;
};

// A ring's label: its radius, and the room either side, in world units.
type RingLabel = { text: string; r: number; room: number; major?: boolean };

type Plate = {
  generation: number;
  // Its name, if not its generation's, before its count.
  label?: string;
  // Dots only, with no plate drawn under them.
  bare?: boolean;
  // The outline its name sits by, if not its own: a bare plate's name
  // lines up with the other plates'.
  rim?: [number, number, number][];
  // Where the plate sits on the generation axis.
  b: number;
  count: number;
  members: number[];
  // Corners, in world units.
  corners: [number, number, number][];
  centre: [number, number, number];
  // Which of its rings have orchids on them: by year from the first, or
  // by generation. Only those are drawn.
  rings?: Uint8Array;
  // How far out its rings with orchids, or its orchids, reach.
  radius?: number;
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
  // While a new lineage fades in: the last one, and when it started; and
  // the canvas the new one is drawn on to be laid over the last.
  private fade: { lit: Lineage | null; focus: number; start: number } | null =
    null;
  private ghost: HTMLCanvasElement | null = null;
  private colors: { groupOf: Uint8Array; palette: string[] } | null = null;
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
  private around: Around = 'date';
  // In a slice for a group: each orchid's place round, 0 to 1.
  private slice: Float64Array | null = null;
  private time: TimeRings | null = null;
  private gens: GenRings | null = null;
  // Where this frame's plate names went, for the year labels to avoid.
  private nameBoxes: { y0: number; y1: number; x0: number; x1: number }[] = [];
  private radius = 1;
  // Dot size, in world units.
  private dot = DOT;
  // A cell's corners on screen, per pixel of its size; see hexCorners.
  private hexX = new Float32Array(6);
  private hexY = new Float32Array(6);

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
  // Between arrangements: the bands laid out, and while orchids move from
  // one to the other, how far along they are and the plates being left.
  private bands: number[][] = [];
  private morph: { t: number; plates: Plate[] } | null = null;
  private morphAnim = 0;
  // The eye's place along the stack, in world units: dragging along the
  // stack moves it, so each plate in turn is seen edge on mid-canvas.
  private ride = 0;
  // How far the plates reach along the stack each way.
  private reach = 0;
  private baseDist = 1;
  private interacting = false;
  private idle = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private press: {
    x: number;
    y: number;
    dragged: boolean;
    // Turning rather than moving: cmd or ctrl held at the press.
    turn: boolean;
  } | null = null;
  private pinch: { d: number; zoom: number } | null = null;
  private resizeObserver: ResizeObserver;

  constructor(
    canvas: HTMLCanvasElement,
    cb: Callbacks,
    arrangement: Arrangement = 'date',
    around: Around = 'date',
  ) {
    this.arrangement = arrangement;
    this.around = around;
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
    cancelAnimationFrame(this.morphAnim);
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
    cancelAnimationFrame(this.morphAnim);
    this.morph = null;
    this.g = g;
    this.bands = bands;
    this.orientation = orientation;
    this.layOut(bands);
    const view = this.sideView();
    this.yaw = view.yaw;
    this.pitch = view.pitch;
    this.reframe();
  }

  // Swaps the axes: generations down the stack and years outward, or years
  // down it and generations outward. Each orchid keeps about the same
  // angle in both, so it slides along the stack and in or out to its new
  // place while the plates and rings it leaves fade into the new ones.
  setArrangement(arrangement: Arrangement, animate = true) {
    if (arrangement === this.arrangement) return;
    this.arrangement = arrangement;
    this.moveTo(animate);
  }

  // Moves each orchid round its rings to its place by `around`.
  setAround(around: Around, animate = true) {
    if (around === this.around) return;
    this.around = around;
    this.moveTo(animate);
  }

  // Lays out again, every orchid moving to its new place.
  private moveTo(animate: boolean) {
    if (!this.g) return;
    cancelAnimationFrame(this.morphAnim);
    const from = {
      x: this.wx,
      y: this.wy,
      z: this.wz,
      plates: this.morph?.plates ?? this.plates,
      baseDist: this.baseDist,
      dist: this.dist,
      dot: this.dot,
      ride: this.ride,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
    };
    this.layOut(this.bands);
    // Where the camera ends up, from where it's seen now.
    this.reframe();
    if (
      !animate ||
      !this.w ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      this.morph = null;
      this.request();
      return;
    }
    const to = {
      x: this.wx.slice(),
      y: this.wy.slice(),
      z: this.wz.slice(),
      baseDist: this.baseDist,
      dist: this.dist,
      dot: this.dot,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
    };
    const n = this.g.n;
    const start = performance.now();
    const loglerp = (a: number, b: number, t: number) =>
      Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * t);
    const step = (now: number) => {
      const t = ease(Math.min(1, (now - start) / MORPH_MS));
      for (let i = 0; i < n; i++) {
        this.wx[i] = from.x[i] + (to.x[i] - from.x[i]) * t;
        this.wy[i] = from.y[i] + (to.y[i] - from.y[i]) * t;
        this.wz[i] = from.z[i] + (to.z[i] - from.z[i]) * t;
      }
      this.baseDist = loglerp(from.baseDist, to.baseDist, t);
      this.dist = loglerp(from.dist, to.dist, t);
      this.dot = loglerp(from.dot, to.dot, t);
      this.zoom = loglerp(from.zoom, to.zoom, t);
      this.panX = from.panX + (to.panX - from.panX) * t;
      this.panY = from.panY + (to.panY - from.panY) * t;
      this.ride = from.ride * (1 - t);
      this.morph = t < 1 ? { t, plates: from.plates } : null;
      this.touch();
      this.draw();
      if (t < 1) this.morphAnim = requestAnimationFrame(step);
    };
    this.morphAnim = requestAnimationFrame(step);
  }

  // Plates along the stack, the whole centred on the origin: by the
  // arrangement, or, if nothing has a date, a square grid per generation.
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

    const extent = () => {
      let r = 1;
      for (let i = 0; i < n; i++)
        r = Math.max(r, Math.hypot(this.wx[i], this.wy[i], this.wz[i]));
      return r;
    };

    // Every arrangement on the same honeycomb, so cells are one size.
    this.dot = DOT;
    this.time = null;
    this.gens = null;
    this.slice = this.slices();
    this.plates =
      this.arrangement === 'date'
        ? (this.byDate(bands) ?? this.inGrids(bands))
        : (this.byStrata(bands) ?? this.inGrids(bands));

    this.markRings(bands);
    const r = extent();
    this.radius = r;
    this.sizePlates();
    // Plates, and orchids between them, as far as either goes.
    const along = this.orientation === 'vertical' ? this.wy : this.wx;
    let reach = Math.max(0, ...this.plates.map((p) => Math.abs(p.b)));
    for (let i = 0; i < n; i++) reach = Math.max(reach, Math.abs(along[i]));
    this.reach = reach;
    this.ride = 0;
    // Far enough for a gentle perspective.
    this.baseDist = r * 2.6;
    this.dist = this.baseDist;
  }

  // By a group, each orchid's place round: the groups in their order
  // (none last), each a slice as big as its share of the tree, by date
  // within it. Null when not by a group.
  private slices(): Float64Array | null {
    const by = this.around;
    if (by === 'date' || by === 'lineage') return null;
    const g = this.g!;
    const { of, order } = groupsOf(g, by);
    const rank = new Map(order.map((c, k) => [c, k]));
    const r = (i: number) => rank.get(of[i]) ?? order.length;
    const w = (i: number) => (Number.isNaN(g.when[i]) ? Infinity : g.when[i]);
    const out = new Float64Array(g.n);
    Array.from({ length: g.n }, (_, i) => i)
      .sort((a, b) => r(a) - r(b) || w(a) - w(b) || a - b)
      .forEach((i, k) => (out[i] = (k + 0.5) / g.n));
    return out;
  }

  // Each orchid's place round its ring, 0 to 1, in its band (`band`, with
  // `k` its place in it): by `around`, or by date from `from`, `years`
  // years round.
  private roundOf(
    i: number,
    k: number,
    band: number[],
    from: number,
    years: number,
  ) {
    if (this.slice) return this.slice[i];
    if (this.around === 'lineage' || Number.isNaN(this.g!.when[i]))
      return k / Math.max(1, band.length);
    return (this.g!.when[i] - from) / years;
  }

  // Each plate's rings with orchids on them, and how far out they reach.
  private markRings(bands: number[][]) {
    const g = this.g!;
    const t = this.time;
    const size = t ? t.last - t.first + 1 : this.gens ? bands.length : 0;
    if (!size) return;
    const gen = new Int32Array(g.n);
    if (!t) bands.forEach((band, k) => band.forEach((i) => (gen[i] = k)));
    // Where each ring ends, from a plate's centre.
    const end = (k: number) =>
      t
        ? k + 1 >= size
          ? t.outer
          : t.starts[k + 1]
        : k + 1 >= size
          ? this.gens!.outer
          : this.gens!.starts[k + 1];
    const vertical = this.orientation === 'vertical';
    const us = vertical ? this.wx : this.wz;
    const vs = vertical ? this.wz : this.wy;
    for (const p of this.plates) {
      const rings = new Uint8Array(size);
      let radius = t ? t.core : 0;
      for (const i of p.members) {
        const k = t
          ? g.years[i] === null
            ? -1
            : g.years[i]! - t.first
          : gen[i];
        if (k >= 0) {
          rings[k] = 1;
          radius = Math.max(radius, end(k));
        }
        radius = Math.max(radius, hexNorm(us[i], vs[i]));
      }
      p.rings = rings;
      p.radius = radius;
    }
  }

  // Each plate's outline: out to its outermost ring with orchids, with
  // room for the cells' points; its name by the biggest's, so the names
  // line up.
  private sizePlates() {
    const margin = SPACING / 2;
    const sized = this.plates.filter((p) => p.radius !== undefined);
    if (!sized.length) return;
    const biggest = Math.max(...sized.map((p) => p.radius!)) + margin;
    for (const p of sized) {
      if (!p.bare) p.corners = this.hexagon(p.b, p.radius! + margin);
      p.rim = this.hexagon(p.b, biggest);
    }
  }

  // The generation axis and a plate's two axes, as world coordinates. In
  // horizontal, a plate stands upright.
  private place(b: number, u: number, v: number): [number, number, number] {
    if (this.orientation === 'vertical') return [u, b, v];
    return [b, v, u];
  }

  // Where generation `generation` of `count` sits, plates `gap` apart and
  // centred: generation 0 at the top (vertical) or the left (horizontal).
  private bandAt(generation: number, count: number, gap: number) {
    const mid = ((count - 1) * gap) / 2;
    return this.orientation === 'vertical'
      ? mid - generation * gap
      : generation * gap - mid;
  }

  private put(i: number, b: number, u: number, v: number) {
    const [x, y, z] = this.place(b, u, v);
    this.wx[i] = x;
    this.wy[i] = y;
    this.wz[i] = z;
  }

  // Each band spiralling out from the middle of the honeycomb in its own
  // order, plates a fixed gap apart: for a tree with no dates.
  private inGrids(bands: number[][]): Plate[] {
    const widest = Math.max(1, ...bands.map((b) => b.length));
    const gap = Math.max(60, (ringsFor(widest) + 1) * SPACING * 0.9);
    return bands.map((band, generation) => {
      const b = this.bandAt(generation, bands.length, gap);
      band.forEach((i, c) => this.put(i, b, ...spiralCell(c)));
      return this.disc(
        generation,
        band,
        b,
        (ringsFor(band.length) + 1) * SPACING,
      );
    });
  }

  // Each plate a honeycomb cut like a tree trunk: orchids with no date
  // (species, natural hybrids) spiralled in the middle, then hexagonal
  // rings of cells for each year out to the newest. A year has as many
  // rings as its busiest plate needs, and the same on every plate, so a
  // year lines up through the stack. Around a ring, orchids sit by
  // `around`. Null if nothing has a date.
  private byDate(bands: number[][]): Plate[] | null {
    const { years, when } = this.g!;
    let first = Infinity;
    let last = -Infinity;
    for (const y of years) {
      if (y === null) continue;
      first = Math.min(first, y);
      last = Math.max(last, y);
    }
    if (first === Infinity) return null;
    const span = last - first + 1;

    // Orchids in each year, and with no date, over every plate: a year's
    // rings hold all of them, so seen from straight above, with the plates
    // on top of each other, no two orchids share a cell.
    const most = new Int32Array(span);
    let undatedMost = 0;
    for (const band of bands)
      for (const i of band) {
        const y = years[i];
        if (y === null) undatedMost++;
        else most[y - first]++;
      }

    // Each year's rings of cells: which ring out, and how many it holds.
    // A ring's outline runs half a cell inside it.
    const edgeOf = (k: number) => (k - 0.5) * SPACING;
    const coreK = ringsFor(undatedMost);
    let k = undatedMost ? coreK + 1 : 1;
    const core = edgeOf(k);
    const starts = new Float64Array(span + 1);
    const rings: { k: number; cap: number }[][] = [];
    let empty = 0;
    for (let t = 0; t < span; t++) {
      if (!most[t]) {
        empty += EMPTY_YEAR;
        if (empty >= 1) {
          empty--;
          k++;
        }
      }
      starts[t] = edgeOf(k);
      const yr: { k: number; cap: number }[] = [];
      for (let placed = 0; placed < most[t]; k++) {
        yr.push({ k, cap: 6 * k });
        placed += 6 * k;
      }
      rings.push(yr);
    }
    const outer = edgeOf(k);
    starts[span] = outer;
    this.time = { first, last, core, starts, outer };

    const edge = outer + SPACING / 2;
    // Plates far enough apart to see between them, the stack no taller
    // than about one and a half discs across.
    const gap = Math.max(
      60,
      Math.min(0.42, 1.5 / Math.max(1, bands.length - 1)) * edge * 2,
    );
    // Cells taken so far, over all plates: in the core, and on each ring.
    // By a group, the core too goes round by slice; otherwise it spirals
    // out in the band's order.
    let cored = 0;
    const coreFill = this.slice ? ringFiller(coreRings(coreK)) : null;
    const fills = rings.map((yr) => ringFiller(yr));

    return bands.map((band, generation) => {
      const b = this.bandAt(generation, bands.length, gap);
      const place = new Map(band.map((i, k) => [i, k]));
      const round = (i: number) =>
        this.roundOf(i, place.get(i)!, band, years[i] ?? 0, 1);
      const byYear: number[][] = Array.from({ length: span }, () => []);
      const undated: number[] = [];
      for (const i of band) {
        const y = years[i];
        if (y === null) undated.push(i);
        else byYear[y - first].push(i);
      }
      if (coreFill) {
        undated.sort((a, b) => round(a) - round(b));
        for (const i of undated) this.put(i, b, ...coreFill(round(i)));
      } else for (const i of undated) this.put(i, b, ...spiralCell(cored++));
      // In order round, so a cell taken pushes the next on round.
      byYear.forEach((members, t) => {
        members.sort((a, b) => round(a) - round(b));
        for (const i of members) this.put(i, b, ...fills[t](round(i)));
      });
      // The first plate, mostly undated species in the core, needs no
      // plate drawn under it; its name sits by the core.
      return generation === 0
        ? {
            ...this.disc(generation, band, b, core),
            bare: true,
            rim: this.hexagon(b, edge),
          }
        : this.disc(generation, band, b, edge);
    });
  }

  // Time down the stack in strata a few years thick, oldest at the top
  // (vertical) or the left (horizontal), each orchid at its own year within
  // its stratum; orchids with no date (species, natural hybrids) make a
  // stratum before the first. Each stratum a disc whose rings are the
  // generations: species in the middle, each later generation a ring
  // further out, as wide as the generation is big, so seen from straight
  // above no two orchids share a place. Around a ring, orchids sit by
  // `around`, by date going round once in the stratum's years. Null if
  // nothing has a date.
  private byStrata(bands: number[][]): Plate[] | null {
    const { years, when } = this.g!;
    let first = Infinity;
    let last = -Infinity;
    for (const y of years) {
      if (y === null) continue;
      first = Math.min(first, y);
      last = Math.max(last, y);
    }
    if (first === Infinity) return null;
    const size =
      STRATA_YEARS.find(
        (s) => Math.floor(last / s) - Math.floor(first / s) + 1 <= MAX_STRATA,
      ) ?? STRATA_YEARS[STRATA_YEARS.length - 1];
    const start = Math.floor(first / size) * size;
    const end = (Math.floor(last / size) + 1) * size;

    // Each generation's rings of cells: which ring out, and how many each
    // holds. A ring's outline runs half a cell inside it.
    const edgeOf = (k: number) => (k - 0.5) * SPACING;
    let ring = bands[0]?.length ? ringsFor(bands[0].length) + 1 : 1;
    const core = edgeOf(ring);
    const starts = new Float64Array(bands.length + 1);
    const rings: { k: number; cap: number }[][] = [[]];
    starts[0] = 0;
    for (let k = 1; k < bands.length; k++) {
      starts[k] = edgeOf(ring);
      const gr: { k: number; cap: number }[] = [];
      for (let placed = 0; placed < bands[k].length; ring++) {
        gr.push({ k: ring, cap: 6 * ring });
        placed += 6 * ring;
      }
      rings.push(gr);
    }
    const outer = edgeOf(ring);
    starts[bands.length] = outer;
    this.gens = { core, starts, outer };
    const edge = outer + SPACING / 2;

    // Along the stack: a stratum's worth of room for the undated, then a
    // step a year, the stack about one and a half discs tall.
    let hasUndated = false;
    for (const band of bands)
      for (const i of band) if (years[i] === null) hasUndated = true;
    const offset = hasUndated ? size : 0;
    const steps = end - start + offset;
    const gap = Math.max(1, (1.5 * 2 * edge) / steps);
    const bOf = (y: number | null) =>
      this.bandAt(y === null ? 0 : y - start + offset, steps + 1, gap);

    const undated: number[] = [];
    const strata: number[][] = Array.from(
      { length: (end - start) / size },
      () => [],
    );
    // By a group, the core goes round by slice too; otherwise it spirals
    // out in the band's order.
    let cored = 0;
    const coreFill =
      this.slice && bands[0]?.length
        ? ringFiller(coreRings(ringsFor(bands[0].length)))
        : null;
    bands.forEach((band, generation) => {
      const fill = generation ? ringFiller(rings[generation]) : coreFill;
      // How far round: by date, through its stratum's years.
      const round = (i: number, k: number) => {
        const y = years[i];
        const from =
          y === null ? 0 : start + Math.floor((y - start) / size) * size;
        return this.roundOf(i, k, band, from, size);
      };
      // In order round, so a cell taken pushes the next on round.
      const order = band
        .map((i, k) => ({ i, k, f: round(i, k) }))
        .sort((a, b) => a.f - b.f || a.k - b.k);
      for (const { i, f } of order) {
        const y = years[i];
        if (y === null) undated.push(i);
        else strata[Math.floor((y - start) / size)].push(i);
        this.put(i, bOf(y), ...(fill ? fill(f) : spiralCell(cored++)));
      }
    });

    const plates: Plate[] = [];
    if (undated.length)
      plates.push({
        ...this.disc(0, undated, bOf(null), edge),
        label: 'No date',
      });
    strata.forEach((members, k) => {
      if (!members.length) return;
      const y0 = start + k * size;
      plates.push({
        ...this.disc(0, members, bOf(y0), edge),
        label: size === 1 ? String(y0) : `${y0}–${y0 + size - 1}`,
      });
    });
    return plates;
  }

  private disc(
    generation: number,
    members: number[],
    b: number,
    r: number,
  ): Plate {
    return {
      generation,
      b,
      count: members.length,
      members,
      corners: this.hexagon(b, r),
      centre: this.place(b, 0, 0),
    };
  }

  // The honeycomb's hexagon `r` out: corners at 0°, 60° and so on.
  private hexagon(b: number, r: number) {
    return SIXTHS.map(([c, s]) => this.place(b, r * c, r * s));
  }

  // Each orchid's colour, by its place in `palette`. Until it's given for
  // the graph drawn, by kind.
  setColors(groupOf: Uint8Array, palette: string[]) {
    this.colors = { groupOf, palette };
    this.request();
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    this.request();
  }

  setLineage(lit: Lineage | null, focus: number) {
    const next = lit ? focus : -1;
    if (lit === this.lit && next === this.focus) return;
    this.fade =
      this.g &&
      this.w &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? { lit: this.lit, focus: this.focus, start: performance.now() }
        : null;
    this.lit = lit;
    this.focus = next;
    this.request();
  }

  get labelled() {
    return this.baseScale() * this.dot >= MIN_NAMED_DOT;
  }

  // --- view ----------------------------------------------------------------

  // Pixels per world unit at the tree's centre, before zoom, are the same
  // however far the camera stands.
  private get focal() {
    return ((Math.min(this.w, this.h) || 600) * this.dist) / this.baseDist;
  }

  // Pixels per world unit at the tree's centre.
  private baseScale() {
    return (this.zoom * this.focal) / this.dist;
  }

  // Frames what's lit, a lineage or a person's orchids, or else the whole
  // tree, as it's seen from the current angle.
  fit(animate = true) {
    if (this.lit) this.frameNodes(this.lit.nodes, animate);
    else this.fitAll(animate);
  }

  // Frames the whole tree; zooming out stops a little past it.
  private fitAll(animate: boolean) {
    if (!this.g || !this.w) return;
    const all = new Uint8Array(this.g.n).fill(1);
    const z = this.frameNodes(all, animate, 1.6);
    if (z) this.minZoom = z * 0.3;
  }

  // After the layout or the angle changes: the whole tree, or a person's
  // orchids. A selected orchid doesn't move the view; fit() frames it.
  private reframe() {
    this.fitAll(false);
    if (this.lit && this.focus < 0) this.frameNodes(this.lit.nodes, false);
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
    // From the side, a tall stack may run up to three canvases past the
    // edges along it, to ride through, rather than shrink to a sliver: only
    // as far as it takes for its dots to be READABLE_DOT_PX wide. A stack
    // whose dots read already just fits.
    const vertical = this.orientation === 'vertical';
    const fitX = (this.w - 2 * pad) / Math.max(1, x1 - x0);
    const fitY = (this.h - 2 * pad) / Math.max(1, y1 - y0);
    const [fitAlong, fitAcross] = vertical ? [fitY, fitX] : [fitX, fitY];
    const readable = READABLE_DOT_PX / ((this.dot * this.focal) / this.dist);
    const z = Math.min(
      maxFit,
      fitAcross,
      Math.max(fitAlong, Math.min(3 * fitAlong, readable)),
    );
    this.go(z, -((x0 + x1) / 2) * z, -((y0 + y1) / 2) * z, animate);
    return z;
  }

  // Turns the tree slowly until it's touched or turned off.
  // The usual three-quarter view for the orientation.
  private sideView() {
    const view = VIEWS[this.orientation];
    // Discs read as rings when seen more from above.
    return { yaw: view.yaw, pitch: view.pitch, dist: this.baseDist };
  }

  // A drag: along the stack, the eye rides up and down it (left and right
  // when horizontal); across it, the stack spins on its own axis, at the
  // zoom it's at.
  private move(dx: number, dy: number) {
    const perPx = 1 / Math.max(1e-6, this.baseScale());
    const ride = (r: number) =>
      (this.ride = Math.max(-this.reach, Math.min(this.reach, r)));
    if (this.orientation === 'vertical') {
      this.yaw -= dx * 0.008; // the near side follows the finger
      ride(this.ride + dy * perPx);
    } else {
      // Pitch turns about the stack's axis while it runs across the screen.
      this.pitch += dy * 0.008;
      ride(this.ride - dx * perPx);
    }
  }

  private turn(dx: number, dy: number) {
    this.yaw -= dx * 0.008; // the near side follows the finger
    // Upright, past the top or bottom turns it over; lying down, pitch only
    // spins it on its axis.
    this.pitch =
      this.orientation === 'vertical'
        ? Math.max(-1.45, Math.min(1.45, this.pitch + dy * 0.006))
        : this.pitch + dy * 0.006;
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
    this.go(
      zoom,
      cx - (cx - this.panX) * f,
      cy - (cy - this.panY) * f,
      animate,
    );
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
    if (first && this.g) this.reframe();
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
    const rx = this.orientation === 'vertical' ? 0 : this.ride;
    const ry = this.orientation === 'vertical' ? this.ride : 0;
    this.hexCorners(cyw, syw, cp, sp);
    for (let i = 0; i < g.n; i++) {
      const x = wx[i] - rx;
      const y = wy[i] - ry;
      const x1 = x * cyw + wz[i] * syw;
      const z1 = -x * syw + wz[i] * cyw;
      const y2 = y * cp + z1 * sp;
      const d = dist + (z1 * cp - y * sp);
      sd[i] = d;
      const s = f / d;
      ss[i] = s;
      sx[i] = cx + x1 * s;
      sy[i] = cy - y2 * s;
    }
  }

  // A cell's corners on screen, per pixel of its size: its plate's two
  // axes turned as the view is, so cells lie flat on their plate and
  // interlock; leaning towards a hexagon facing the screen as the plate
  // turns edge on.
  private hexCorners(cyw: number, syw: number, cp: number, sp: number) {
    const screen = (dx: number, dy: number, dz: number) => {
      const z1 = -dx * syw + dz * cyw;
      return [dx * cyw + dz * syw, -(dy * cp + z1 * sp)];
    };
    const [eu, ev] =
      this.orientation === 'vertical'
        ? [screen(1, 0, 0), screen(0, 0, 1)]
        : [screen(0, 0, 1), screen(0, 1, 0)];
    const cross = eu[0] * ev[1] - eu[1] * ev[0];
    const flat = Math.min(1, Math.abs(cross) / HEX_OPEN);
    // Facing the screen: the same way round, the first axis where the
    // plate's points.
    const len = Math.hypot(eu[0], eu[1]);
    const fu = len > 1e-3 ? [eu[0] / len, eu[1] / len] : [1, 0];
    const turn = cross < 0 ? -1 : 1;
    const fv = [-fu[1] * turn, fu[0] * turn];
    const hx = this.hexX;
    const hy = this.hexY;
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 6 + (k * Math.PI) / 3;
      const c = Math.cos(a);
      const s = Math.sin(a);
      hx[k] =
        flat * (c * eu[0] + s * ev[0]) + (1 - flat) * (c * fu[0] + s * fv[0]);
      hy[k] =
        flat * (c * eu[1] + s * ev[1]) + (1 - flat) * (c * fu[1] + s * fv[1]);
    }
  }

  private hexPath(
    path: Path2D | CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
  ) {
    const hx = this.hexX;
    const hy = this.hexY;
    path.moveTo(x + r * hx[0], y + r * hy[0]);
    for (let k = 1; k < 6; k++) path.lineTo(x + r * hx[k], y + r * hy[k]);
    path.closePath();
  }

  private projectPoint([x0, y0, z]: [number, number, number]) {
    const x = this.orientation === 'vertical' ? x0 : x0 - this.ride;
    const y = this.orientation === 'vertical' ? y0 - this.ride : y0;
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
    if (this.pointers.size === 1) {
      this.press = { ...p, dragged: false, turn: e.metaKey || e.ctrlKey };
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
      // The fingers moving together turn it; apart or together, zoom.
      this.turn((p.x - prev.x) / 2, (p.y - prev.y) / 2);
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
    if (this.press.turn || e.metaKey || e.ctrlKey)
      this.turn(p.x - prev.x, p.y - prev.y);
    else this.move(p.x - prev.x, p.y - prev.y);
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
    // Zooming counts as moving: the quick drawing until it settles.
    this.touch();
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
    else this.cb.onHover(i, this.sx[i], this.sy[i] - Math.max(3, this.dotR(i)));
  }

  // The nearest node to the camera under a screen point, or -1.
  private pick(px: number, py: number) {
    const g = this.g;
    if (!g) return -1;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < g.n; i++) {
      if (this.sd[i] <= 0 || (this.lit && !this.lit.nodes[i])) continue;
      const r = Math.max(4, this.dotR(i) + 2);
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

  // The frame; while a lineage fades in, the last one's, with the new one
  // laid over it more each frame. Both on the background, so the parts
  // they share stay as they are.
  draw() {
    const fade = this.fade;
    const t = fade ? (performance.now() - fade.start) / FADE_MS : 1;
    if (!fade || t >= 1 || !this.g || !this.w) {
      this.fade = null;
      this.render(false);
      return;
    }
    const { canvas, ctx } = this;
    const ghost = (this.ghost ??= document.createElement('canvas'));
    if (ghost.width !== canvas.width || ghost.height !== canvas.height) {
      ghost.width = canvas.width;
      ghost.height = canvas.height;
    }
    const lit = this.lit;
    const focus = this.focus;
    this.lit = fade.lit;
    this.focus = fade.focus;
    this.render(true);
    this.lit = lit;
    this.focus = focus;
    this.ctx = ghost.getContext('2d')!;
    try {
      this.render(true);
    } finally {
      this.ctx = ctx;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = ease(t);
    ctx.drawImage(ghost, 0, 0);
    ctx.globalAlpha = 1;
    this.request();
  }

  private render(opaque: boolean) {
    const { ctx, g, dpr, theme, w, h } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (opaque) {
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, w, h);
    }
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
    // With a lineage lit, only its links and orchids: the rest go.
    const base = edgePath(lit ? () => false : () => true, stride);
    ctx.lineWidth = 1;
    // Opaque, mixed ahead: see mixColor.
    ctx.strokeStyle = mixColor(
      theme.fg,
      theme.bg,
      EDGE_ALPHA *
        Math.max(
          MIN_EDGE_ALPHA,
          Math.min(1, Math.sqrt((CROWD / Math.max(1, drawn)) * stride)),
        ),
    );
    ctx.stroke(base);

    // Plates far to near, each tinting what's behind it; then every dot,
    // far to near, over all of them, so none is hidden behind a plate.
    // Between arrangements, the plates being left fade out, without dots,
    // as the new ones fade in, and rings and names wait.
    const morph = this.morph;
    const order = this.plates
      .map((p) => ({ p, d: this.projectPoint(p.centre).d }))
      .sort((a, b) => b.d - a.d);
    const layers = morph
      ? [
          ...order.map(({ p, d }) => ({ p, d, a: morph.t, old: false })),
          ...morph.plates.map((p) => ({
            p,
            d: this.projectPoint(p.centre).d,
            a: 1 - morph.t,
            old: true,
          })),
        ].sort((a, b) => b.d - a.d)
      : order.map(({ p, d }) => ({ p, d, a: 1, old: false }));
    const named: number[] = [];
    const plateFill = mixColor(theme.fg, theme.bg, 0.06);
    const dotted: Plate[] = [];
    for (const { p, a, old } of layers) {
      if (old && p.bare) continue;
      if (p.bare) {
        dotted.push(p);
        continue;
      }
      const c = p.corners.map((q) => this.projectPoint(q));
      if (c.some((q) => q.d <= 0)) continue;
      ctx.beginPath();
      c.forEach((q, k) => (k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      // One fill: the background, tinted, over most of what's behind.
      ctx.fillStyle = plateFill;
      ctx.globalAlpha = PLATE_ALPHA * a;
      ctx.fill();
      ctx.globalAlpha = 0.25 * a;
      ctx.lineWidth = 1;
      ctx.strokeStyle = theme.fg;
      ctx.stroke();
      // A tall stack's rings wait until it's still.
      if (
        !morph &&
        (this.time || this.gens) &&
        !(this.interacting && this.plates.length > 8)
      )
        this.ringLines(p);
      ctx.globalAlpha = 1;
      if (!old) dotted.push(p);
    }
    for (const p of dotted) this.dots(p.members, lit, named);

    // The lineage over everything.
    if (lit) {
      ctx.lineWidth = 1.25;
      ctx.globalAlpha = LIT_EDGE_ALPHA;
      ctx.strokeStyle = SEED_COLOR;
      ctx.stroke(edgePath((e) => !!lit.edges[e] && !!g.edgeSeed[e], 1));
      ctx.strokeStyle = POLLEN_COLOR;
      ctx.stroke(edgePath((e) => !!lit.edges[e] && !g.edgeSeed[e], 1));
      ctx.globalAlpha = 1;
      const members: number[] = [];
      for (let i = 0; i < g.n; i++) if (lit.nodes[i]) members.push(i);
      this.dots(members, null, null);
    }

    this.ring(this.hover, 1.5);
    this.ring(this.focus, 3);
    this.names(named);
    if (morph) this.nameBoxes.length = 0;
    else this.plateNames(order.map((o) => o.p));
  }

  private ringLines(p: Plate) {
    const on = p.rings ?? null;
    if (!on) return;
    if (this.time) this.yearLines(p, on);
    else if (this.gens) this.genLines(p, on);
  }

  // Pixels per world unit across a plate, at its widest on screen.
  private plateScale(p: Plate, outer: number) {
    const c = this.projectPoint(p.centre);
    const ex = this.projectPoint(this.place(p.b, outer, 0));
    const ey = this.projectPoint(this.place(p.b, 0, outer));
    return (
      Math.max(
        Math.hypot(ex.x - c.x, ex.y - c.y),
        Math.hypot(ey.x - c.x, ey.y - c.y),
      ) / outer
    );
  }

  // A stratum's generation rings with orchids on them (`on`), each fading
  // in as it gets room on screen.
  private genLines(p: Plate, on: Uint8Array) {
    const t = this.gens!;
    const { ctx } = this;
    if (this.projectPoint(p.centre).d <= 0) return;
    const px = this.plateScale(p, t.outer);
    const n = t.starts.length - 1;
    const at = (k: number) => (k <= 0 ? 0 : k >= n ? t.outer : t.starts[k]);
    const paths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    for (let k = 1; k < n; k++) {
      if (!on[k]) continue;
      const r = t.starts[k];
      const room = Math.min(r - at(k - 1), at(k + 1) - r) * px;
      const s = Math.min(
        4,
        Math.floor(((room - GEN_FADE[0]) / (GEN_FADE[1] - GEN_FADE[0])) * 4),
      );
      if (s <= 0) continue;
      const q = this.hexagon(p.b, r).map((v) => this.projectPoint(v));
      if (q.some((v) => v.d <= 0)) continue;
      const path = paths[s - 1];
      q.forEach((v, j) => (j ? path.lineTo(v.x, v.y) : path.moveTo(v.x, v.y)));
      path.closePath();
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = this.theme.fg;
    paths.forEach((path, s) => {
      ctx.globalAlpha = (MAJOR_ALPHA * (s + 1)) / 4;
      ctx.stroke(path);
    });
    // Each later generation labelled in the middle of its ring.
    const labels: RingLabel[] = [];
    for (let k = 1; k < n; k++) {
      if (!on[k]) continue;
      const mid = (at(k) + at(k + 1)) / 2;
      labels.push({ text: ordinal(k), r: mid, room: at(k + 1) - at(k) });
    }
    this.ringLabels(p, px, labels);
  }

  // Labels round their rings, along them, about every LABEL_EVERY pixels
  // at angles that stay put as the view zooms (each halving the last's
  // step), where the ring has `room` world units free either side that
  // are LABEL_ROOM pixels across there. Where two would meet, the first
  // wins.
  private ringLabels(p: Plate, px: number, labels: RingLabel[]) {
    const { ctx, w, h } = this;
    ctx.font = `10px ${this.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = this.theme.bg;
    ctx.fillStyle = this.theme.fg;
    const taken: number[] = [];
    // On the hexagon `r` out, at angle `a`.
    const point = (r: number, a: number) => {
      const d =
        (r * Math.cos(Math.PI / 6)) /
        Math.cos(
          (((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3)) - Math.PI / 6,
        );
      return this.projectPoint(
        this.place(p.b, d * Math.cos(a), d * Math.sin(a)),
      );
    };
    const outer = Math.max(0, ...labels.map((l) => l.r));
    const c = this.projectPoint(p.centre);
    if (!outer || c.d <= 0) return;
    const across = [0, 1, 2, 3].map((k) => {
      const e = point(outer, (k * Math.PI) / 4);
      return Math.hypot(e.x - c.x, e.y - c.y);
    });
    if (Math.min(...across) < LABEL_OPEN * Math.max(...across)) return;
    for (const { text, r, room } of labels) {
      // Too close to any ring, from any side, to be worth trying.
      if (room * px < LABEL_ROOM) continue;
      const count =
        2 ** Math.floor(Math.log2((2 * Math.PI * r * px) / LABEL_EVERY));
      const n = Math.max(1, Math.min(256, count));
      const tw = ctx.measureText(text).width;
      for (let k = 0; k < n; k++) {
        // Off the axes, where a disc's outline crosses its neighbours'.
        const a = ((k + 0.375) / n) * 2 * Math.PI;
        const s = point(r, a);
        if (s.d <= 0 || s.x < -tw || s.x > w + tw || s.y < -10 || s.y > h + 10)
          continue;
        const i0 = point(r - room / 2, a);
        const o0 = point(r + room / 2, a);
        if (Math.hypot(o0.x - i0.x, o0.y - i0.y) < LABEL_ROOM) continue;
        const half = tw / 2 + 4;
        if (
          taken.some(
            (_, j) =>
              j % 2 === 0 &&
              Math.abs(taken[j] - s.x) < half * 2 &&
              Math.abs(taken[j + 1] - s.y) < 12,
          )
        )
          continue;
        taken.push(s.x, s.y);
        // Along the ring, upright.
        const t0 = point(r, a - 0.01);
        const t1 = point(r, a + 0.01);
        let angle = Math.atan2(t1.y - t0.y, t1.x - t0.x);
        if (angle > Math.PI / 2) angle -= Math.PI;
        else if (angle < -Math.PI / 2) angle += Math.PI;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(angle);
        ctx.globalAlpha = 1;
        ctx.strokeText(text, 0, 0);
        ctx.globalAlpha = LABEL_ALPHA;
        ctx.fillText(text, 0, 0);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Rings on a plate, of the years with orchids on it (`on`): every fifth
  // year darker, every year between faint, so a year lines up from plate
  // to plate. They fade in as the rings spread apart on screen, so from
  // afar the plates stay clear.
  private yearLines(p: Plate, on: Uint8Array) {
    const t = this.time!;
    const { ctx } = this;
    const c = this.projectPoint(p.centre);
    if (c.d <= 0) return;
    // Pixels per world unit across the plate, at its widest on screen.
    const ex = this.projectPoint(this.place(p.b, t.outer, 0));
    const ey = this.projectPoint(this.place(p.b, 0, t.outer));
    const px =
      Math.max(
        Math.hypot(ex.x - c.x, ex.y - c.y),
        Math.hypot(ey.x - c.x, ey.y - c.y),
      ) / t.outer;
    const span = t.last - t.first + 1;
    const at = (k: number) =>
      k <= 0 ? t.core : k >= span ? t.outer : t.starts[k];
    // Paths by how far faded in, in a few steps, so each strokes once.
    const steps = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    const majors = steps.map(() => new Path2D());
    const ring = (path: Path2D, r: number) => {
      const q = this.hexagon(p.b, r).map((v) => this.projectPoint(v));
      if (q.some((v) => v.d <= 0)) return;
      q.forEach((v, k) => (k ? path.lineTo(v.x, v.y) : path.moveTo(v.x, v.y)));
      path.closePath();
    };
    // How far in a ring has faded, from its room on screen: none below
    // `lo` pixels, all of it at `hi`.
    const step = (room: number, lo: number, hi: number) =>
      Math.min(4, Math.floor(((room * px - lo) / (hi - lo)) * 4));
    // Each year labelled in the middle of its ring, with room to the next
    // year labelled either side: the five-year ones first, then the rest.
    const labels: RingLabel[] = [];
    for (let k = 0; k < span; k++) {
      if (!on[k]) continue;
      const year = t.first + k;
      const r = t.starts[k];
      const major = year % MAJOR === 0;
      const by = major ? MAJOR : 1;
      const mid = (at(k) + at(k + 1)) / 2;
      labels.push({
        text: String(year),
        r: mid,
        room: Math.min(
          mid - (at(k - by) + at(k - by + 1)) / 2,
          (at(k + by) + at(k + by + 1)) / 2 - mid,
        ),
        major,
      });
      if (k === 0) continue;
      if (major) {
        // Room to the five-year rings either side.
        const room = Math.min(r - at(k - MAJOR), at(k + MAJOR) - r);
        const s = step(room, MAJOR_FADE[0], MAJOR_FADE[1]);
        if (s > 0) ring(majors[s - 1], r);
      } else {
        const room = Math.min(r - at(k - 1), at(k + 1) - r);
        const s = step(room, MINOR_FADE[0], MINOR_FADE[1]);
        if (s > 0) ring(steps[s - 1], r);
      }
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = this.theme.fg;
    steps.forEach((path, s) => {
      ctx.globalAlpha = (MINOR_ALPHA * (s + 1)) / 4;
      ctx.stroke(path);
    });
    majors.forEach((path, s) => {
      ctx.globalAlpha = (MAJOR_ALPHA * (s + 1)) / 4;
      ctx.stroke(path);
    });
    // Five-year labels over the years between, where they'd meet.
    this.ringLabels(p, px, [
      ...labels.filter((l) => l.major),
      ...labels.filter((l) => !l.major),
    ]);
  }

  // Dots, one path per colour; those outside the lineage faded. Big enough
  // dots are added to `named`.
  private dots(members: number[], lit: Lineage | null, named: number[] | null) {
    const { ctx, sx, sy, sd, ss, w, h } = this;
    const g = this.g!;
    if (lit) members = members.filter((i) => lit.nodes[i]);
    const set = this.colors?.groupOf.length === g.n ? this.colors : null;
    const groups = set?.palette ?? KINDS.map((k) => KIND_COLORS[k]);
    const groupOf = set?.groupOf ?? g.kinds;
    groups.forEach((color, ki) => {
      const path = new Path2D();
      let any = false;
      for (const i of members) {
        if (groupOf[i] !== ki || sd[i] <= 0) continue;
        const r = this.dotR(i);
        if (sx[i] < -r || sx[i] > w + r || sy[i] < -r || sy[i] > h + r)
          continue;
        any = true;
        // Hexagons once still; while moving, small cells go square, which
        // is many times quicker to fill by the ten thousand.
        if (r >= (this.interacting ? MOVING_ROUND_PX : 1.5)) {
          this.hexPath(path, sx[i], sy[i], r);
        } else {
          const q = Math.max(0.75, r);
          path.rect(sx[i] - q, sy[i] - q, 2 * q, 2 * q);
        }
        if (
          named &&
          2 * this.dotR(i) >= MIN_NAMED_DOT &&
          named.length < MAX_NAMES
        )
          named.push(i);
      }
      if (!any) return;
      ctx.fillStyle = color;
      ctx.fill(path);
    });
    // Hybrids short of a parent in the genus: hollowed out.
    const holes = new Path2D();
    let any = false;
    for (const i of members) {
      if (!g.flags[i] || sd[i] <= 0) continue;
      const r = this.dotR(i);
      if (r < 2.5) continue;
      if (sx[i] < -r || sx[i] > w + r || sy[i] < -r || sy[i] > h + r) continue;
      any = true;
      this.hexPath(holes, sx[i], sy[i], Math.min(r * 0.55, r - 1.5));
    }
    if (any) {
      ctx.fillStyle = this.theme.bg;
      ctx.fill(holes);
    }
  }

  // A dot's radius on screen, in pixels.
  private dotR(i: number) {
    return (this.dot / 2) * this.ss[i] * Math.min(1, MAX_DOT_ZOOM / this.zoom);
  }

  private ring(i: number, width: number) {
    if (i < 0 || this.sd[i] <= 0) return;
    const { ctx } = this;
    ctx.lineWidth = width;
    ctx.strokeStyle = this.theme.fg;
    ctx.beginPath();
    this.hexPath(
      ctx,
      this.sx[i],
      this.sy[i],
      Math.max(3, this.dotR(i)) + width / 2,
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
        if (g.kinds[i] <= 1 !== italic || this.sd[i] <= 0) continue;
        const text = fitText(ctx, g.names[i], g.mixed ? 180 : 140);
        const x = sx[i] + Math.max(3, this.dotR(i)) + 4;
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
    // Beside each plate, or under it when the plates stand side by side.
    const under = this.orientation === 'horizontal';
    ctx.textAlign = under ? 'center' : 'right';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = this.theme.bg;
    ctx.fillStyle = this.theme.fg;
    const taken = this.nameBoxes;
    taken.length = 0;
    for (const p of [...plates].reverse()) {
      const c = (p.rim ?? p.corners).map((q) => this.projectPoint(q));
      if (c.some((q) => q.d <= 0)) continue;
      // With a lineage lit, only its orchids count.
      const lit = this.lit;
      const count = fmt.format(
        lit ? p.members.filter((i) => lit.nodes[i]).length : p.count,
      );
      const name =
        p.label ?? (p.generation ? `${ordinal(p.generation)} gen.` : 'Species');
      const text = `${name} · ${count}`;
      const tw = ctx.measureText(text).width;
      let box: { x0: number; x1: number; y0: number; y1: number };
      let x: number;
      let y: number;
      // A little room on each side, so neighbours don't touch.
      if (under) {
        const low = c.reduce((a, b) => (b.y > a.y ? b : a));
        x = Math.min(w - tw / 2 - 8, Math.max(tw / 2 + 8, low.x));
        y = Math.min(h - 10, low.y + 14);
        if (y < 0) continue;
        box = { x0: x - tw / 2 - 6, x1: x + tw / 2 + 6, y0: y - 9, y1: y + 9 };
      } else {
        const left = c.reduce((a, b) => (b.x < a.x ? b : a));
        x = left.x - 8;
        if (x - tw < 8) x = tw + 8;
        y = Math.min(h - 10, Math.max(10, left.y));
        if (x > w) continue;
        box = { x0: x - tw - 6, x1: x + 6, y0: y - 9, y1: y + 9 };
      }
      // Skip names that would land on one already drawn.
      if (
        taken.some(
          (t) =>
            t.x0 < box.x1 && box.x0 < t.x1 && t.y0 < box.y1 && box.y0 < t.y1,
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
