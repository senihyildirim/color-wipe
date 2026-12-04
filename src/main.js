// Color Wipe: boot and game flow (menu -> level -> win / fail).

import { Sfx } from './audio.js';
import { Board, DIRS } from './board.js';
import { COLORS, COLOR_LABELS, START_COINS, STORAGE_KEY } from './config.js';
import { Fx } from './fx.js';
import { generateLevel } from './generator.js';
import { Hud } from './hud.js';
import { SwipeInput } from './input.js';
import { LEVELS } from './levels.js';
import { GameScene } from './scene.js';

const IDLE_HINT_DELAY = 4.5; // seconds without a pull before the first hint
const IDLE_HINT_REPEAT = 3;
const DEAD_ZONE = 0.2; // drag shorter than this share of a cell shows nothing
const COMMIT = 0.5; // drag at least this share of a cell to pull on release
const FULL_PULL = 1.4; // drag this many cells for the full preview

function loadSave() {
  const fallback = { coins: START_COINS, done: {}, sound: true };
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (data && typeof data.coins === 'number') return { ...fallback, ...data, done: { ...data.done } };
  } catch {
    // Private mode or corrupted data: start fresh.
  }
  return fallback;
}

function storeSave(save) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Storage unavailable; progress simply lasts for this visit.
  }
}

class Game {
  constructor() {
    this.frame = document.getElementById('frame');
    const glCanvas = document.getElementById('gl');

    this.save = loadSave();
    this.sfx = new Sfx();
    this.sfx.enabled = this.save.sound;
    this.scene = new GameScene(glCanvas);
    this.fx = new Fx(document.getElementById('fx'));

    const withClick = (fn) => () => {
      this.sfx.click();
      fn();
    };
    this.hud = new Hud({
      pickLevel: (i) => {
        this.sfx.click();
        this.startLevel(i);
      },
      next: withClick(() => this.startLevel(this.levelIndex + 1)),
      replay: withClick(() => this.startLevel(this.levelIndex)),
      home: withClick(() => this.showMenu()),
      resume: withClick(() => this.setPaused(false)),
      openSettings: () => {
        // Only while a round is running; the end-of-level cards have their own buttons.
        if (this.state === 'menu' || this.state === 'ended') return;
        this.sfx.click();
        this.setPaused(true);
      },
      toggleSound: () => this.toggleSound(),
    });

    this.input = new SwipeInput(glCanvas, {
      canStart: () => this.state === 'playing' && !this.paused,
      onStart: (x, y) => this.onStart(x, y),
      onPoint: (x, y) => this.onPoint(x, y),
      onEnd: () => this.onEnd(),
    });

    this.state = 'boot';
    this.levelIndex = 0;
    this.board = null;
    this.stroke = null;
    this.tutorial = 0;
    this.shownGoals = [];
    this.idle = 0;
    this.paused = false;

    window.addEventListener('pointerdown', () => this.sfx.unlock(), { capture: true });
    new ResizeObserver(() => this.resize()).observe(this.frame);
    this.resize();

    const pairs = LEVELS.flatMap((level) => level.goals.map((g) => ({ kind: g.kind, color: g.color })));
    this.icons = this.scene.renderIcons(pairs);

    this.hud.setCoins(this.save.coins);
    this.scene.onFrame = (dt) => {
      this.fx.update(dt);
      this.hud.update(dt);
      this.updateIdleHint(dt);
    };
    this.scene.start();
  }

  resize() {
    const rect = this.frame.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (!width || !height) return;
    this.frame.style.fontSize = `${width / 36}px`;
    this.scene.resize(width, height);
    this.fx.resize(width, height);
    if (this.hud && this.tutorial > 0 && this.state === 'playing') this.showTutorial();
  }

  // ------------------------------------------------------------------ flow --

  setPaused(paused) {
    this.paused = paused;
    if (paused) {
      this.stroke = null;
      this.input.abort();
      this.hud.showSettings(this.save.sound);
    } else {
      this.idle = 0;
      this.hud.hideSettings();
    }
  }

  resetRound() {
    this.paused = false;
    this.stroke = null;
    this.input.abort();
    this.fx.clear();
    this.hud.hideModals();
    this.hud.hideHint();
  }

  showMenu() {
    this.resetRound();
    this.state = 'menu';
    this.tutorial = 0;
    this.board = new Board(generateLevel(LEVELS[1]));
    this.scene.loadBoard(this.board);
    this.scene.setAttract(true);
    this.hud.showMenu(LEVELS, this.save.done);
  }

  startLevel(index) {
    this.resetRound();
    this.levelIndex = Math.max(0, Math.min(LEVELS.length - 1, index));
    this.hud.hideMenu();
    this.scene.setAttract(false);

    this.board = new Board(generateLevel(LEVELS[this.levelIndex]));
    const introTime = this.scene.loadBoard(this.board);
    this.shownGoals = this.board.goals.map((g) => g.left);
    this.hud.setGoals(this.board.goals, this.icons);
    this.hud.setMoves(this.board.movesLeft);
    this.setMagnet();

    this.tutorial = this.levelIndex === 0 ? 2 : 0;
    this.idle = 0;
    this.state = 'intro';
    this.scene.after(introTime, () => {
      this.state = 'playing';
      this.showTutorial();
    });
  }

  setMagnet() {
    this.hud.setMagnet(this.board.current, this.board.next);
    if (this.board.current) this.fx.setColor(COLORS[this.board.current]);
  }

  showTutorial() {
    if (this.tutorial <= 0 || this.state !== 'playing') return;
    const color = this.board.current;
    const dir = this.board.bestDir();
    if (!dir) return;
    const label = `<b style="color:${COLORS[color]}">${COLOR_LABELS[color]}</b>`;
    this.hud.showHint(
      this.tutorial === 2 ? `Swipe to pull ${label} out of the open side!` : `New color! Pull ${label} toward a free side.`,
    );
    // The hand drags across the tower toward the side that frees the most.
    const step = this.scene.dirOnScreen(dir);
    const mid = this.scene.towerClientPos();
    const reach = this.board.size * 0.45;
    this.hud.setHandPath([
      { x: mid.x - step.x * reach * 0.5, y: mid.y - step.y * reach * 0.5 },
      { x: mid.x + step.x * reach, y: mid.y + step.y * reach },
    ]);
  }

  // After a few seconds without a pull, the pieces that can leave hop toward
  // their open side so the player is never stuck hunting for a direction.
  updateIdleHint(dt) {
    if (this.state !== 'playing' || this.stroke || this.paused) return;
    this.idle += dt;
    if (this.idle < IDLE_HINT_DELAY) return;
    this.idle = IDLE_HINT_DELAY - IDLE_HINT_REPEAT;
    const dir = this.board.bestDir();
    if (dir) for (const piece of this.board.pull(dir).exits) this.scene.nudge(piece.id, dir);
  }

  toggleSound() {
    this.save.sound = !this.save.sound;
    this.sfx.enabled = this.save.sound;
    storeSave(this.save);
    this.hud.setSoundLabel(this.save.sound);
    this.sfx.click();
  }

  // ----------------------------------------------------------------- pulls --

  onStart(x, y) {
    // How each grid direction looks on screen, so a drag can be matched to one.
    const axes = DIRS.map((dir) => {
      const step = this.scene.dirOnScreen(dir);
      const cell = Math.hypot(step.x, step.y);
      return { dir, cell, unit: { x: step.x / cell, y: step.y / cell } };
    });
    this.stroke = { x, y, axes, axis: null, length: 0, result: null };
    this.idle = 0;
    this.fx.pullStart(x, y);
    this.hud.setHandPath(null);
  }

  onPoint(x, y) {
    const stroke = this.stroke;
    if (!stroke || this.state !== 'playing') return;
    const dx = x - stroke.x;
    const dy = y - stroke.y;

    // The drag pulls along whichever grid direction it points down the most.
    let axis = stroke.axes[0];
    let length = -Infinity;
    for (const candidate of stroke.axes) {
      const along = dx * candidate.unit.x + dy * candidate.unit.y;
      if (along > length) {
        length = along;
        axis = candidate;
      }
    }
    if (length < axis.cell * DEAD_ZONE) {
      stroke.axis = null;
      stroke.length = 0;
      this.scene.setPull(null);
      this.fx.pullMove({ x: 0, y: 0 }, 0);
      return;
    }
    if (axis !== stroke.axis) {
      stroke.axis = axis;
      stroke.result = this.board.pull(axis.dir);
    }
    stroke.length = length;
    this.scene.setPull(stroke.result, axis.dir, Math.min(1, length / (axis.cell * FULL_PULL)));
    this.fx.pullMove(axis.unit, length);
  }

  onEnd() {
    const stroke = this.stroke;
    this.stroke = null;
    this.fx.pullEnd();
    if (!stroke || this.state !== 'playing') {
      this.scene.setPull(null);
      return;
    }
    const axis = stroke.axis;
    if (!axis || stroke.length < axis.cell * COMMIT) {
      // Too short to count as a pull: everything settles back.
      this.scene.setPull(null);
      if (this.tutorial > 0) this.showTutorial();
      return;
    }
    this.pull(axis.dir);
  }

  // Blows the magnet colour toward `dir`: free pieces leave, the rest jolt.
  pull(dir) {
    const board = this.board;
    const result = board.applyPull(dir);
    this.idle = 0;

    const step = this.scene.dirOnScreen(dir);
    const cell = Math.hypot(step.x, step.y);
    const mid = this.scene.towerClientPos();
    this.fx.gust(mid.x, mid.y, { x: step.x / cell, y: step.y / cell }, cell * board.size * 0.75, COLORS[result.color]);
    for (const piece of result.stuck) this.scene.bump(piece.id, dir);

    if (!result.removed.length) {
      // Everything is stuck that way: no move is spent.
      this.scene.setPull(null);
      this.sfx.thud();
      if (this.tutorial > 0) this.showTutorial();
      return;
    }

    this.state = 'resolving';
    this.sfx.whoosh();
    this.sfx.pop(result.removed.length - 1);
    this.hud.setMoves(board.movesLeft, true);
    if (this.tutorial > 0) {
      this.tutorial -= 1;
      this.hud.hideHint();
    }

    const flight = this.scene.release(
      result,
      (goalIndex) => this.hud.goalCenter(goalIndex),
      (goalIndex) => {
        this.shownGoals[goalIndex] -= 1;
        this.hud.updateGoal(goalIndex, this.shownGoals[goalIndex]);
        this.sfx.ding();
      },
    );
    this.scene.setPull(null);
    this.scene.refreshExposure();
    this.scene.setTopLayer(result.topLayer);

    if (result.state === 'playing') {
      this.scene.after(0.3, () => {
        this.setMagnet();
        this.state = 'playing';
      });
      if (this.tutorial > 0) this.scene.after(0.95, () => this.showTutorial());
    } else {
      this.state = 'ended';
      this.scene.after(flight + 0.25, () => (result.state === 'won' ? this.win() : this.lose()));
    }
  }

  win() {
    const level = LEVELS[this.levelIndex];
    this.save.done[level.id] = true;
    this.save.coins += level.reward;
    storeSave(this.save);
    this.fx.confetti();
    this.sfx.win();
    this.hud.setCoins(this.save.coins, true);
    this.scene.after(0.75, () => {
      this.hud.showWin({
        reward: level.reward,
        movesLeft: this.board.movesLeft,
        hasNext: this.levelIndex < LEVELS.length - 1,
      });
    });
  }

  lose() {
    this.sfx.lose();
    this.hud.showFail(this.board.goals.reduce((sum, g) => sum + g.left, 0));
  }

  // Debug helper: plays the pull that frees the most pieces.
  autoPull() {
    if (this.state !== 'playing') return 0;
    const dir = this.board.bestDir();
    const count = this.board.pull(dir).exits.length;
    this.pull(dir);
    return count;
  }
}

function boot() {
  const params = new URLSearchParams(location.search);
  const loading = document.getElementById('loading');

  if (params.has('sim')) {
    const target = document.getElementById('sim-report');
    target.classList.add('show');
    loading.classList.add('hidden');
    import('./sim.js').then((sim) => sim.renderReport(target));
    return;
  }

  let game;
  try {
    game = new Game();
  } catch (error) {
    console.error(error);
    loading.textContent = 'This device could not start WebGL.';
    return;
  }
  window.CW = game;

  const level = Number.parseInt(params.get('level') ?? '', 10);
  if (Number.isInteger(level) && level >= 1 && level <= LEVELS.length) game.startLevel(level - 1);
  else game.showMenu();
  requestAnimationFrame(() => game.hud.hideLoading());
}

boot();
