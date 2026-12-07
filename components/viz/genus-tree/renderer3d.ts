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

// The genus tree in perspective: each generation a square plate of dots,
// the plates stacked top to bottom (vertical) or front to back along the
// width (horizontal), the links running between them. Drawn on a plain 2D
// canvas: nodes are projected each frame, plates painted far to near so
// nearer ones veil what's behind, and a large tree draws a sample of its
// links while it moves, all of them once still.
//
// Drag across the stack to spin it on its axis and along it to ride up and
// down it; cmd- or ctrl-drag, or two fingers together, to tilt it; wheel or
// pinch to zoom. setFlat looks straight down the stack and back.

type Callbacks = {
  onSelect: (i: number | null) => void;
  onHover: (i: number | null, x: number, y: number) => void;
  onFlat?: (on: boolean) => void;
};

// Spacing of dots on a plate, and their size, in world units.
const SPACING = 10;
const DOT = 7.5;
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
// In the plain 3D view a dot is never drawn wider than this many pixels:
// a small genus's plates are small, so the tree is zoomed far in and its
// world-sized dots would be huge. Names still follow the uncapped size.
const MAX_DOT_PX = 14;
// Dots this wide on screen read as dots; see frameNodes.
const READABLE_DOT_PX = 6;
const MAX_NAMES = 600;
// The lineage is named when it's no bigger than this.
const MAX_LINEAGE_NAMES = 80;
const MAX_ZOOM = 40;
const MAX_FIT = 12;

const VIEWS: Record<Orientation, { yaw: number; pitch: number }> = {
  // Straight at the side of the stack, so the plate level with the eye is
  // seen edge on; turning about the stack's own axis only.
  vertical: { yaw: 0.6, pitch: 0 },
  horizontal: { yaw: 0, pitch: 0.28 },
};
// The top view's distance, as a multiple of the usual: far enough that
// plates nearer the camera are drawn barely bigger, so they line up.
const FLAT_DIST = 40;
const FLAT_MS = 700;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// How orchids are placed: by generation, each a plate, in a square grid
// or in rings by the year they were registered, like the rings of a tree;
// or by year alone, down a timeline, whatever their generation; or in
// strata of a few years each, down the stack, each stratum a disc with a
// ring for each generation.
export type Arrangement = 'grid' | 'date' | 'timeline' | 'strata';

// Strata are this many years thick: the fewest that makes no more than
// MAX_STRATA of them.
const STRATA_YEARS = [1, 2, 5, 10, 20, 25, 50, 100];
const MAX_STRATA = 16;
// A generation's ring is drawn from when it has this many pixels of room.
const GEN_FADE = [6, 24];

// Along the timeline: the undated disc sits this many years before the
// first, orchids are drawn in blocks of this many years, nearest last,
// and the trunk is this tall for its width, unless years a dot apart need
// more.
const UNDATED_YEARS = 6;
const BLOCK_YEARS = 5;
const TIMELINE_ASPECT = 1.4;
// Year ticks on a timeline: every so many years, the fewest that keeps
// them this many pixels apart, reaching this far past the trunk.
const TICK_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200];
const TICK_PX = 44;
const TICK_OVERHANG = 14;
// Room between orchids around a timeline's year rings.
const TIMELINE_SPACING = SPACING * 1.4;
// Lineage links over the rest: see-through enough to show what's behind.
const LIT_EDGE_ALPHA = 0.6;

// Points around a disc's edge and a year ring.
const ROUND = 72;
// A darker ring every this many years; a faint one every year between.
const MAJOR = 5;
// Rings fade in as you come closer: a year's ring from when it has the
// first number of pixels of room to the next to when it has the second,
// a five-year ring likewise from the next five-year ring.
const MINOR_FADE = [7, 18];
const MAJOR_FADE = [10, 36];
const MINOR_ALPHA = 0.07;
const MAJOR_ALPHA = 0.17;
// An empty year still widens the rings this much, so time keeps going.
const EMPTY_YEAR = SPACING * 0.3;
// Sunflower packing: a dot every SPACING or so.
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const PACK = SPACING / Math.sqrt(Math.PI);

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
  private time: TimeRings | null = null;
  private gens: GenRings | null = null;
  // A timeline's axis: where a year sits on it, and how far its widest
  // year reaches from it, in world units.
  private axis: {
    first: number;
    last: number;
    b: (year: number) => number;
    reach: number;
  } | null = null;
  // Where this frame's plate names went, for the year labels to avoid.
  private nameBoxes: { y0: number; y1: number; x0: number; x1: number }[] = [];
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
  // Seen from straight above (or along), the plates on top of each other,
  // from far enough that they line up; and the distance otherwise.
  private flat = false;
  // 0 to 1: how far depth is ignored, so from straight above every plate
  // is drawn the same size and a place on one lines up with all the others.
  private ortho = 0;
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
    if (this.flat && !this.canFlatten) this.setFlat(false, false);
    const view = this.flat ? this.topView() : this.sideView();
    this.yaw = view.yaw;
    this.pitch = view.pitch;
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
    this.gens = null;
    this.axis = null;
    this.plates =
      this.arrangement === 'date'
        ? (this.byDate(bands) ?? this.inGrids(bands))
        : this.arrangement === 'timeline'
          ? (this.byYear(bands) ?? this.inGrids(bands))
          : this.arrangement === 'strata'
            ? (this.byStrata(bands) ?? this.inGrids(bands))
            : this.inGrids(bands);

    let r = 1;
    for (let i = 0; i < n; i++)
      r = Math.max(r, Math.hypot(this.wx[i], this.wy[i], this.wz[i]));
    this.radius = r;
    // Plates, and orchids between them, as far as either goes.
    const along = this.orientation === 'vertical' ? this.wy : this.wx;
    let reach = Math.max(0, ...this.plates.map((p) => Math.abs(p.b)));
    for (let i = 0; i < n; i++) reach = Math.max(reach, Math.abs(along[i]));
    this.reach = reach;
    this.ride = 0;
    // Far enough for a gentle perspective.
    this.baseDist = r * 2.6;
    this.dist = this.flat ? this.baseDist * FLAT_DIST : this.baseDist;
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

  // Each plate a disc cut like a tree trunk: orchids with no date
  // (species, natural hybrids) packed in the middle, then a ring per year
  // out to the newest. A year's ring is as wide as its busiest plate needs,
  // and the same on every plate, so a year lines up through the stack.
  // Around a ring, orchids sit at their place in the band's order, so
  // parents and children face the same way. Null if nothing has a date.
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

    // Orchids in each year, and with no date, over every plate: a year's
    // rings hold all of them, so seen from straight above, with the plates
    // on top of each other, no two orchids share a place.
    const most = new Int32Array(span);
    let undatedMost = 0;
    for (const band of bands)
      for (const i of band) {
        const y = years[i];
        if (y === null) undatedMost++;
        else most[y - first]++;
      }

    // Each year's rings of dots: their radii and how many dots each holds.
    const core = undatedMost
      ? PACK * Math.sqrt(undatedMost) + SPACING
      : SPACING;
    const starts = new Float64Array(span + 1);
    const rings: { r: number; cap: number }[][] = [];
    let r = core;
    for (let t = 0; t < span; t++) {
      starts[t] = r;
      const yr: { r: number; cap: number }[] = [];
      for (let placed = 0; placed < most[t]; ) {
        const at = r + SPACING / 2 + yr.length * SPACING;
        const cap = Math.max(1, Math.floor((2 * Math.PI * at) / SPACING));
        yr.push({ r: at, cap });
        placed += cap;
      }
      rings.push(yr);
      r += yr.length ? yr.length * SPACING : EMPTY_YEAR;
    }
    starts[span] = r;
    this.time = { first, last, core, starts, outer: r };

    const edge = r + SPACING;
    // Plates far enough apart to see between them, the stack no taller
    // than about one and a half discs across.
    const gap = Math.max(
      60,
      Math.min(0.42, 1.5 / Math.max(1, bands.length - 1)) * edge * 2,
    );
    const at = (b: number, i: number, radius: number, angle: number) =>
      this.put(i, b, radius * Math.cos(angle), radius * Math.sin(angle));
    // Places taken so far, over all plates: in the core, and on each ring.
    let cored = 0;
    const fill = rings.map((yr) => yr.map(() => 0));
    const taken = rings.map((yr) => yr.map(({ cap }) => new Uint8Array(cap)));

    return bands.map((band, generation) => {
      const b = this.bandAt(generation, bands.length, gap);
      // Each member's place in the band, 0 to 1: its angle.
      const rank = new Map<number, number>();
      band.forEach((i, k) => rank.set(i, k / Math.max(1, band.length)));
      const byYear: number[][] = Array.from({ length: span }, () => []);
      const undated: number[] = [];
      for (const i of band) {
        const y = years[i];
        if (y === null) undated.push(i);
        else byYear[y - first].push(i);
      }
      for (const i of undated) {
        const k = cored++;
        at(b, i, PACK * Math.sqrt(k + 0.5), k * GOLDEN);
      }
      byYear.forEach((members, t) => {
        // Each to the ring with the most room left, so every ring spans
        // the band's whole order; on it, the free slot nearest the
        // orchid's angle.
        const yr = rings[t];
        for (const i of members) {
          let pick = -1;
          for (let j = 0; j < yr.length; j++)
            if (
              fill[t][j] < yr[j].cap &&
              (pick < 0 ||
                fill[t][j] / yr[j].cap < fill[t][pick] / yr[pick].cap)
            )
              pick = j;
          const { r: radius, cap } = yr[pick];
          fill[t][pick]++;
          const free = taken[t][pick];
          let slot = Math.round(rank.get(i)! * cap) % cap;
          while (free[slot]) slot = (slot + 1) % cap;
          free[slot] = 1;
          at(b, i, radius, (slot / cap) * 2 * Math.PI);
        }
      });
      // The first plate, mostly undated species in the core, needs no
      // plate drawn under it; its name sits by the core.
      return generation === 0
        ? {
            ...this.disc(generation, band, b, core),
            bare: true,
            rim: this.circle(b, edge),
          }
        : this.disc(generation, band, b, edge);
    });
  }

  // Every orchid by the year it was registered alone, oldest at the top
  // (vertical) or the left (horizontal), generations mixed: each year one
  // to three rings as wide as the year is busy, an orchid's place around
  // them following its place in its band's order so parents and children
  // face the same way. Orchids with no date (species, natural hybrids) make
  // a disc before the first year. A faint outline marks every five years.
  // Null if nothing has a date.
  private byYear(bands: number[][]): Plate[] | null {
    const years = this.g!.years;
    let first = Infinity;
    let last = -Infinity;
    for (const y of years) {
      if (y === null) continue;
      first = Math.min(first, y);
      last = Math.max(last, y);
    }
    if (first === Infinity) return null;

    const rank = new Float64Array(this.g!.n);
    for (const band of bands)
      band.forEach((i, k) => (rank[i] = k / Math.max(1, band.length)));
    // Members by year, in order; undated first.
    const groups = new Map<number | null, number[]>();
    for (const band of bands)
      for (const i of band) {
        const y = years[i];
        if (!groups.has(y)) groups.set(y, []);
        groups.get(y)!.push(i);
      }

    // A dated year's orchids sit on a few rings at its disc's edge, so a
    // disc widens with its count and busy years flare out rather than
    // pile up; the undated disc is filled from the middle.
    const ringsFor = (n: number, filled: boolean) => {
      const S = TIMELINE_SPACING;
      const capOf = (r: number) =>
        Math.max(1, Math.floor((2 * Math.PI * r) / S));
      const out: { r: number; cap: number }[] = [];
      if (filled) {
        for (let placed = 0; placed < n; ) {
          const r = (out.length + 0.5) * S;
          out.push({ r, cap: capOf(r) });
          placed += capOf(r);
        }
        return out;
      }
      const k = n > 120 ? 3 : n > 30 ? 2 : 1;
      // The smallest outer radius whose k rings hold them all.
      let r = Math.max(
        (k - 0.5) * S,
        (n * S) / (2 * Math.PI * k) + ((k - 1) * S) / 2,
      );
      const room = (r: number) => {
        let c = 0;
        for (let j = 0; j < k; j++) c += capOf(r - j * S);
        return c;
      };
      while (room(r) < n) r += S / 4;
      for (let j = 0; j < k; j++)
        out.push({ r: r - j * S, cap: capOf(r - j * S) });
      return out;
    };
    const ringsOf = new Map<number | null, { r: number; cap: number }[]>();
    let widest = SPACING;
    groups.forEach((m, y) => {
      const rings = ringsFor(m.length, y === null);
      ringsOf.set(y, rings);
      if (y !== null)
        widest = Math.max(
          widest,
          Math.max(...rings.map((q) => q.r)) + TIMELINE_SPACING / 2,
        );
    });

    // Steps from the undated disc to the last year: at least a dot apart,
    // so years don't run into each other, and otherwise spaced so the
    // trunk is TIMELINE_ASPECT times as tall as it is wide. Where a dot
    // apart is already taller than that, the dated rings widen to match,
    // spreading their orchids out.
    const hasUndated = groups.has(null);
    const steps = Math.max(1, last - first + (hasUndated ? UNDATED_YEARS : 0));
    const minGap = DOT * 1.15;
    const spread = Math.max(
      1,
      (steps * minGap) / (TIMELINE_ASPECT * 2 * widest),
    );
    if (spread > 1)
      ringsOf.forEach((rings, y) => {
        if (y !== null) rings.forEach((q) => (q.r *= spread));
      });
    const gap = Math.max(
      minGap,
      Math.min(SPACING * 6, (TIMELINE_ASPECT * 2 * widest * spread) / steps),
    );
    const offset = hasUndated ? UNDATED_YEARS : 0;
    const bOf = (y: number | null) =>
      this.bandAt(y === null ? 0 : y - first + offset, steps + 1, gap);

    const outer = new Map<number | null, number>();
    groups.forEach((members, y) => {
      const b = bOf(y);
      const rings = ringsOf.get(y)!;
      outer.set(y, Math.max(...rings.map((q) => q.r)) + TIMELINE_SPACING / 2);
      // Shared out over the rings by room; on each, the slot nearest an
      // orchid's angle that's still free.
      const on: number[][] = rings.map(() => []);
      for (const i of members) {
        let pick = 0;
        for (let j = 1; j < rings.length; j++)
          if (on[j].length / rings[j].cap < on[pick].length / rings[pick].cap)
            pick = j;
        on[pick].push(i);
      }
      rings.forEach(({ r, cap }, j) => {
        const taken = new Uint8Array(cap);
        for (const i of on[j]) {
          let slot = Math.round(rank[i] * cap) % cap;
          while (taken[slot]) slot = (slot + 1) % cap;
          taken[slot] = 1;
          const a = (slot / cap) * 2 * Math.PI;
          this.put(i, b, r * Math.cos(a), r * Math.sin(a));
        }
      });
    });

    let reach = 0;
    outer.forEach((r, y) => {
      if (y !== null) reach = Math.max(reach, r);
    });
    this.axis = { first, last, b: (y) => bOf(y), reach };

    // The undated disc, outlined; then the dated orchids in blocks of five
    // years, drawn bare: the axis's ticks mark the years.
    const plates: Plate[] = [];
    const undated = groups.get(null);
    if (undated)
      plates.push({
        ...this.disc(0, undated, bOf(null), outer.get(null)!),
        label: 'No date',
      });
    const start = Math.floor(first / BLOCK_YEARS) * BLOCK_YEARS;
    for (let y0 = start; y0 <= last; y0 += BLOCK_YEARS) {
      const members: number[] = [];
      let r = 0;
      for (let y = y0; y < y0 + BLOCK_YEARS; y++) {
        const m = groups.get(y);
        if (!m) continue;
        members.push(...m);
        r = Math.max(r, outer.get(y)!);
      }
      if (!members.length) continue;
      const top = Math.max(first, y0);
      plates.push({
        ...this.disc(0, members, bOf(top), r),
        label: '',
        bare: true,
      });
    }
    return plates;
  }

  // Time down the stack in strata a few years thick, oldest at the top
  // (vertical) or the left (horizontal), each orchid at its own year within
  // its stratum; orchids with no date (species, natural hybrids) make a
  // stratum before the first. Each stratum a disc whose rings are the
  // generations: species in the middle, each later generation a ring
  // further out, as wide as the generation is big, so seen from straight
  // above no two orchids share a place. Around a ring, orchids sit at their
  // place in the band's order, so parents and children face the same way.
  // Null if nothing has a date.
  private byStrata(bands: number[][]): Plate[] | null {
    const years = this.g!.years;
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

    // Each generation's rings of dots: radii and how many each holds.
    const core = bands[0]?.length
      ? PACK * Math.sqrt(bands[0].length) + SPACING
      : SPACING;
    const starts = new Float64Array(bands.length + 1);
    const rings: { r: number; cap: number }[][] = [[]];
    let r = core;
    starts[0] = 0;
    for (let k = 1; k < bands.length; k++) {
      starts[k] = r;
      const gr: { r: number; cap: number }[] = [];
      for (let placed = 0; placed < bands[k].length; ) {
        const at = r + SPACING / 2 + gr.length * SPACING;
        const cap = Math.max(1, Math.floor((2 * Math.PI * at) / SPACING));
        gr.push({ r: at, cap });
        placed += cap;
      }
      rings.push(gr);
      r += gr.length ? gr.length * SPACING : EMPTY_YEAR;
    }
    starts[bands.length] = r;
    this.gens = { core, starts, outer: r };
    const edge = r + SPACING;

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
    let cored = 0;
    bands.forEach((band, generation) => {
      const fill = rings[generation].map(() => 0);
      const taken = rings[generation].map(({ cap }) => new Uint8Array(cap));
      band.forEach((i, k) => {
        const y = years[i];
        if (y === null) undated.push(i);
        else strata[Math.floor((y - start) / size)].push(i);
        const b = bOf(y);
        if (generation === 0) {
          const c = cored++;
          const a = c * GOLDEN;
          const radius = PACK * Math.sqrt(c + 0.5);
          this.put(i, b, radius * Math.cos(a), radius * Math.sin(a));
          return;
        }
        // To the ring with the most room left; on it, the free slot
        // nearest the orchid's place in the band.
        const gr = rings[generation];
        let pick = 0;
        for (let j = 1; j < gr.length; j++)
          if (fill[j] / gr[j].cap < fill[pick] / gr[pick].cap) pick = j;
        const { r: radius, cap } = gr[pick];
        fill[pick]++;
        const free = taken[pick];
        let slot = Math.round((k / Math.max(1, band.length)) * cap) % cap;
        while (free[slot]) slot = (slot + 1) % cap;
        free[slot] = 1;
        const a = (slot / cap) * 2 * Math.PI;
        this.put(i, b, radius * Math.cos(a), radius * Math.sin(a));
      });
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
      corners: this.circle(b, r),
      centre: this.place(b, 0, 0),
    };
  }

  private circle(b: number, r: number, points = ROUND) {
    return Array.from({ length: points }, (_, k) => {
      const a = (k / points) * 2 * Math.PI;
      return this.place(b, r * Math.cos(a), r * Math.sin(a));
    });
  }

  // Where `year`'s ring starts, in world units from a plate's centre.
  private yearR(year: number) {
    const t = this.time!;
    return t.starts[
      Math.max(0, Math.min(t.last - t.first + 1, year - t.first))
    ];
  }

  // The years with a darker ring, past the first year.
  private ringYears() {
    const t = this.time!;
    const out: number[] = [];
    for (
      let y = Math.ceil((t.first + 1) / MAJOR) * MAJOR;
      y <= t.last;
      y += MAJOR
    )
      out.push(y);
    return out;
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

  // Pixels per world unit at the tree's centre, before zoom, are the same
  // however far the camera stands: backing off (the top view) flattens
  // the perspective without shrinking the tree.
  private get focal() {
    return ((Math.min(this.w, this.h) || 600) * this.dist) / this.baseDist;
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
    // From the side, a tall stack may run up to three canvases past the
    // edges along it, to ride through, rather than shrink to a sliver: only
    // as far as it takes for its dots to be READABLE_DOT_PX wide. A stack
    // whose dots read already just fits.
    const side = !this.flat && this.ortho === 0;
    const vertical = this.orientation === 'vertical';
    const fitX = (this.w - 2 * pad) / Math.max(1, x1 - x0);
    const fitY = (this.h - 2 * pad) / Math.max(1, y1 - y0);
    const [fitAlong, fitAcross] = vertical ? [fitY, fitX] : [fitX, fitY];
    const readable = READABLE_DOT_PX / ((DOT * this.focal) / this.dist);
    const z = Math.min(
      maxFit,
      fitAcross,
      side ? Math.max(fitAlong, Math.min(3 * fitAlong, readable)) : fitAlong,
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

  // Straight down the generations, the first nearest: the plates collapse
  // into one disc. From far off, so nearer plates aren't drawn bigger.
  private topView() {
    return this.orientation === 'vertical'
      ? { yaw: this.yaw, pitch: Math.PI / 2, dist: this.baseDist * FLAT_DIST }
      : { yaw: -Math.PI / 2, pitch: 0, dist: this.baseDist * FLAT_DIST };
  }

  get canFlatten() {
    return !!(this.time || this.gens);
  }

  // Turns to look straight down the stack, every generation collapsed
  // into one disc of rings, or back to the stack.
  setFlat(on: boolean, animate = true) {
    // Before a graph, only noted: setGraph starts from the top then.
    if (on && this.g && !this.canFlatten) return;
    this.flat = on;
    this.cb.onFlat?.(on);
    if (!this.g || !this.w) {
      this.ortho = on ? 1 : 0;
      return;
    }
    const to = on ? this.topView() : this.sideView();
    // Where the camera ends up: frame the tree from there.
    const from = {
      ride: this.ride,
      ortho: this.ortho,
      yaw: this.yaw,
      pitch: this.pitch,
      dist: this.dist,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
    };
    this.ortho = on ? 1 : 0;
    this.ride = 0;
    this.yaw = to.yaw;
    this.pitch = to.pitch;
    this.dist = to.dist;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    const nodes = this.lit?.nodes ?? new Uint8Array(this.g.n).fill(1);
    this.frameNodes(nodes, false, this.lit ? MAX_FIT : 1.6);
    const end = {
      ...to,
      ride: 0,
      ortho: on ? 1 : 0,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
    };
    if (
      !animate ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      this.request();
      return;
    }
    Object.assign(this, from);
    cancelAnimationFrame(this.anim);
    const start = performance.now();
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const step = (now: number) => {
      const t = ease(Math.min(1, (now - start) / FLAT_MS));
      this.ortho = lerp(from.ortho, end.ortho, t);
      this.ride = lerp(from.ride, end.ride, t);
      this.yaw = lerp(from.yaw, end.yaw, t);
      this.pitch = lerp(from.pitch, end.pitch, t);
      this.dist = Math.exp(lerp(Math.log(from.dist), Math.log(end.dist), t));
      this.zoom = Math.exp(lerp(Math.log(from.zoom), Math.log(end.zoom), t));
      this.panX = lerp(from.panX, end.panX, t);
      this.panY = lerp(from.panY, end.panY, t);
      this.touch();
      this.draw();
      if (t < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  // A drag: along the stack, the eye rides up and down it (left and right
  // when horizontal); across it, the stack spins on its own axis, at the
  // zoom it's at. From the top, the picture moves, to look round the disc.
  private move(dx: number, dy: number) {
    if (this.flat || this.ortho > 0) {
      this.panX += dx;
      this.panY += dy;
      return;
    }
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

  // The top view stays put: only the disc button leaves it.
  private turn(dx: number, dy: number) {
    if (this.flat || this.ortho > 0) return;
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
    const rx = this.orientation === 'vertical' ? 0 : this.ride;
    const ry = this.orientation === 'vertical' ? this.ride : 0;
    for (let i = 0; i < g.n; i++) {
      const x = wx[i] - rx;
      const y = wy[i] - ry;
      const x1 = x * cyw + wz[i] * syw;
      const z1 = -x * syw + wz[i] * cyw;
      const y2 = y * cp + z1 * sp;
      const d = dist + (z1 * cp - y * sp);
      sd[i] = d;
      const s = f / (d + (dist - d) * this.ortho);
      ss[i] = s;
      sx[i] = cx + x1 * s;
      sy[i] = cy - y2 * s;
    }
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
    const s = (this.focal * this.zoom) / (d + (this.dist - d) * this.ortho);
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
    if (this.axis) this.axisTicks(true);

    // Plates far to near, each veiling what's behind it, with its dots.
    const order = this.plates
      .map((p) => ({ p, d: this.projectPoint(p.centre).d }))
      .sort((a, b) => b.d - a.d);
    const named: number[] = [];
    const plateFill = mixColor(theme.fg, theme.bg, 0.06);
    const timeline = this.arrangement === 'timeline';
    let ringsDrawn = false;
    for (const { p } of order) {
      if (p.bare) {
        this.dots(p.members, lit, named);
        continue;
      }
      const c = p.corners.map((q) => this.projectPoint(q));
      if (c.some((q) => q.d <= 0)) continue;
      ctx.beginPath();
      c.forEach((q, k) => (k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      // From the top, the plates are one disc: its outline and rings once,
      // under every dot, and no fills to grey it over.
      if (this.flat) {
        if (!ringsDrawn) {
          ctx.globalAlpha = 0.25;
          ctx.lineWidth = 1;
          ctx.strokeStyle = theme.fg;
          ctx.stroke();
          this.ringLines(p);
          ringsDrawn = true;
        }
        ctx.globalAlpha = 1;
        this.dots(p.members, lit, named);
        continue;
      }
      // One fill: the background, tinted, over most of what's behind. A
      // timeline's outlines only mark the years, faintly.
      if (timeline) {
        ctx.globalAlpha = 0.12;
      } else {
        ctx.fillStyle = plateFill;
        ctx.globalAlpha = 0.57;
        ctx.fill();
        ctx.globalAlpha = 0.25;
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = theme.fg;
      ctx.stroke();
      // A tall stack's rings wait until it's still.
      if (
        (this.time || this.gens) &&
        !(this.interacting && this.plates.length > 8)
      )
        this.ringLines(p);
      ctx.globalAlpha = 1;
      this.dots(p.members, lit, named);
    }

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
    // From the top the plates' names would sit on top of each other.
    if (this.flat || this.ortho > 0) this.nameBoxes.length = 0;
    else this.plateNames(order.map((o) => o.p));
    if (this.time) this.yearTicks();
    if (this.gens) this.genTicks();
    if (this.axis) this.axisTicks(false);
  }

  private ringLines(p: Plate) {
    if (this.time) this.yearLines(p);
    else if (this.gens) this.genLines(p);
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

  // A stratum's generation rings, each fading in as it gets room on screen.
  private genLines(p: Plate) {
    const t = this.gens!;
    const { ctx } = this;
    if (this.projectPoint(p.centre).d <= 0) return;
    const px = this.plateScale(p, t.outer);
    const n = t.starts.length - 1;
    const at = (k: number) => (k <= 0 ? 0 : k >= n ? t.outer : t.starts[k]);
    const paths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    for (let k = 1; k < n; k++) {
      const r = t.starts[k];
      const room = Math.min(r - at(k - 1), at(k + 1) - r) * px;
      const s = Math.min(
        4,
        Math.floor(((room - GEN_FADE[0]) / (GEN_FADE[1] - GEN_FADE[0])) * 4),
      );
      if (s <= 0) continue;
      const points = Math.max(24, Math.min(ROUND, Math.round((r * px) / 4)));
      const q = this.circle(p.b, r, points).map((v) => this.projectPoint(v));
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
  }

  // Generations along one radius of the newest stratum, in the middle of
  // each ring.
  private genTicks() {
    const t = this.gens!;
    const n = t.starts.length - 1;
    const labels: [string, number][] = [];
    for (let k = n - 1; k >= 1; k--)
      labels.push([ordinal(k), (t.starts[k] + t.starts[k + 1]) / 2]);
    labels.push(['Species', 0]);
    this.radiusLabels(t.outer, labels);
  }

  // Rings on a plate: every fifth year darker, every year between faint,
  // so a year lines up from plate to plate. They fade in as the rings
  // spread apart on screen, so from afar the plates stay clear.
  private yearLines(p: Plate) {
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
      const points = Math.max(24, Math.min(ROUND, Math.round((r * px) / 4)));
      const q = this.circle(p.b, r, points).map((v) => this.projectPoint(v));
      if (q.some((v) => v.d <= 0)) return;
      q.forEach((v, k) => (k ? path.lineTo(v.x, v.y) : path.moveTo(v.x, v.y)));
      path.closePath();
    };
    // How far in a ring has faded, from its room on screen: none below
    // `lo` pixels, all of it at `hi`.
    const step = (room: number, lo: number, hi: number) =>
      Math.min(4, Math.floor(((room * px - lo) / (hi - lo)) * 4));
    for (let k = 1; k < span; k++) {
      const year = t.first + k;
      const r = t.starts[k];
      if (year % MAJOR === 0) {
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
  }

  // The five-year rings' years on the last plate (the latest generation),
  // newest first, so the outer rings, where most orchids are, win.
  private yearTicks() {
    this.radiusLabels(
      this.time!.outer,
      this.ringYears()
        .reverse()
        .map((y) => [String(y), this.yearR(y)]),
    );
  }

  // Labels at radii along one radius of the last plate: the radius that's
  // longest on screen, so its rings are furthest apart. Where two would
  // overlap, the first wins.
  private radiusLabels(outer: number, labels: [string, number][]) {
    const p = this.plates[this.plates.length - 1];
    const q = this.plates[0];
    if (!p || !q) return;
    const { ctx, w, h } = this;
    const c = this.projectPoint(p.centre);
    const c0 = this.projectPoint(q.centre);
    let sx = c.x - c0.x;
    let sy = c.y - c0.y;
    const sl = Math.hypot(sx, sy) || 1;
    sx /= sl;
    sy /= sl;
    let best = 0;
    let bestScore = -Infinity;
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * 2 * Math.PI;
      const e = this.projectPoint(
        this.place(p.b, outer * Math.cos(a), outer * Math.sin(a)),
      );
      if (e.d <= 0) continue;
      const dx = e.x - c.x;
      const dy = e.y - c.y;
      const len = Math.hypot(dx, dy);
      // Longest first; then away from the other plates, then rightward,
      // clear of the plate names on the left.
      const score =
        len *
        (1 +
          0.15 * ((dx * sx + dy * sy) / (len || 1)) +
          0.1 * (dx / (len || 1)));
      if (score > bestScore) {
        bestScore = score;
        best = a;
      }
    }

    ctx.font = `12px ${this.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    const taken: number[][] = [];
    const label = (text: string, r: number) => {
      const s = this.projectPoint(
        this.place(p.b, r * Math.cos(best), r * Math.sin(best)),
      );
      if (s.d <= 0 || s.x < 0 || s.x > w || s.y < 0 || s.y > h) return;
      const tw = ctx.measureText(text).width / 2 + 3;
      if (
        taken.some(
          ([x, y]) => Math.abs(x - s.x) < tw * 2 + 6 && Math.abs(y - s.y) < 14,
        ) ||
        this.nameBoxes.some(
          (b) =>
            b.x0 < s.x + tw &&
            s.x - tw < b.x1 &&
            b.y0 < s.y + 8 &&
            s.y - 8 < b.y1,
        )
      )
        return;
      taken.push([s.x, s.y]);
      ctx.strokeStyle = this.theme.bg;
      ctx.fillStyle = this.theme.fg;
      ctx.strokeText(text, s.x, s.y);
      ctx.fillText(text, s.x, s.y);
    };
    for (const [text, r] of labels) label(text, r);
  }

  // A timeline's year ticks: straight lines across the trunk through its
  // axis, each named with its year, as many as fit TICK_PX apart on
  // screen. Lines are drawn behind the orchids, names over everything.
  private axisTicks(lines: boolean) {
    const a = this.axis!;
    const { ctx, w, h } = this;
    const at = (y: number) => this.projectPoint(this.place(a.b(y), 0, 0));
    const p0 = at(a.first);
    const p1 = at(a.last);
    if (p0.d <= 0 || p1.d <= 0) return;
    const span = Math.max(1, a.last - a.first);
    const perYear = Math.hypot(p1.x - p0.x, p1.y - p0.y) / span;
    if (perYear <= 0) return;
    const step = TICK_STEPS.find((s) => s * perYear >= TICK_PX);
    if (!step) return;
    // Across the trunk on screen: square to the axis.
    const dx = (p1.x - p0.x) / (perYear * span);
    const dy = (p1.y - p0.y) / (perYear * span);
    const nx = -dy;
    const ny = dx;
    // Names at the end to the left or, for an upright line, below.
    const sign = Math.abs(nx) > 0.3 ? (nx > 0 ? -1 : 1) : ny > 0 ? 1 : -1;

    if (lines) {
      ctx.beginPath();
    } else {
      ctx.font = `12px ${this.fontFamily}`;
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = this.theme.bg;
      ctx.fillStyle = this.theme.fg;
    }
    for (let y = Math.ceil(a.first / step) * step; y <= a.last; y += step) {
      const c = at(y);
      if (c.d <= 0) continue;
      // Half the line: the widest year's reach on screen, and a little.
      const e = this.projectPoint(this.place(a.b(y), a.reach, 0));
      const f = this.projectPoint(this.place(a.b(y), 0, a.reach));
      const half =
        Math.max(
          Math.hypot(e.x - c.x, e.y - c.y),
          Math.hypot(f.x - c.x, f.y - c.y),
        ) + TICK_OVERHANG;
      const x0 = c.x - nx * half;
      const y0 = c.y - ny * half;
      const x1 = c.x + nx * half;
      const y1 = c.y + ny * half;
      if (Math.max(x0, x1) < 0 || Math.min(x0, x1) > w) continue;
      if (Math.max(y0, y1) < 0 || Math.min(y0, y1) > h) continue;
      if (lines) {
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        continue;
      }
      const ex = c.x + sign * nx * (half + 6);
      const ey = c.y + sign * ny * (half + 6);
      ctx.textAlign =
        Math.abs(nx) > 0.3 ? (sign * nx < 0 ? 'right' : 'left') : 'center';
      const text = String(y);
      ctx.strokeText(text, ex, ey + (Math.abs(nx) > 0.3 ? 0 : sign * 6));
      ctx.fillText(text, ex, ey + (Math.abs(nx) > 0.3 ? 0 : sign * 6));
    }
    if (lines) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = mixColor(this.theme.fg, this.theme.bg, 0.25);
      ctx.stroke();
    }
  }

  // Dots, one path per kind; those outside the lineage faded. Big enough
  // dots are added to `named`.
  private dots(members: number[], lit: Lineage | null, named: number[] | null) {
    const { ctx, sx, sy, sd, ss, w, h } = this;
    const g = this.g!;
    if (lit) members = members.filter((i) => lit.nodes[i]);
    KINDS.forEach((kind, ki) => {
      const path = new Path2D();
      let any = false;
      for (const i of members) {
        if (g.kinds[i] !== ki || sd[i] <= 0) continue;
        const r = this.dotR(i);
        if (sx[i] < -r || sx[i] > w + r || sy[i] < -r || sy[i] > h + r)
          continue;
        any = true;
        // Round once still; while moving, small dots go square, which
        // is many times quicker to fill by the ten thousand.
        if (r >= (this.interacting ? MOVING_ROUND_PX : 1.5)) {
          path.moveTo(sx[i] + r, sy[i]);
          path.arc(sx[i], sy[i], r, 0, 2 * Math.PI);
        } else {
          const q = Math.max(0.75, r);
          path.rect(sx[i] - q, sy[i] - q, 2 * q, 2 * q);
        }
        if (named && DOT * ss[i] >= MIN_NAMED_DOT && named.length < MAX_NAMES)
          named.push(i);
      }
      if (!any) return;
      ctx.fillStyle = KIND_COLORS[kind];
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
      const hole = Math.min(r * 0.55, r - 1.5);
      holes.moveTo(sx[i] + hole, sy[i]);
      holes.arc(sx[i], sy[i], hole, 0, 2 * Math.PI);
    }
    if (any) {
      ctx.fillStyle = this.theme.bg;
      ctx.fill(holes);
    }
  }

  // A dot's radius on screen, in pixels.
  private dotR(i: number) {
    const r = (DOT / 2) * this.ss[i];
    return this.arrangement === 'grid' ? Math.min(r, MAX_DOT_PX / 2) : r;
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
      Math.max(3, this.dotR(i)) + width / 2,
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
        if (g.kinds[i] <= 1 !== italic || this.sd[i] <= 0) continue;
        const text = fitText(ctx, g.epithets[i], 140);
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
      if (p.label === '') continue;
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
