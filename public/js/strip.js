// The activity chart. Blocked lookups rise above the line and allowed ones hang below it, on the same scale.
// Slide a finger along it to read one moment.
const HOUR = 3600e3, SPAN = { hour: { step: 40e3, bins: 90 }, day: { step: HOUR, bins: 24 } };

export class Strip {
  constructor(canvas, onPick) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.onPick = onPick;
    this.mode = 'hour'; this.data = []; this.shown = []; this.base = 0; this.unit = 0; this.mid = 0; this.picked = -1; this.raf = 0;
    const calm = matchMedia('(prefers-reduced-motion: reduce)'), dark = matchMedia('(prefers-color-scheme: dark)');
    this.calm = () => calm.matches;
    this.recolor = () => { this.colors = null; this.draw(); };
    dark.addEventListener('change', this.recolor); this.dark = dark;
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(canvas);
    const at = (e) => { const r = canvas.getBoundingClientRect(); return Math.min(this.data.length - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * this.data.length))); };
    canvas.addEventListener('pointerdown', (e) => { this.down = true; this.pick(at(e)); });
    canvas.addEventListener('pointermove', (e) => { if (this.down || e.pointerType === 'mouse') this.pick(at(e)); });
    canvas.addEventListener('pointerup', () => { this.down = false; });
    canvas.addEventListener('pointercancel', () => { this.down = false; this.pick(-1); });
    canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !e.relatedTarget?.closest?.('.act')) this.pick(-1); });
    canvas.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (d) { e.preventDefault(); this.pick(Math.min(this.data.length - 1, Math.max(0, (this.picked < 0 ? this.data.length : this.picked) + d))); } else if (e.key === 'Escape') this.pick(-1);
    });
  }
  destroy() { this.ro.disconnect(); this.dark.removeEventListener('change', this.recolor); cancelAnimationFrame(this.raf); this.raf = 0; this.dead = true; }

  /** events: [time, blocked?] for the last hour. hours: [{ h, n, stopped }] for the last day. */
  set(mode, events, hours) {
    const { step, bins } = SPAN[mode], now = Date.now(), base = Math.floor(now / step) - bins + 1;
    const data = Array.from({ length: bins }, (_, i) => ({ from: (base + i) * step, to: Math.min(now, (base + i + 1) * step), s: 0, p: 0 }));
    if (mode === 'hour') for (const [t, s] of events) { const b = data[Math.min(bins - 1, Math.floor(t / step) - base)]; if (b) b[s ? 's' : 'p']++; }
    else for (const x of hours) { const b = data[x.h - base]; if (b) { b.s = x.stopped; b.p = x.n - x.stopped; } }
    if (mode !== this.mode || this.shown.length !== bins) { this.shown = data.map(() => ({ s: 0, p: 0 })); this.unit = 0; if (this.picked >= 0) this.pick(-1); }
    else for (let k = Math.min(bins, base - this.base); k > 0; k--) { this.shown.shift(); this.shown.push({ s: 0, p: 0 }); if (this.picked >= 0) this.pick(this.picked - 1); }
    this.mode = mode; this.base = base; this.data = data;
    if (this.picked >= 0) this.onPick(data[this.picked], this.x(this.picked));
    this.run();
  }
  get span() { return this.data.length ? [this.data[0].from, Date.now()] : null; }
  x(i) { return (i + 0.5) / this.data.length * this.w; }
  pick(i) { if (i === this.picked) return; this.picked = i; this.onPick(i < 0 ? null : this.data[i], i < 0 ? 0 : this.x(i)); this.draw(); }

  size() {
    const r = this.c.getBoundingClientRect(), d = Math.min(3, devicePixelRatio || 1);
    if (!r.width) return;
    this.w = r.width; this.h = r.height; this.d = d; this.c.width = Math.round(r.width * d); this.c.height = Math.round(r.height * d);
    this.run();
  }
  /** Moves what is drawn towards the real numbers, then stops. */
  run() {
    if (this.raf || this.dead) return;
    let last = 0;
    const tick = (t) => {
      this.raf = 0;
      if (!this.w) return;
      const k = this.calm() ? 1 : 1 - Math.exp(-Math.min(50, last ? t - last : 16) / 85); last = t;
      // the line sits where both sides just fit, so the tallest bars use the whole height
      const top = Math.max(1, ...this.data.map((b) => b.s)), low = Math.max(1, ...this.data.map((b) => b.p));
      const line = this.h * Math.min(0.6, Math.max(0.24, top / (top + low))), want = Math.min((line - 4) / top, (this.h - line - 4) / low, this.mode === 'hour' ? 11 : 16);
      let moving = false;
      const ease = (a, b, close) => { const v = a + (b - a) * k; if (Math.abs(b - v) > close) { moving = true; return v; } return b; };
      this.unit = this.unit ? ease(this.unit, want, want / 400) : want; this.mid = this.mid ? ease(this.mid, line, 0.4) : line;
      this.data.forEach((b, i) => { const x = this.shown[i]; x.s = ease(x.s, b.s, 0.02); x.p = ease(x.p, b.p, 0.02); });
      this.draw();
      if (moving) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  draw() {
    const { g, w, h, d } = this;
    if (!w || !this.data.length) return;
    this.colors ??= (() => { const s = getComputedStyle(this.c), v = (n) => s.getPropertyValue(n).trim(); return { stop: v('--stop'), pass: v('--pass'), rule: v('--rule') }; })();
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    const col = w / this.data.length, bar = Math.min(24, Math.max(2, col - (this.mode === 'hour' ? 1.6 : 4))), mid = Math.round(this.mid || h * 0.4), r = Math.min(bar / 2, 4);
    g.fillStyle = this.colors.rule; g.fillRect(0, mid - 0.5, w, 1);
    this.shown.forEach((b, i) => {
      const x = Math.round((i * col + (col - bar) / 2) * d) / d;
      g.globalAlpha = this.picked < 0 || this.picked === i ? 1 : 0.32;
      const up = b.s > 0.02 ? Math.max(3, b.s * this.unit) : 0, down = b.p > 0.02 ? Math.max(3, b.p * this.unit) : 0;
      if (up) { g.fillStyle = this.colors.stop; g.beginPath(); g.roundRect(x, mid - 1 - up, bar, up, [r, r, 0, 0]); g.fill(); }
      if (down) { g.fillStyle = this.colors.pass; g.beginPath(); g.roundRect(x, mid + 1, bar, down, [0, 0, r, r]); g.fill(); }
    });
    g.globalAlpha = 1;
  }
}
