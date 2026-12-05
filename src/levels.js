// The three demo levels. Each one is generated deterministically from its seed
// (see generator.js). Seeds and move limits were picked with the bot in sim.js
// (open the game with ?sim=1): pulling toward the side that frees the most
// pieces every time needs 8 / 38 / 70 pulls, so the limits leave 3 / 0 / -1
// spare moves; the bot is not optimal, and careful play needs 8 / 32 / 63.
//
// goals[].layers is the inclusive range of layers (0 = top) the goal pieces sit in.

const WEIGHTS = { car: 3, cyl: 2.4, block1: 0.8, block2: 2, blockL: 1.6 };

export const LEVELS = [
  {
    id: 'easy',
    name: 'EASY',
    seed: 12,
    size: 4,
    layers: 3,
    colors: ['red', 'yellow', 'cyan', 'green'],
    weights: WEIGHTS,
    goals: [
      { kind: 'car', color: 'red', count: 4, layers: [0, 1] },
      { kind: 'cyl', color: 'cyan', count: 5, layers: [0, 1] },
    ],
    moves: 11,
    reward: 50,
  },
  {
    id: 'medium',
    name: 'MEDIUM',
    seed: 60,
    size: 5,
    layers: 5,
    colors: ['red', 'yellow', 'cyan', 'green', 'purple'],
    weights: WEIGHTS,
    goals: [
      { kind: 'cyl', color: 'cyan', count: 8, layers: [0, 3] },
      { kind: 'car', color: 'red', count: 6, layers: [0, 3] },
      { kind: 'block', color: 'yellow', count: 4, layers: [0, 3] },
    ],
    moves: 38,
    reward: 100,
  },
  {
    id: 'hard',
    name: 'HARD',
    seed: 21,
    size: 5,
    layers: 7,
    colors: ['red', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink'],
    weights: WEIGHTS,
    goals: [
      { kind: 'car', color: 'blue', count: 7, layers: [1, 6] },
      { kind: 'cyl', color: 'pink', count: 8, layers: [1, 6] },
      { kind: 'block', color: 'green', count: 6, layers: [2, 6] },
      { kind: 'car', color: 'yellow', count: 5, layers: [3, 6] },
    ],
    moves: 69,
    reward: 200,
  },
];
