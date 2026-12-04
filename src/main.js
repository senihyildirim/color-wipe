// Color Wipe: boot and game flow (menu -> level -> win / fail).

import { Sfx } from './audio.js';
import { Board } from './board.js';
import { COLORS, COLOR_LABELS, START_COINS, STORAGE_KEY } from './config.js';
import { Fx } from './fx.js';
import { generateLevel } from './generator.js';
import { Hud } from './hud.js';
import { SwipeInput } from './input.js';
import { LEVELS } from './levels.js';
import { GameScene } from './scene.js';

const IDLE_HINT_DELAY = 4.5; // seconds without a catch before the first hint
const IDLE_HINT_REPEAT = 3;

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
      this.fx.strokeEnd();
      this.scene.dropAttached();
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
    const points = this.board
      .exposedPieces()
      .filter((p) => p.color === color)
      .map((p) => this.scene.pieceClientPos(p.id))
      .filter(Boolean);
    const label = `<b style="color:${COLORS[color]}">${COLOR_LABELS[color]}</b>`;
    this.hud.showHint(this.tutorial === 2 ? `Swipe across every ${label} piece!` : `New color! Now swipe ${label}.`);
    this.hud.setHandPath(points);
  }

  // After a few seconds without a catch, the catchable pieces hop so the
  // player is never stuck hunting for the last one.
  updateIdleHint(dt) {
    if (this.state !== 'playing' || this.stroke || this.paused) return;
    this.idle += dt;
    if (this.idle < IDLE_HINT_DELAY) return;
    this.idle = IDLE_HINT_DELAY - IDLE_HINT_REPEAT;
    for (const { piece } of this.magnetTargets()) this.scene.nudge(piece.id);
  }

  toggleSound() {
    this.save.sound = !this.save.sound;
    this.sfx.enabled = this.save.sound;
    storeSave(this.save);
    this.hud.setSoundLabel(this.save.sound);
    this.sfx.click();
  }

  // ---------------------------------------------------------------- swipes --

  // Pieces the magnet can catch right now, with where they appear on screen.
  magnetTargets() {
    return this.board
      .exposedPieces()
      .filter((p) => p.color === this.board.current)
      .map((p) => ({ piece: p, pos: this.scene.pieceClientPos(p.id) }))
      .filter((t) => t.pos);
  }

  onStart(x, y) {
    this.stroke = {
      ids: [],
      seen: new Set(),
      rejected: new Set(),
      targets: this.magnetTargets(),
      radius: this.scene.magnetRadius(),
    };
    this.idle = 0;
    this.fx.strokeStart(x, y);
    this.hud.setHandPath(null);
  }

  collect(piece, pos) {
    const stroke = this.stroke;
    stroke.seen.add(piece.id);
    stroke.ids.push(piece.id);
    this.scene.attach(piece.id);
    this.sfx.pop(stroke.ids.length - 1);
    if (pos) this.fx.burst(pos.x, pos.y, COLORS[piece.color]);
  }

  onPoint(x, y) {
    const stroke = this.stroke;
    if (!stroke || this.state !== 'playing') return;
    this.fx.strokeMove(x, y);

    // What the finger is directly on.
    const piece = this.scene.pick(x, y);
    if (piece && !stroke.seen.has(piece.id)) {
      if (this.board.canCollect(piece)) {
        this.collect(piece, this.scene.pieceClientPos(piece.id));
      } else if (this.board.isExposed(piece) && !stroke.rejected.has(piece.id)) {
        stroke.rejected.add(piece.id);
        this.scene.reject(piece.id);
      }
    }

    // The magnet also pulls matching pieces the finger passes close to, which
    // is what makes pieces at the bottom of a hole catchable.
    for (const target of stroke.targets) {
      if (stroke.seen.has(target.piece.id)) continue;
      if (Math.hypot(target.pos.x - x, target.pos.y - y) <= stroke.radius) this.collect(target.piece, target.pos);
    }
  }

  onEnd() {
    const stroke = this.stroke;
    this.stroke = null;
    this.fx.strokeEnd();
    if (!stroke || this.state !== 'playing') return;

    if (!stroke.ids.length) {
      // Nothing caught: no move is spent, just point at the magnet colour.
      if (stroke.rejected.size) {
        this.sfx.thud();
        this.hud.setMagnet(this.board.current, this.board.next);
      }
      if (this.tutorial > 0) this.showTutorial();
      return;
    }

    const board = this.board;
    const result = board.applySwipe(stroke.ids);
    this.state = 'resolving';
    this.idle = 0;
    this.sfx.whoosh();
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
    this.scene.refreshExposure();
    this.scene.setTopLayer(result.topLayer);

    if (result.state === 'playing') {
      this.scene.after(0.26, () => {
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

  // Debug helper: plays one perfect swipe through the normal code path.
  autoSwipe() {
    if (this.state !== 'playing') return 0;
    const ids = this.board
      .exposedPieces()
      .filter((p) => p.color === this.board.current)
      .map((p) => p.id);
    this.stroke = { ids, seen: new Set(ids), rejected: new Set(), targets: [], radius: 0 };
    for (const id of ids) this.scene.attach(id);
    this.onEnd();
    return ids.length;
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
