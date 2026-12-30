// Застывшая падающая звезда для спокойного вида.
const STILL = { still: true, x: 0.42, y: 0.03, side: 1 };
const between = (a, b) => a + Math.random() * (b - a);

/** Небо: при открытии звёзды складываются в логотип и разлетаются, дальше изредка падает звезда. */
export class Sky {
  constructor(canvas, calm) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.calm = calm;
    this.stars = Array.from({ length: 130 }, () => ({ x: Math.random(), y: Math.random() ** 1.3, r: between(0.5, 1.7), a: between(0.25, 0.95) }));
    this.recolor();
    new ResizeObserver(() => this.fit()).observe(canvas);
    // После возвращения на вкладку небо не должно доигрывать пропущенное.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.settle(); });
    this.began = document.documentElement.classList.contains('intro') ? performance.now() : -Infinity;
    this.meteor = null;
    // Небо сдвигается за курсором: крупные звёзды ближе, поэтому сильнее.
    this.aim = [0, 0];
    this.at = [0, 0];
    addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || this.calm.matches || scrollY > this.height) return;
      this.aim = [e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5];
      this.run();
    }, { passive: true });
    this.wait();
    calm.addEventListener('change', () => this.settle());
  }
  recolor() {
    this.color = getComputedStyle(document.documentElement).getPropertyValue('--star').trim();
    if (this.width) this.paint(performance.now());
  }
  fit() {
    const d = Math.min(devicePixelRatio, 2);
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.width * d);
    this.canvas.height = Math.round(this.height * d);
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
    this.run();
  }
  settle() {
    this.meteor = null;
    this.began = -Infinity;
    this.run();
  }
  run() {
    this.frame ||= requestAnimationFrame((t) => {
      this.frame = 0;
      this.at = this.at.map((v, i) => v + (this.aim[i] - v) * 0.07);
      const moving = Math.abs(this.aim[0] - this.at[0]) + Math.abs(this.aim[1] - this.at[1]) > 0.002;
      this.paint(t);
      if (moving || this.meteor || t - this.began < 1900) this.run();
    });
  }
  wait() {
    setTimeout(() => {
      if (!document.hidden && !this.calm.matches && scrollY < innerHeight) {
        const side = Math.random() < 0.5 ? 1 : -1;
        this.meteor = { t: performance.now(), x: side > 0 ? between(0, 0.6) : between(0.4, 1), y: between(0, 0.25), side };
        this.run();
      }
      this.wait();
    }, between(3500, 9000));
  }
  /** Точка на краю логотипа, те же пропорции, что у значка Nova. */
  edge(i, n, size) {
    const at = (i / n) * 4;
    const turn = (Math.floor(at) * Math.PI) / 2;
    const t = at % 1;
    const [x, y] = [2 * t * (1 - t) * 0.107 + t * t, -((1 - t) ** 2) - 2 * t * (1 - t) * 0.107];
    return [(x * Math.cos(turn) - y * Math.sin(turn)) * size, (x * Math.sin(turn) + y * Math.cos(turn)) * size];
  }
  paint(now) {
    const { ctx, width: w, height: h } = this;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = this.color;
    const p = (now - this.began) / 1900;
    // Собрались к 45 %, держатся, с 62 % разлетаются по местам.
    const ease = (v) => 1 - (1 - Math.max(0, Math.min(1, v))) ** 3;
    const pull = p < 0 || p >= 1 ? 0 : ease(p / 0.45) * (1 - ease((p - 0.62) / 0.38));
    const [cx, cy, size] = [w / 2, Math.min(h, innerHeight) * 0.45, Math.min(w, innerHeight) * 0.26];
    this.stars.forEach((s, i) => {
      const [ex, ey] = this.edge(i, this.stars.length, size);
      const [sx, sy] = [s.x * w - this.at[0] * s.r * 26, s.y * h - this.at[1] * s.r * 26];
      const x = sx + (cx + ex - sx) * pull;
      const y = sy + (cy + ey - sy) * pull;
      ctx.globalAlpha = s.a + (1 - s.a) * pull;
      ctx.beginPath();
      ctx.arc(x, y, s.r * (1 + pull * 0.5), 0, 7);
      ctx.fill();
    });
    const m = this.meteor ?? (this.calm.matches ? STILL : null);
    if (m) {
      const t = m.still ? 0.5 : (now - m.t) / 900;
      if (t >= 1) this.meteor = null;
      else if (t > 0) {
        const [x, y] = [m.x * w + m.side * t * 420, m.y * h + t * 230];
        const tail = ctx.createLinearGradient(x, y, x - m.side * 130, y - 71);
        tail.addColorStop(0, this.color);
        tail.addColorStop(1, 'transparent');
        ctx.globalAlpha = Math.sin(t * Math.PI);
        ctx.strokeStyle = tail;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - m.side * 130, y - 71);
        ctx.stroke();
        // Светящаяся голова.
        const head = ctx.createRadialGradient(x, y, 0, x, y, 9);
        head.addColorStop(0, this.color);
        head.addColorStop(0.22, `color-mix(in srgb, ${this.color} 45%, transparent)`);
        head.addColorStop(1, 'transparent');
        ctx.fillStyle = head;
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, 7);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}
