// 2D overlay effects drawn above the 3D canvas: the neon swipe trail,
// small sparkles when a piece sticks to the magnet, and win confetti.

import { COLORS } from './config.js';

export class Fx {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 360;
    this.height = 640;
    this.dpr = 1;
    this.color = '#17d2ea';
    this.points = [];
    this.drawing = false;
    this.trailAlpha = 0;
    this.sparks = [];
    this.confettiBits = [];
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
  }

  local(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  setColor(css) {
    this.color = css;
  }

  strokeStart(clientX, clientY) {
    this.points = [this.local(clientX, clientY)];
    this.drawing = true;
    this.trailAlpha = 1;
  }

  strokeMove(clientX, clientY) {
    if (!this.drawing) return;
    const p = this.local(clientX, clientY);
    const last = this.points[this.points.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) < 2) return;
    this.points.push(p);
    if (this.points.length > 600) this.points.shift();
  }

  strokeEnd() {
    this.drawing = false;
  }

  burst(clientX, clientY, css) {
    const { x, y } = this.local(clientX, clientY);
    const unit = this.width / 36;
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2 + Math.random() * 0.5;
      const speed = unit * (6 + Math.random() * 7);
      this.sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        ttl: 0.35 + Math.random() * 0.15,
        size: unit * (0.25 + Math.random() * 0.3),
        css,
      });
    }
  }

  confetti() {
    const palette = Object.values(COLORS);
    const unit = this.width / 36;
    for (let i = 0; i < 150; i++) {
      this.confettiBits.push({
        x: this.width * (0.1 + Math.random() * 0.8),
        y: -Math.random() * this.height * 0.25,
        vx: (Math.random() - 0.5) * unit * 14,
        vy: unit * (8 + Math.random() * 18),
        w: unit * (0.6 + Math.random() * 0.7),
        h: unit * (0.35 + Math.random() * 0.4),
        rot: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 12,
        sway: Math.random() * Math.PI * 2,
        css: palette[i % palette.length],
        life: 0,
        ttl: 2.6 + Math.random() * 1.2,
      });
    }
  }

  clear() {
    this.points = [];
    this.sparks = [];
    this.confettiBits = [];
    this.drawing = false;
  }

  tracePath(ctx) {
    const pts = this.points;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    if (pts.length === 1) {
      ctx.lineTo(pts[0].x + 0.01, pts[0].y);
      return;
    }
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    const end = pts[pts.length - 1];
    ctx.lineTo(end.x, end.y);
  }

  update(dt) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const unit = this.width / 36;

    if (!this.drawing && this.trailAlpha > 0) {
      this.trailAlpha = Math.max(0, this.trailAlpha - dt / 0.28);
      if (this.trailAlpha === 0) this.points = [];
    }
    if (this.points.length && this.trailAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = this.trailAlpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = this.color;
      ctx.shadowBlur = unit * 1.6;
      ctx.strokeStyle = this.color;
      ctx.lineWidth = unit * 1.05;
      this.tracePath(ctx);
      ctx.stroke();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = unit * 0.36;
      this.tracePath(ctx);
      ctx.stroke();
      ctx.restore();
    }

    if (this.sparks.length) {
      this.sparks = this.sparks.filter((s) => (s.life += dt) < s.ttl);
      for (const s of this.sparks) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= 0.9;
        s.vy *= 0.9;
        const k = 1 - s.life / s.ttl;
        ctx.globalAlpha = k;
        ctx.fillStyle = s.css;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * (0.5 + k), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * 0.4 * k, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (this.confettiBits.length) {
      this.confettiBits = this.confettiBits.filter((c) => (c.life += dt) < c.ttl && c.y < this.height + 40);
      for (const c of this.confettiBits) {
        c.sway += dt * 4;
        c.x += (c.vx + Math.sin(c.sway) * unit * 3) * dt;
        c.y += c.vy * dt;
        c.vx *= 0.985;
        c.rot += c.spin * dt;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (c.ttl - c.life) * 2);
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.scale(1, Math.cos(c.sway * 1.3));
        ctx.fillStyle = c.css;
        ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
        ctx.restore();
      }
    }
  }
}
