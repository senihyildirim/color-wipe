// Pure game state for one level. No rendering, no DOM: the scene and the
// simulation bot both drive this class.

import { LAYER_H } from './config.js';
import { mulberry32 } from './generator.js';

export class Board {
  constructor(level, options = {}) {
    this.level = level;
    this.size = level.size;
    this.layerCount = level.layerCount;
    this.pieces = level.pieces.map((p) => ({ ...p, alive: true }));
    this.occ = new Int16Array(this.layerCount * this.size * this.size).fill(-1);
    for (const p of this.pieces) {
      for (const [x, z] of p.cells) this.occ[this.index(p.layer, x, z)] = p.id;
    }
    this.goals = level.goals.map((g) => ({ ...g, left: g.count }));
    this.movesLeft = options.unlimitedMoves ? Infinity : level.moves;
    this.swipes = 0;
    this.state = 'playing';
    this.rand = mulberry32((level.seed ^ 0x51ed270b) >>> 0);
    this.current = null;
    this.next = null;
    this.advanceColor();
  }

  index(layer, x, z) {
    return (layer * this.size + z) * this.size + x;
  }

  pieceAt(layer, x, z) {
    if (layer < 0 || layer >= this.layerCount || x < 0 || x >= this.size || z < 0 || z >= this.size) return null;
    const id = this.occ[this.index(layer, x, z)];
    return id < 0 ? null : this.pieces[id];
  }

  // A piece is exposed when nothing is left above any of its cells.
  isExposed(piece) {
    if (!piece.alive) return false;
    for (const [x, z] of piece.cells) {
      for (let layer = 0; layer < piece.layer; layer++) {
        if (this.occ[this.index(layer, x, z)] >= 0) return false;
      }
    }
    return true;
  }

  exposedPieces() {
    return this.pieces.filter((p) => this.isExposed(p));
  }

  // Highest layer that still has a piece; layerCount when the tower is empty.
  topLayer() {
    for (const p of this.pieces) if (p.alive) return p.layer; // pieces are stored top layer first
    return this.layerCount;
  }

  goalIndexFor(piece) {
    return this.goals.findIndex((g) => g.left > 0 && g.kind === piece.kind && g.color === piece.color);
  }

  colorWeights() {
    const weights = new Map();
    for (const color of this.level.colors) weights.set(color, 0);
    const top = this.topLayer();
    for (const p of this.exposedPieces()) {
      // Pieces near the top count most, so the tower is peeled roughly layer by
      // layer instead of asking for a piece at the bottom of a deep hole.
      const depth = p.layer - top;
      const reach = depth === 0 ? 1 : depth === 1 ? 0.45 : 0.12;
      // Colours that advance a goal come up a little more often.
      const bonus = this.goalIndexFor(p) >= 0 ? 2 : 0;
      weights.set(p.color, weights.get(p.color) + (1 + bonus) * reach);
    }
    for (const [color, w] of weights) if (w === 0) weights.delete(color);
    return weights;
  }

  pickColor(weights, exclude) {
    let total = 0;
    for (const [color, w] of weights) if (color !== exclude) total += w;
    if (total === 0) return null;
    let r = this.rand() * total;
    for (const [color, w] of weights) {
      if (color === exclude) continue;
      r -= w;
      if (r <= 0) return color;
    }
    return null;
  }

  // The magnet colour always has at least one exposed piece. `next` is chosen
  // among colours exposed right now, which a swipe of another colour cannot remove.
  advanceColor() {
    const weights = this.colorWeights();
    if (weights.size === 0) {
      this.current = null;
      this.next = null;
      return;
    }
    const previous = this.current;
    let color = this.next && weights.has(this.next) ? this.next : null;
    if (!color) color = this.pickColor(weights, previous) ?? this.pickColor(weights, null);
    this.current = color;
    this.next = this.pickColor(weights, color);
  }

  canCollect(piece) {
    return this.state === 'playing' && piece.alive && piece.color === this.current && this.isExposed(piece);
  }

  applySwipe(ids) {
    if (this.state !== 'playing') return null;
    const removed = [];
    for (const id of new Set(ids)) {
      const p = this.pieces[id];
      if (p && this.canCollect(p)) removed.push(p);
    }
    if (removed.length === 0) return { removed, goalHits: [], state: this.state };

    const color = this.current;
    const goalHits = [];
    for (const p of removed) {
      p.alive = false;
      for (const [x, z] of p.cells) this.occ[this.index(p.layer, x, z)] = -1;
      const gi = this.goalIndexFor(p);
      if (gi >= 0) {
        this.goals[gi].left -= 1;
        goalHits.push({ pieceId: p.id, goalIndex: gi });
      }
    }
    this.movesLeft -= 1;
    this.swipes += 1;

    if (this.goals.every((g) => g.left === 0)) this.state = 'won';
    else if (this.movesLeft <= 0) this.state = 'lost';
    else this.advanceColor();

    return { removed, goalHits, color, state: this.state, topLayer: this.topLayer() };
  }

  // First piece hit by a ray given in tower-local space, where the tower spans
  // x,z in [-size/2, size/2] and layer L spans y in [-(L+1)*LAYER_H, -L*LAYER_H].
  raycast(ox, oy, oz, dx, dy, dz) {
    const half = this.size / 2;
    const min = [-half, -this.layerCount * LAYER_H, -half];
    const max = [half, 0, half];
    const o = [ox, oy, oz];
    const d = [dx, dy, dz];
    let t0 = 0;
    let t1 = Infinity;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (o[i] < min[i] || o[i] > max[i]) return null;
        continue;
      }
      let a = (min[i] - o[i]) / d[i];
      let b = (max[i] - o[i]) / d[i];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return null;
    }
    const step = 0.03;
    for (let t = t0 + 1e-4; t <= t1; t += step) {
      const x = Math.floor(ox + dx * t + half);
      const z = Math.floor(oz + dz * t + half);
      const layer = Math.floor(-(oy + dy * t) / LAYER_H);
      const piece = this.pieceAt(layer, x, z);
      if (piece) return piece;
    }
    return null;
  }
}
