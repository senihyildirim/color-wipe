// Pure game state for one level. No rendering, no DOM: the scene and the
// simulation bot both drive this class.

import { mulberry32 } from './generator.js';

// The four pull directions as [dx, dz] on the grid.
export const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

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

  // What a pull of `color` toward `dir` ([dx, dz]) does. Every exposed piece of
  // the colour gets the same push. A piece leaves when each of its cells has a
  // free lane to the edge of its layer; pieces of the same colour that leave
  // too do not count as obstacles, because they move out together.
  pull(dir, color = this.current) {
    const [dx, dz] = dir;
    const pushed = this.exposedPieces().filter((p) => p.color === color);
    const moving = new Set(pushed.map((p) => p.id));
    const blocked = (p) => {
      for (const [cx, cz] of p.cells) {
        for (let x = cx + dx, z = cz + dz; x >= 0 && x < this.size && z >= 0 && z < this.size; x += dx, z += dz) {
          const id = this.occ[this.index(p.layer, x, z)];
          if (id >= 0 && id !== p.id && !moving.has(id)) return true;
        }
      }
      return false;
    };
    for (let changed = true; changed; ) {
      changed = false;
      for (const p of pushed) {
        if (moving.has(p.id) && blocked(p)) {
          moving.delete(p.id);
          changed = true;
        }
      }
    }
    return { exits: pushed.filter((p) => moving.has(p.id)), stuck: pushed.filter((p) => !moving.has(p.id)) };
  }

  // Cells the piece has to travel before it is clear of the tower.
  exitDistance(piece, dir) {
    const [dx, dz] = dir;
    let far = 0;
    for (const [x, z] of piece.cells) {
      const d = dx > 0 ? this.size - x : dx < 0 ? x + 1 : dz > 0 ? this.size - z : z + 1;
      far = Math.max(far, d);
    }
    return far;
  }

  // Pieces of `color` that some pull would free right now.
  pullable(color = this.current) {
    const ids = new Set();
    for (const dir of DIRS) for (const p of this.pull(dir, color).exits) ids.add(p.id);
    return this.pieces.filter((p) => ids.has(p.id));
  }

  // The direction that frees the most pieces of `color`.
  bestDir(color = this.current) {
    let best = null;
    let most = 0;
    for (const dir of DIRS) {
      const n = this.pull(dir, color).exits.length;
      if (n > most) {
        most = n;
        best = dir;
      }
    }
    return best;
  }

  colorWeights() {
    const weights = new Map();
    for (const color of this.level.colors) weights.set(color, 0);
    const top = this.topLayer();
    const free = this.level.colors.flatMap((color) => this.pullable(color));
    for (const p of free) {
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

  // The magnet colour always has at least one piece that some pull frees.
  // `next` is chosen among colours that are free right now; pulling another
  // colour out only opens more lanes, so it stays free.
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

  // Pulls the magnet colour toward `dir`. A pull that frees nothing costs no move.
  applyPull(dir) {
    if (this.state !== 'playing') return null;
    const color = this.current;
    const { exits: removed, stuck } = this.pull(dir, color);
    const goalHits = [];
    if (removed.length === 0) return { removed, stuck, goalHits, color, dir, state: this.state, topLayer: this.topLayer() };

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

    return { removed, stuck, goalHits, color, dir, state: this.state, topLayer: this.topLayer() };
  }
}
