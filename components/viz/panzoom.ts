// A plain 2D canvas that pans and zooms, for the breeder network's map and
// timeline and the genus tree's timeline. The view draws in world units
// through `view` (screen = world × k + offset); the canvas finds what's
// under the pointer through `pick`, in screen pixels.
//
// Drag to pan, wheel or pinch to zoom; a click picks. With `xOnly`, only
// the x axis pans and zooms (a timeline's years).

export type View = { k: number; x: number; y: number; ky: number; yOff: number };

type Options = {
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  pick: (sx: number, sy: number) => number;
  onHover: (i: number | null, sx: number, sy: number) => void;
  onSelect: (i: number | null) => void;
  xOnly?: boolean;
};

const CLICK_SLOP = 4;
const MAX_ZOOM = 60;

export class PanZoomCanvas {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private opt: Options;
  w = 0;
  h = 0;
  private dpr = 1;
  // x and y scale apart, so a timeline can zoom its years alone.
  view: View = { k: 1, x: 0, y: 0, ky: 1, yOff: 0 };
  private minK = 0.05;
  private maxK = 100;
  private frame = 0;
  private anim = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; dragged: boolean } | null = null;
  private pinch: { d: number; k: number } | null = null;
  private resizeObserver: ResizeObserver;
  // While moving: for views that draw less until still.
  moving = false;
  private idle = 0;
  onResize: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, opt: Options) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.opt = opt;
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('pointerleave', this.onLeave);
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
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onUp);
    c.removeEventListener('pointerleave', this.onLeave);
    c.removeEventListener('wheel', this.onWheel);
  }

  // World to screen.
  sx = (wx: number) => wx * this.view.k + this.view.x;
  sy = (wy: number) =>
    this.opt.xOnly
      ? wy * this.view.ky + this.view.yOff
      : wy * this.view.k + this.view.y;

  // Frames the world box [x0, x1] × [y0, y1] with `pad` pixels round it.
  // With xOnly, y fills the height as given.
  fit(x0: number, x1: number, y0: number, y1: number, pad = 24, animate = false) {
    if (!this.w || !this.h) return;
    const kx = (this.w - 2 * pad) / Math.max(1e-6, x1 - x0);
    const ky = (this.h - 2 * pad) / Math.max(1e-6, y1 - y0);
    const k = this.opt.xOnly ? kx : Math.min(kx, ky);
    const to: View = {
      k,
      x: this.w / 2 - ((x0 + x1) / 2) * k,
      y: this.h / 2 - ((y0 + y1) / 2) * k,
      ky,
      yOff: pad - y0 * ky,
    };
    // Out a little past the whole, or for years, no further than all of them.
    this.minK = this.opt.xOnly ? k : k * 0.3;
    this.maxK = k * MAX_ZOOM;
    this.go(to, animate);
  }

  zoomBy(f: number) {
    this.zoomAt(this.w / 2, this.h / 2, f, true);
  }

  private go(to: View, animate: boolean) {
    cancelAnimationFrame(this.anim);
    if (!animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.view = to;
      this.request();
      return;
    }
    const from = { ...this.view };
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 300);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      this.view = {
        k: from.k * (to.k / from.k) ** e,
        x: from.x + (to.x - from.x) * e,
        y: from.y + (to.y - from.y) * e,
        ky: from.ky + (to.ky - from.ky) * e,
        yOff: from.yOff + (to.yOff - from.yOff) * e,
      };
      this.draw();
      if (t < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  private zoomAt(px: number, py: number, f: number, animate = false) {
    const k = Math.min(this.maxK, Math.max(this.minK, this.view.k * f));
    const g = k / this.view.k;
    this.touch();
    this.go(
      {
        ...this.view,
        k,
        x: px - (px - this.view.x) * g,
        y: this.opt.xOnly ? this.view.y : py - (py - this.view.y) * g,
      },
      animate,
    );
  }

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(r.width);
    const h = Math.round(r.height);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (this.onResize) this.onResize();
    this.draw();
  }

  request() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  draw() {
    const { ctx, dpr, w, h } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (w && h) this.opt.draw(ctx, w, h);
  }

  private touch() {
    this.moving = true;
    clearTimeout(this.idle);
    this.idle = window.setTimeout(() => {
      this.moving = false;
      this.request();
    }, 150);
  }

  private local(e: PointerEvent | WheelEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private hover = -1;
  private setHover(i: number, x: number, y: number) {
    this.canvas.style.cursor = this.press?.dragged ? 'grabbing' : i >= 0 ? 'pointer' : 'grab';
    if (i === this.hover) return;
    this.hover = i;
    this.opt.onHover(i < 0 ? null : i, x, y);
  }

  private onDown = (e: PointerEvent) => {
    const p = this.local(e);
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 1) this.press = { ...p, dragged: false };
    else if (this.pointers.size === 2) {
      const [a, b] = Array.from(this.pointers.values());
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.view.k };
      if (this.press) this.press.dragged = true;
    }
  };

  private onMove = (e: PointerEvent) => {
    const p = this.local(e);
    const prev = this.pointers.get(e.pointerId);
    if (!prev) {
      this.setHover(this.opt.pick(p.x, p.y), p.x, p.y);
      return;
    }
    this.pointers.set(e.pointerId, p);
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = Array.from(this.pointers.values());
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (this.pinch.k * d) / this.pinch.d / this.view.k);
      return;
    }
    if (!this.press) return;
    if (!this.press.dragged && Math.hypot(p.x - this.press.x, p.y - this.press.y) < CLICK_SLOP)
      return;
    this.press.dragged = true;
    this.view = {
      ...this.view,
      x: this.view.x + p.x - prev.x,
      y: this.opt.xOnly ? this.view.y : this.view.y + p.y - prev.y,
    };
    this.setHover(-1, 0, 0);
    this.touch();
    this.request();
  };

  private onUp = (e: PointerEvent) => {
    const p = this.local(e);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 0) {
      if (this.press && !this.press.dragged && e.type === 'pointerup') {
        const i = this.opt.pick(p.x, p.y);
        this.opt.onSelect(i < 0 ? null : i);
      }
      this.press = null;
      this.setHover(this.opt.pick(p.x, p.y), p.x, p.y);
    }
  };

  private onLeave = () => {
    if (!this.pointers.size) this.setHover(-1, 0, 0);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = this.local(e);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.h : 1;
    this.setHover(-1, 0, 0);
    this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0015)));
  };
}
