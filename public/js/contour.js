const ROOM = 14;
const RADIUS = 13;
const STEP = 2;

/** Рисует спектр вокруг вкладки. По мотивам src/renderer/shared/contour.ts из Nova. */
export class Contour {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.style = 'wave';
    this.level = [];
    this.busy = false;
    this.recolor();
    new ResizeObserver(() => this.fit()).observe(canvas);
  }
  recolor() {
    this.accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  }
  fit() {
    const d = devicePixelRatio;
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight];
    this.canvas.width = Math.round(w * d);
    this.canvas.height = Math.round(h * d);
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
    // Точки контура и направление наружу, начиная с середины нижнего края.
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const [l, t, r, b, q] = [ROOM, ROOM, w - ROOM, h - ROOM, RADIUS];
    path.setAttribute('d', `M${w / 2} ${b}H${l + q}A${q} ${q} 0 0 1 ${l} ${b - q}V${t + q}A${q} ${q} 0 0 1 ${l + q} ${t}H${r - q}A${q} ${q} 0 0 1 ${r} ${t + q}V${b - q}A${q} ${q} 0 0 1 ${r - q} ${b}Z`);
    const total = path.getTotalLength();
    const count = Math.floor(total / STEP);
    this.points = Array.from({ length: count }, (_, i) => {
      const at = (i / count) * total;
      const [p, a, z] = [path.getPointAtLength(at), path.getPointAtLength(Math.max(0, at - 1)), path.getPointAtLength(Math.min(total, at + 1))];
      const len = Math.hypot(z.x - a.x, z.y - a.y) || 1;
      return { x: p.x, y: p.y, nx: (z.y - a.y) / len * -1, ny: (z.x - a.x) / len };
    });
    // По часовой стрелке от низа: наружу значит от центра.
    for (const p of this.points) if ((p.x - w / 2) * p.nx + (p.y - h / 2) * p.ny < 0) [p.nx, p.ny] = [-p.nx, -p.ny];
  }
  /** bands: громкость полос от 0 до 1, от басов к высоким. */
  draw(bands) {
    const { ctx, canvas, points, level } = this;
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    bands.forEach((v, i) => (level[i] = Math.max(v, (level[i] ?? 0) * 0.86)));
    const loud = Math.max(...level);
    this.busy = loud > 0.02;
    if (!this.busy || !points) return;
    const n = points.length;
    const amp = (i) => {
      // Слева и справа одинаково: басы внизу, высокие сверху.
      const at = (1 - Math.abs((2 * i) / n - 1)) * (level.length - 1);
      const k = Math.floor(at);
      return level[k] + ((level[k + 1] ?? level[k]) - level[k]) * (at - k);
    };
    const bass = (level[0] + level[1] + level[2]) / 3;
    const now = performance.now() / 1000;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.shadowColor = this.accent;
    ctx.globalAlpha = Math.min(1, 0.25 + loud);
    if (this.style === 'bars') {
      ctx.strokeStyle = this.accent;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < n; i += 3) {
        const p = points[i];
        const d = 1 + amp(i) * 11;
        ctx.moveTo(p.x + p.nx, p.y + p.ny);
        ctx.lineTo(p.x + p.nx * d, p.y + p.ny * d);
      }
      ctx.stroke();
      return this.reset();
    }
    const pulse = this.style === 'pulse';
    const at = (i) => {
      const p = points[i % n];
      const d = pulse ? 1 : 1 + amp(i % n) * 10 * (0.72 + 0.28 * Math.sin((i % n) * 0.31 + now * 9));
      return [p.x + p.nx * d, p.y + p.ny * d];
    };
    ctx.lineWidth = pulse ? 1.2 + bass * 4 : 2;
    ctx.shadowBlur = (pulse ? 6 + bass * 16 : 5) * devicePixelRatio;
    if (this.style === 'rainbow') {
      const g = ctx.createConicGradient(now * 0.8, canvas.clientWidth / 2, canvas.clientHeight / 2);
      for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `hsl(${i * 45} 90% 66%)`);
      ctx.strokeStyle = g;
      ctx.shadowBlur = 0;
    } else ctx.strokeStyle = this.accent;
    ctx.beginPath();
    for (let i = 0; i < n; i++) ctx.lineTo(...at(i));
    ctx.closePath();
    ctx.stroke();
    this.reset();
  }
  reset() {
    this.ctx.shadowBlur = 0;
    this.ctx.globalAlpha = 1;
  }
}
