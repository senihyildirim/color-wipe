// Deterministic level generator: tiles every layer of the tower with pieces
// and then adjusts colours/types so the level goals exist exactly as configured.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Every variant lists its cells as [dx, dz] with [0, 0] being the first cell
// in row-major scan order, so the tiler can always anchor on the first hole.
export const SHAPES = {
  car: { kind: 'car', variants: [[[0, 0], [1, 0]], [[0, 0], [0, 1]]] },
  cyl: { kind: 'cyl', variants: [[[0, 0]]] },
  block1: { kind: 'block', variants: [[[0, 0]]] },
  block2: { kind: 'block', variants: [[[0, 0], [1, 0]], [[0, 0], [0, 1]]] },
  blockL: {
    kind: 'block',
    variants: [
      [[0, 0], [1, 0], [0, 1]],
      [[0, 0], [1, 0], [1, 1]],
      [[0, 0], [0, 1], [1, 1]],
      [[0, 0], [0, 1], [-1, 1]],
    ],
  },
};

// Pieces with the same footprint can be swapped for one another.
const SAME_FOOTPRINT = { cyl: 'block1', block1: 'cyl', car: 'block2', block2: 'car' };

function shuffle(list, rand) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function weightedPick(entries, rand) {
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = rand() * total;
  for (const [key, w] of entries) {
    r -= w;
    if (r <= 0) return key;
  }
  return entries[entries.length - 1][0];
}

function tileLayer(size, weights, rand) {
  const occ = new Array(size * size).fill(false);
  const placed = [];
  const fits = (x, z, cells) =>
    cells.every(([dx, dz]) => {
      const cx = x + dx;
      const cz = z + dz;
      return cx >= 0 && cx < size && cz >= 0 && cz < size && !occ[cz * size + cx];
    });

  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      if (occ[z * size + x]) continue;
      let remaining = Object.entries(weights).filter(([, w]) => w > 0);
      let done = false;
      while (!done && remaining.length) {
        const shape = weightedPick(remaining, rand);
        const order = shuffle(SHAPES[shape].variants.map((_, i) => i), rand);
        for (const variant of order) {
          const cells = SHAPES[shape].variants[variant];
          if (!fits(x, z, cells)) continue;
          const abs = cells.map(([dx, dz]) => [x + dx, z + dz]);
          for (const [cx, cz] of abs) occ[cz * size + cx] = true;
          placed.push({ shape, variant, cells: abs, flip: rand() < 0.5 });
          done = true;
          break;
        }
        if (!done) remaining = remaining.filter(([key]) => key !== shape);
      }
      if (!done) {
        // Only single cells can be left over; fall back to a 1x1 piece.
        occ[z * size + x] = true;
        placed.push({ shape: rand() < 0.5 ? 'cyl' : 'block1', variant: 0, cells: [[x, z]], flip: rand() < 0.5 });
      }
    }
  }
  return placed;
}

function isGoalPair(goals, kind, color) {
  return goals.some((g) => g.kind === kind && g.color === color);
}

function recolorAway(piece, colors, goals, rand) {
  const options = colors.filter((c) => c !== piece.color && !isGoalPair(goals, piece.kind, c));
  if (options.length) piece.color = options[Math.floor(rand() * options.length)];
}

function enforceGoals(pieces, cfg, rand) {
  const locked = new Set();
  for (const goal of cfg.goals) {
    const [from, to] = goal.layers;
    const inRange = (p) => p.layer >= from && p.layer <= to;
    const matches = (p) => p.kind === goal.kind && p.color === goal.color;

    // 1. Matching pieces outside the allowed layers lose the goal colour.
    for (const p of pieces) {
      if (matches(p) && !inRange(p)) recolorAway(p, cfg.colors, cfg.goals, rand);
    }

    const perLayer = new Map();
    const bump = (p, d) => perLayer.set(p.layer, (perLayer.get(p.layer) || 0) + d);
    let current = pieces.filter((p) => matches(p) && inRange(p));
    for (const p of current) bump(p, 1);

    // 2. Too many: recolour extras, taking from the fullest layers first.
    while (current.length > goal.count) {
      shuffle(current, rand);
      current.sort((a, b) => (perLayer.get(b.layer) || 0) - (perLayer.get(a.layer) || 0));
      const p = current.shift();
      bump(p, -1);
      recolorAway(p, cfg.colors, cfg.goals, rand);
    }

    // 3. Too few: recolour same-kind pieces, then convert same-footprint ones.
    const free = (p) => inRange(p) && !locked.has(p.id) && !matches(p);
    let pool = shuffle(pieces.filter((p) => free(p) && p.kind === goal.kind), rand);
    let convertPool = shuffle(
      pieces.filter((p) => free(p) && p.kind !== goal.kind && SHAPES[SAME_FOOTPRINT[p.shape]]?.kind === goal.kind),
      rand,
    );
    while (current.length < goal.count && (pool.length || convertPool.length)) {
      const source = pool.length ? pool : convertPool;
      source.sort((a, b) => (perLayer.get(a.layer) || 0) - (perLayer.get(b.layer) || 0));
      const p = source.shift();
      if (p.kind !== goal.kind) {
        p.shape = SAME_FOOTPRINT[p.shape];
        p.kind = goal.kind;
      }
      p.color = goal.color;
      bump(p, 1);
      current.push(p);
    }

    for (const p of current) locked.add(p.id);
  }
}

export function generateLevel(cfg) {
  const rand = mulberry32(cfg.seed);
  const pieces = [];
  let id = 0;
  for (let layer = 0; layer < cfg.layers; layer++) {
    const placed = tileLayer(cfg.size, cfg.weights, rand);
    // A shuffled bag keeps the colours of a layer evenly spread.
    let bag = [];
    for (const item of placed) {
      if (!bag.length) bag = shuffle([...cfg.colors], rand);
      pieces.push({
        id: id++,
        layer,
        shape: item.shape,
        kind: SHAPES[item.shape].kind,
        variant: item.variant,
        cells: item.cells,
        flip: item.flip,
        color: bag.pop(),
      });
    }
  }

  enforceGoals(pieces, cfg, rand);

  const goals = cfg.goals.map((g) => ({
    kind: g.kind,
    color: g.color,
    count: pieces.filter((p) => p.kind === g.kind && p.color === g.color).length,
  }));

  return {
    id: cfg.id,
    name: cfg.name,
    seed: cfg.seed,
    size: cfg.size,
    layerCount: cfg.layers,
    colors: cfg.colors,
    moves: cfg.moves,
    reward: cfg.reward,
    pieces,
    goals,
  };
}
