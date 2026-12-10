// A force-directed layout for the breeder map: linked breeders pull
// together, every breeder pushes the rest away (Barnes–Hut, so the push
// costs n log n), and a weak pull keeps the whole centred. Run a few ticks
// a frame, so the map settles in view.

export type ForceLinks = {
  a: Int32Array;
  b: Int32Array;
  // 0 to 1: how strongly each pair pulls, from its crosses.
  w: Float32Array;
};

const THETA2 = 0.81; // Barnes–Hut opening angle, squared
const CHARGE = -40;
const LINK_DISTANCE = 24;
const GRAVITY = 0.04;
const DECAY = 0.6; // velocity kept each tick
const ALPHA_MIN = 0.002;
const ALPHA_DECAY = 1 - ALPHA_MIN ** (1 / 300);

type Quad = {
  x0: number;
  y0: number;
  size: number;
  // Centre of charge and total charge of what's inside.
  cx: number;
  cy: number;
  q: number;
  leaf: number; // a node, or -1
  kids: (Quad | null)[] | null;
};

export class ForceLayout {
  n: number;
  x: Float32Array;
  y: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private charge: Float32Array;
  private links: ForceLinks;
  private strength: Float32Array;
  private bias: Float32Array;
  alpha = 1;

  // `size[i]` makes a big node push harder, so hubs get room.
  constructor(n: number, links: ForceLinks, size: Float32Array, init: (i: number) => [number, number]) {
    this.n = n;
    this.links = links;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.charge = Float32Array.from(size, (s) => CHARGE * (1 + s));
    for (let i = 0; i < n; i++) [this.x[i], this.y[i]] = init(i);
    // As d3 does: a link pulls each end by its share of their links, so
    // hubs aren't dragged about by every one.
    const deg = new Int32Array(n);
    for (let e = 0; e < links.a.length; e++) {
      deg[links.a[e]]++;
      deg[links.b[e]]++;
    }
    this.strength = Float32Array.from(
      { length: links.a.length },
      (_, e) => (0.3 + 0.7 * links.w[e]) / Math.min(deg[links.a[e]], deg[links.b[e]]),
    );
    this.bias = Float32Array.from(
      { length: links.a.length },
      (_, e) => deg[links.a[e]] / (deg[links.a[e]] + deg[links.b[e]]),
    );
  }

  get done() {
    return this.alpha < ALPHA_MIN;
  }

  tick(count = 1) {
    for (let t = 0; t < count && !this.done; t++) this.step();
  }

  private step() {
    const { n, x, y, vx, vy, alpha } = this;
    // Links: towards their rest length.
    const { a, b } = this.links;
    for (let e = 0; e < a.length; e++) {
      const i = a[e];
      const j = b[e];
      let dx = x[j] + vx[j] - x[i] - vx[i] || 1e-3;
      let dy = y[j] + vy[j] - y[i] - vy[i] || 1e-3;
      const l = Math.hypot(dx, dy);
      const f = ((l - LINK_DISTANCE) / l) * alpha * this.strength[e];
      dx *= f;
      dy *= f;
      const bj = this.bias[e];
      vx[j] -= dx * bj;
      vy[j] -= dy * bj;
      vx[i] += dx * (1 - bj);
      vy[i] += dy * (1 - bj);
    }
    // Charge, through a quadtree.
    const root = this.build();
    for (let i = 0; i < n; i++) this.push(root, i, alpha);
    // Gravity, then move.
    for (let i = 0; i < n; i++) {
      vx[i] -= x[i] * GRAVITY * alpha;
      vy[i] -= y[i] * GRAVITY * alpha;
      vx[i] *= DECAY;
      vy[i] *= DECAY;
      x[i] += vx[i];
      y[i] += vy[i];
    }
    this.alpha += (0 - this.alpha) * ALPHA_DECAY;
  }

  private build(): Quad {
    const { n, x, y } = this;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      x0 = Math.min(x0, x[i]);
      y0 = Math.min(y0, y[i]);
      x1 = Math.max(x1, x[i]);
      y1 = Math.max(y1, y[i]);
    }
    const size = Math.max(x1 - x0, y1 - y0, 1) * 1.0001;
    const root = quad(x0, y0, size);
    for (let i = 0; i < n; i++) this.insert(root, i, 0);
    this.sum(root);
    return root;
  }

  private insert(q: Quad, i: number, depth: number) {
    if (!q.kids && q.leaf < 0 && q.q === 0) {
      q.leaf = i;
      q.q = 1; // occupied; summed later
      return;
    }
    if (!q.kids) {
      // Split; nodes at one spot (or too deep) stay together as one.
      if (depth > 24) return;
      const old = q.leaf;
      q.kids = [null, null, null, null];
      q.leaf = -1;
      if (old >= 0) this.into(q, old, depth);
    }
    this.into(q, i, depth);
  }

  private into(q: Quad, i: number, depth: number) {
    const h = q.size / 2;
    const right = this.x[i] >= q.x0 + h ? 1 : 0;
    const down = this.y[i] >= q.y0 + h ? 1 : 0;
    const k = right + 2 * down;
    let kid = q.kids![k];
    if (!kid) kid = q.kids![k] = quad(q.x0 + right * h, q.y0 + down * h, h);
    this.insert(kid, i, depth + 1);
  }

  private sum(q: Quad): void {
    if (!q.kids) {
      if (q.leaf >= 0) {
        q.q = this.charge[q.leaf];
        q.cx = this.x[q.leaf];
        q.cy = this.y[q.leaf];
      } else q.q = 0;
      return;
    }
    let total = 0;
    let cx = 0;
    let cy = 0;
    for (const kid of q.kids) {
      if (!kid) continue;
      this.sum(kid);
      total += kid.q;
      cx += kid.cx * kid.q;
      cy += kid.cy * kid.q;
    }
    q.q = total;
    q.cx = total ? cx / total : q.x0;
    q.cy = total ? cy / total : q.y0;
  }

  private push(q: Quad, i: number, alpha: number) {
    if (!q.q) return;
    const dx = q.cx - this.x[i];
    const dy = q.cy - this.y[i];
    let d2 = dx * dx + dy * dy;
    if (q.kids && (q.size * q.size) / Math.max(d2, 1e-6) >= THETA2) {
      for (const kid of q.kids) if (kid) this.push(kid, i, alpha);
      return;
    }
    if (q.leaf === i) return;
    if (d2 < 1) d2 = 1;
    const f = (q.q * alpha) / d2;
    this.vx[i] += dx * f;
    this.vy[i] += dy * f;
  }
}

const quad = (x0: number, y0: number, size: number): Quad => ({
  x0,
  y0,
  size,
  cx: 0,
  cy: 0,
  q: 0,
  leaf: -1,
  kids: null,
});
