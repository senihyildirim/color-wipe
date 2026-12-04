// Level validation bot. Open the game with ?sim=1 to see the report.
//
// "Greedy" play always pulls toward the side that frees the most pieces,
// counting goal pieces extra. "Sloppy" play picks a random useful direction
// with some probability, which shows how much slack a move limit really leaves.

import { Board, DIRS } from './board.js';
import { generateLevel, mulberry32 } from './generator.js';
import { LEVELS } from './levels.js';

function chooseDir(board, rand, skill) {
  const options = DIRS.map((dir) => ({ dir, exits: board.pull(dir).exits })).filter((o) => o.exits.length);
  if (!options.length) return null;
  if (rand() >= skill) return options[Math.floor(rand() * options.length)].dir;
  const score = (o) => o.exits.reduce((sum, p) => sum + 1 + (board.goalIndexFor(p) >= 0 ? 3 : 0), 0);
  return options.reduce((a, b) => (score(b) > score(a) ? b : a)).dir;
}

export function simulate(cfg, { skill = 1, seed = 1 } = {}) {
  const level = generateLevel(cfg);
  const board = new Board(level, { unlimitedMoves: true });
  const rand = mulberry32(seed);
  const log = [];
  while (board.state === 'playing' && board.swipes < 500) {
    const dir = chooseDir(board, rand, skill);
    if (!dir) break; // nothing can leave: the level would be a dead end
    const result = board.applyPull(dir);
    log.push(`${result.color}x${result.removed.length}`);
  }
  return { won: board.state === 'won', swipes: board.swipes, log, level };
}

export function report(levels = LEVELS) {
  return levels.map((cfg) => {
    const greedy = simulate(cfg);
    const runs = 300;
    const rate = (skill) => {
      let wins = 0;
      let deadEnds = 0;
      for (let seed = 1; seed <= runs; seed++) {
        const run = simulate(cfg, { skill, seed });
        if (!run.won) deadEnds++;
        else if (run.swipes <= cfg.moves) wins++;
      }
      return { wins: Math.round((100 * wins) / runs), deadEnds };
    };
    const good = rate(0.85);
    const fair = rate(0.6);
    const random = rate(0);
    return {
      level: cfg.id,
      pieces: greedy.level.pieces.length,
      goals: greedy.level.goals.map((g) => `${g.count} ${g.color} ${g.kind}`).join(', '),
      greedyPulls: greedy.swipes,
      solvable: greedy.won,
      moves: cfg.moves,
      slack: cfg.moves - greedy.swipes,
      'win% 85% greedy': good.wins,
      'win% 60% greedy': fair.wins,
      'win% random': random.wins,
      deadEnds: good.deadEnds + fair.deadEnds + random.deadEnds,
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
