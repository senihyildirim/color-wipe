// 2D overlay effects drawn above the 3D canvas: the pull arrow, the gust of
// wind that follows a pull, and win confetti.

import { COLORS } from './config.js';

export class Fx {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 360;
    this.height = 640;
    this.dpr = 1;
    this.color = '#17d2ea';
    this.arrow = null;
    this.drawing = false;
    this.trailAlpha = 0;
    this.streaks = [];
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

  // The pull arrow: from where the finger went down, `length` px along `unit`.
  pullStart(clientX, clientY) {
    this.arrow = { ...this.local(clientX, clientY), ux: 0, uy: 0, length: 0 };
    this.drawing = true;
    this.trailAlpha = 1;
  }

  pullMove(unit, length) {
    if (!this.drawing) return;
    this.arrow.ux = unit.x;
    this.arrow.uy = unit.y;
    this.arrow.length = length;
  }

  pullEnd() {
    this.drawing = false;
  }

  // A gust of wind streaks blowing across the tower toward `unit`.
  gust(clientX, clientY, unit, radius, css) {
    const { x, y } = this.local(clientX, clientY);
    for (let i = 0; i < 26; i++) {
      const across = (Math.random() * 2 - 1) * radius;
      const along = (Math.random() * 1.2 - 1.3) * radius;
      this.streaks.push({
        x: x + unit.x * along - unit.y * across,
        y: y + unit.y * along + unit.x * across,
        ux: unit.x,
        uy: unit.y,
        speed: radius * (3.2 + Math.random() * 2.4),
        length: radius * (0.25 + Math.random() * 0.45),
        life: -Math.random() * 0.12,
        ttl: 0.3 + Math.random() * 0.22,
        css: i % 3 === 0 ? css : '#ffffff',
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
    this.arrow = null;
    this.streaks = [];
    this.confettiBits = [];
    this.drawing = false;
  }

  update(dt) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const unit = this.width / 36;

    if (!this.drawing && this.trailAlpha > 0) {
      this.trailAlpha = Math.max(0, this.trailAlpha - dt / 0.2);
      if (this.trailAlpha === 0) this.arrow = null;
    }
    const arrow = this.arrow;
    if (arrow && arrow.length > unit && this.trailAlpha > 0) {
      const head = unit * 1.7;
      const wing = head * 0.75;
      const tipX = arrow.x + arrow.ux * arrow.length;
      const tipY = arrow.y + arrow.uy * arrow.length;
      const neckX = tipX - arrow.ux * head;
      const neckY = tipY - arrow.uy * head;
      const draw = (width) => {
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(arrow.x, arrow.y);
        ctx.lineTo(tipX, tipY);
        ctx.moveTo(neckX - arrow.uy * wing, neckY + arrow.ux * wing);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(neckX + arrow.uy * wing, neckY - arrow.ux * wing);
        ctx.stroke();
      };
      ctx.save();
      ctx.globalAlpha = this.trailAlpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = this.color;
      ctx.shadowBlur = unit * 1.6;
      ctx.strokeStyle = this.color;
      draw(unit * 1.05);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      draw(unit * 0.36);
      ctx.restore();
    }

    if (this.streaks.length) {
      this.streaks = this.streaks.filter((w) => (w.life += dt) < w.ttl);
      ctx.lineCap = 'round';
      ctx.lineWidth = unit * 0.28;
      for (const w of this.streaks) {
        if (w.life < 0) continue;
        w.x += w.ux * w.speed * dt;
        w.y += w.uy * w.speed * dt;
        ctx.globalAlpha = Math.sin((w.life / w.ttl) * Math.PI) * 0.8;
        ctx.strokeStyle = w.css;
        ctx.beginPath();
        ctx.moveTo(w.x - w.ux * w.length, w.y - w.uy * w.length);
        ctx.lineTo(w.x, w.y);
        ctx.stroke();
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
