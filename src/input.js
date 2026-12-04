// Pointer handling for pull gestures. One pointer at a time; fast moves are
// subdivided so the preview follows the finger smoothly.

const SAMPLE_PX = 9;

export class SwipeInput {
  constructor(element, { canStart, onStart, onPoint, onEnd }) {
    this.element = element;
    this.handlers = { canStart, onStart, onPoint, onEnd };
    this.pointerId = null;
    this.last = null;

    element.addEventListener('pointerdown', (e) => this.down(e));
    element.addEventListener('pointermove', (e) => this.move(e));
    element.addEventListener('pointerup', (e) => this.up(e));
    element.addEventListener('pointercancel', (e) => this.up(e));
    element.addEventListener('lostpointercapture', (e) => this.up(e));
    element.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get active() {
    return this.pointerId !== null;
  }

  down(e) {
    if (this.active || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (!this.handlers.canStart()) return;
    e.preventDefault();
    this.pointerId = e.pointerId;
    try {
      this.element.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic events have no capturable pointer; the stroke still works.
    }
    this.last = { x: e.clientX, y: e.clientY };
    this.handlers.onStart(e.clientX, e.clientY);
    this.handlers.onPoint(e.clientX, e.clientY);
  }

  move(e) {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - this.last.x;
    const dy = e.clientY - this.last.y;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / SAMPLE_PX));
    for (let i = 1; i <= steps; i++) {
      this.handlers.onPoint(this.last.x + (dx * i) / steps, this.last.y + (dy * i) / steps);
    }
    this.last = { x: e.clientX, y: e.clientY };
  }

  up(e) {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.last = null;
    this.handlers.onEnd();
  }

  // Ends the stroke without waiting for the pointer (level restart, menu).
  abort() {
    if (!this.active) return;
    this.pointerId = null;
    this.last = null;
    this.handlers.onEnd();
  }
}
