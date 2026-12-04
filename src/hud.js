// DOM side of the game: counters, goal list, magnet colour panel, tutorial
// hand, menu and modals. Game logic talks to it only through this class.

import { COLORS, COLOR_LABELS } from './config.js';

const $ = (id) => document.getElementById(id);

const KIND_LABEL = { car: 'cars', cyl: 'cans', block: 'blocks' };

function restartAnimation(el, className) {
  el.classList.remove(className);
  void el.offsetWidth; // force a reflow so the animation runs again
  el.classList.add(className);
}

export class Hud {
  constructor(actions) {
    this.actions = actions;
    this.frame = $('frame');
    this.coinsEl = $('coins');
    this.movesEl = $('moves');
    this.goalsEl = $('goals');
    this.swipePanel = $('swipe-panel');
    this.nextChip = this.swipePanel.querySelector('.next-chip');
    this.hintEl = $('hint');
    this.hintText = $('hint-text');
    this.handEl = $('hand');
    this.menu = $('menu');
    this.levelList = $('level-list');
    this.modals = { win: $('modal-win'), fail: $('modal-fail'), settings: $('modal-settings') };
    this.goalEls = [];
    this.coins = { shown: 0, target: 0 };
    this.hand = null;

    const bind = (id, action) => $(id).addEventListener('click', () => this.actions[action]());
    bind('btn-settings', 'openSettings');
    bind('win-next', 'next');
    bind('win-replay', 'replay');
    bind('win-home', 'home');
    bind('fail-retry', 'replay');
    bind('fail-home', 'home');
    bind('set-resume', 'resume');
    bind('set-sound', 'toggleSound');
    bind('set-restart', 'replay');
    bind('set-home', 'home');
  }

  setInMenu(on) {
    this.frame.classList.toggle('in-menu', on);
  }

  // -------------------------------------------------------------- counters --

  setCoins(value, animate = false) {
    this.coins.target = value;
    if (!animate) {
      this.coins.shown = value;
      this.coinsEl.textContent = String(value);
    }
  }

  setMoves(value, bump = false) {
    this.movesEl.textContent = String(value);
    this.movesEl.classList.toggle('low', value <= 3);
    if (bump) restartAnimation(this.movesEl.parentElement, 'bump');
  }

  setGoals(goals, icons) {
    this.goalsEl.replaceChildren();
    this.goalsEl.classList.toggle('compact', goals.length > 3);
    this.goalEls = goals.map((goal) => {
      const item = document.createElement('div');
      item.className = 'goal';
      const img = document.createElement('img');
      img.src = icons.get(`${goal.kind}:${goal.color}`);
      img.alt = `${COLOR_LABELS[goal.color].toLowerCase()} ${KIND_LABEL[goal.kind]}`;
      img.draggable = false;
      const count = document.createElement('span');
      count.className = 'count';
      item.append(img, count);
      this.goalsEl.append(item);
      return { item, img, count };
    });
    goals.forEach((goal, i) => this.updateGoal(i, goal.left, false));
  }

  updateGoal(index, left, bump = true) {
    const el = this.goalEls[index];
    if (!el) return;
    el.count.textContent = left > 0 ? String(left) : '✓';
    el.item.classList.toggle('done', left <= 0);
    if (bump) restartAnimation(el.item, 'bump');
  }

  // Client position of a goal icon, where collected goal pieces fly to.
  goalCenter(index) {
    const rect = this.goalEls[index].img.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  setMagnet(color, next) {
    if (color) this.frame.style.setProperty('--magnet', COLORS[color]);
    this.nextChip.classList.toggle('hidden', !next);
    if (next) this.frame.style.setProperty('--next', COLORS[next]);
    restartAnimation(this.swipePanel, 'redraw');
  }

  // -------------------------------------------------------------- tutorial --

  showHint(html) {
    this.hintText.innerHTML = html;
    this.hintEl.classList.add('show');
  }

  hideHint() {
    this.hintEl.classList.remove('show');
    this.setHandPath(null);
  }

  // Loops the tutorial hand along the given client-space points.
  setHandPath(points) {
    if (!points || !points.length) {
      this.hand = null;
      this.handEl.style.opacity = '0';
      return;
    }
    // Chain the points nearest-neighbour from the left-most one.
    const rest = [...points].sort((a, b) => a.x - b.x);
    const path = [rest.shift()];
    while (rest.length) {
      const last = path[path.length - 1];
      let best = 0;
      for (let i = 1; i < rest.length; i++) {
        if (Math.hypot(rest[i].x - last.x, rest[i].y - last.y) < Math.hypot(rest[best].x - last.x, rest[best].y - last.y)) best = i;
      }
      path.push(rest.splice(best, 1)[0]);
    }
    const origin = this.frame.getBoundingClientRect();
    const local = path.map((p) => ({ x: p.x - origin.left, y: p.y - origin.top }));
    const lengths = [0];
    for (let i = 1; i < local.length; i++) {
      lengths.push(lengths[i - 1] + Math.hypot(local[i].x - local[i - 1].x, local[i].y - local[i - 1].y));
    }
    this.hand = { points: local, lengths, total: lengths[lengths.length - 1], t: 0, speed: origin.width * 0.75 };
  }

  update(dt) {
    const c = this.coins;
    if (c.shown !== c.target) {
      const step = Math.max(1, Math.ceil(Math.abs(c.target - c.shown) * dt * 5));
      c.shown += Math.sign(c.target - c.shown) * Math.min(step, Math.abs(c.target - c.shown));
      this.coinsEl.textContent = String(c.shown);
    }

    const h = this.hand;
    if (!h) return;
    h.t += dt;
    const fadeIn = 0.3;
    const travel = Math.max(0.35, h.total / h.speed);
    const fadeOut = 0.35;
    const pause = 0.45;
    const phase = h.t % (fadeIn + travel + fadeOut + pause);
    let opacity = 1;
    let along = 0;
    let scale = 1;
    if (phase < fadeIn) {
      opacity = phase / fadeIn;
      scale = 1.25 - 0.25 * opacity;
    } else if (phase < fadeIn + travel) {
      const k = (phase - fadeIn) / travel;
      along = (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2) * h.total;
    } else if (phase < fadeIn + travel + fadeOut) {
      along = h.total;
      opacity = 1 - (phase - fadeIn - travel) / fadeOut;
    } else {
      opacity = 0;
    }
    let i = 1;
    while (i < h.lengths.length - 1 && h.lengths[i] < along) i++;
    let x = h.points[0].x;
    let y = h.points[0].y;
    if (h.points.length > 1) {
      const seg = h.lengths[i] - h.lengths[i - 1] || 1;
      const k = Math.min(1, Math.max(0, (along - h.lengths[i - 1]) / seg));
      x = h.points[i - 1].x + (h.points[i].x - h.points[i - 1].x) * k;
      y = h.points[i - 1].y + (h.points[i].y - h.points[i - 1].y) * k;
    }
    const size = this.handEl.offsetWidth;
    this.handEl.style.opacity = String(opacity);
    // The fingertip sits at (37.5%, 6%) of the icon.
    this.handEl.style.transform = `translate(${x - size * 0.375}px, ${y - size * 0.06}px) scale(${scale})`;
  }

  // ---------------------------------------------------------------- screens --

  showMenu(levels, done) {
    this.hideModals();
    this.levelList.replaceChildren(
      ...levels.map((level, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `level-btn ${level.id}${done[level.id] ? ' done' : ''}`;
        const label = document.createElement('span');
        label.innerHTML = `${level.name}<small>${level.size}×${level.size} lot · ${level.layers} layers · ${level.moves} moves</small>`;
        const state = document.createElement('span');
        state.className = 'state';
        state.textContent = done[level.id] ? '✓' : '▶';
        btn.append(label, state);
        btn.addEventListener('click', () => this.actions.pickLevel(i));
        return btn;
      }),
    );
    this.menu.classList.add('show');
    this.setInMenu(true);
  }

  hideMenu() {
    this.menu.classList.remove('show');
    this.setInMenu(false);
  }

  showWin({ reward, movesLeft, hasNext }) {
    $('win-reward').textContent = `+${reward}`;
    $('win-text').textContent = movesLeft > 0 ? `Done with ${movesLeft} move${movesLeft === 1 ? '' : 's'} to spare!` : 'Done on the very last move!';
    $('win-next').hidden = !hasNext;
    $('win-replay').className = hasNext ? 'btn secondary' : 'btn primary';
    this.modals.win.classList.add('show');
  }

  showFail(goalsLeft) {
    $('fail-text').textContent = `${goalsLeft} goal piece${goalsLeft === 1 ? '' : 's'} left. Catch every piece of the color in one swipe!`;
    this.modals.fail.classList.add('show');
  }

  showSettings(soundOn) {
    this.setSoundLabel(soundOn);
    this.modals.settings.classList.add('show');
  }

  hideSettings() {
    this.modals.settings.classList.remove('show');
  }

  setSoundLabel(soundOn) {
    $('set-sound').textContent = `SOUND: ${soundOn ? 'ON' : 'OFF'}`;
  }

  hideModals() {
    for (const modal of Object.values(this.modals)) modal.classList.remove('show');
  }

  hideLoading() {
    $('loading').classList.add('hidden');
  }
}
