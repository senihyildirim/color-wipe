// Level validation bot. Open the game with ?sim=1 to see the report.
//
// "Perfect" play collects every exposed piece of the magnet colour each swipe.
// "Sloppy" play misses each piece with some probability, which shows how much
// slack a move limit really leaves.

import { Board } from './board.js';
import { generateLevel, mulberry32 } from './generator.js';
import { LEVELS } from './levels.js';

export function simulate(cfg, { skill = 1, seed = 1 } = {}) {
  const level = generateLevel(cfg);
  const board = new Board(level, { unlimitedMoves: true });
  const rand = mulberry32(seed);
  const log = [];
  while (board.state === 'playing' && board.swipes < 500) {
    const candidates = board.exposedPieces().filter((p) => p.color === board.current);
    if (!candidates.length) break;
    let take = skill >= 1 ? candidates : candidates.filter(() => rand() < skill);
    if (!take.length) take = [candidates[Math.floor(rand() * candidates.length)]];
    log.push(`${board.current}x${take.length}`);
    board.applySwipe(take.map((p) => p.id));
  }
  return { won: board.state === 'won', swipes: board.swipes, log, level };
}

export function report(levels = LEVELS) {
  return levels.map((cfg) => {
    const perfect = simulate(cfg);
    const runs = 300;
    const rate = (skill) => {
      let wins = 0;
      for (let seed = 1; seed <= runs; seed++) {
        if (simulate(cfg, { skill, seed }).swipes <= cfg.moves) wins++;
      }
      return Math.round((100 * wins) / runs);
    };
    return {
      level: cfg.id,
      pieces: perfect.level.pieces.length,
      goals: perfect.level.goals.map((g) => `${g.count} ${g.color} ${g.kind}`).join(', '),
      perfectSwipes: perfect.swipes,
      solvable: perfect.won,
      moves: cfg.moves,
      slack: cfg.moves - perfect.swipes,
      'win% miss 10%': rate(0.9),
      'win% miss 25%': rate(0.75),
      'win% miss 40%': rate(0.6),
    };
  });
}

export function renderReport(target) {
  const rows = report();
  const keys = Object.keys(rows[0]);
  const table = document.createElement('table');
  table.innerHTML =
    `<tr>${keys.map((k) => `<th>${k}</th>`).join('')}</tr>` +
    rows.map((r) => `<tr>${keys.map((k) => `<td>${r[k]}</td>`).join('')}</tr>`).join('');
  target.replaceChildren(table);
  console.table(rows);
  return rows;
}
