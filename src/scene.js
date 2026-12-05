// Three.js view of a Board: the tower, the camera, and every animation.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { LAYER_H, PLATE_H } from './config.js';
import { createPieceObject, iconPiece, setEnvironmentMap } from './models.js';

const YAW = THREE.MathUtils.degToRad(28);
const PITCH = THREE.MathUtils.degToRad(52);
const FOV = 26;
const TOP_FACE_WIDTH = 0.8; // share of the frame width covered by the top layer
const TOP_FACE_HEIGHT = 0.4; // at most this share of the frame height
const VIEW_SHIFT = 0.065; // tower sits a little below the centre, under the HUD
const MENU_FACE_WIDTH = 0.6;
const MENU_VIEW_SHIFT = -0.055;

const PULL_PREVIEW = 0.42; // cells a freed piece slides while the finger is still down
const STUCK_PREVIEW = 0.07; // a stuck piece only strains this far
const PULL_FOLLOW = 24; // how quickly pieces follow the finger, per second
const EXIT_MARGIN = 0.35; // cells past the edge before a piece lets go
const SLIDE_TIME = 0.4; // seconds for a piece that crosses the whole layer
const FALL_G = 30; // world units / s^2 once a piece is off the tower

const FLOOR_COLOR = '#7a4fd6';
const FLOOR_LIP = 0.11; // how far a floor plate sticks out past the pieces
const FLOOR_LEAVE_DELAY = 0.34; // seconds, so the last pieces slide off first

export const ease = {
  linear: (t) => t,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inCubic: (t) => t * t * t,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
};

const lerp = (a, b, t) => a + (b - a) * t;

export class GameScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.NoToneMapping; // keeps the toy colours fully saturated
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envMap = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    setEnvironmentMap(this.envMap);

    this.addLights(this.scene, true);

    this.camera = new THREE.PerspectiveCamera(FOV, 9 / 16, 1, 300);
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();

    this.tower = new THREE.Group();
    this.scene.add(this.tower);
    this.pedestal = null;
    this.views = new Map();
    this.pulled = new Set(); // pieces currently shifted by the pull preview
    this.floors = new Map(); // layer -> the plate its pieces stand on
    this.board = null;
    this.tweens = [];
    this.attract = false;
    this.time = 0;
    this.width = 360;
    this.height = 640;
    this.onFrame = null;
    this.raf = 0;
  }

  addLights(scene, shadows) {
    scene.add(new THREE.HemisphereLight('#ffffff', '#cdbcf3', 1.05));
    const key = new THREE.DirectionalLight('#ffffff', 2.0);
    key.position.set(-6, 12, 5);
    if (shadows) {
      key.castShadow = true;
      key.shadow.mapSize.set(2048, 2048);
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.03;
      key.shadow.radius = 3;
      const cam = key.shadow.camera;
      cam.near = 1;
      cam.far = 40;
      cam.left = cam.bottom = -6;
      cam.right = cam.top = 6;
      this.keyLight = key;
    }
    scene.add(key);
    scene.add(key.target);
    return key;
  }

  // ------------------------------------------------------------ sizing ----

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.fitCamera();
  }

  fitCamera() {
    const n = this.board ? this.board.size : 5;
    const aspect = this.width / this.height;
    const span = n * (Math.cos(YAW) + Math.sin(YAW));
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
    // On the menu the tower is a smaller showpiece between the logo and the buttons.
    const faceWidth = this.attract ? MENU_FACE_WIDTH : TOP_FACE_WIDTH;
    const shift = this.attract ? MENU_VIEW_SHIFT : VIEW_SHIFT;
    const byWidth = span / faceWidth / (2 * tan * aspect);
    const byHeight = (span * Math.sin(PITCH)) / (TOP_FACE_HEIGHT * (faceWidth / TOP_FACE_WIDTH)) / (2 * tan);
    this.distance = Math.max(byWidth, byHeight);
    this.camera.aspect = aspect;
    this.camera.position
      .set(-Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH))
      .multiplyScalar(this.distance);
    this.camera.lookAt(0, 0, 0);
    this.camera.setViewOffset(this.width, this.height, 0, -this.height * shift, this.width, this.height);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------- tower ----

  clearTower() {
    this.tweens.length = 0;
    for (const view of this.views.values()) {
      view.group.removeFromParent();
      view.obj.dispose();
    }
    this.views.clear();
    this.pulled = new Set();
    for (const floor of this.floors.values()) this.disposeFloor(floor);
    this.floors.clear();
    if (this.pedestal) {
      this.pedestal.removeFromParent();
      this.pedestal.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
      this.pedestal = null;
    }
    this.tower.position.set(0, 0, 0);
    this.tower.rotation.set(0, 0, 0);
  }

  loadBoard(board, { intro = true } = {}) {
    this.clearTower();
    this.board = board;
    const n = board.size;

    for (const piece of board.pieces) {
      const obj = createPieceObject(piece);
      const xs = piece.cells.map((c) => c[0]);
      const zs = piece.cells.map((c) => c[1]);
      const cx = (Math.min(...xs) + Math.max(...xs) + 1) / 2 - n / 2;
      const cz = (Math.min(...zs) + Math.max(...zs) + 1) / 2 - n / 2;
      obj.group.position.set(cx, -(piece.layer + 1) * LAYER_H + PLATE_H, cz);
      const fade = board.isActive(piece) ? 0 : 1;
      obj.setFade(fade);
      this.tower.add(obj.group);
      this.views.set(piece.id, {
        piece,
        obj,
        group: obj.group,
        home: obj.group.position.clone(),
        yaw: obj.group.rotation.y,
        fade,
        fadeTarget: fade,
        off: new THREE.Vector3(), // sideways shift from being pulled
        offTarget: new THREE.Vector3(),
        gone: false,
      });
    }

    // Layers below the one in play keep their floor: it is what separates them.
    for (let layer = board.topLayer(); layer < board.layerCount; layer++) {
      const floor = this.buildFloor(n);
      floor.position.y = -(layer + 1) * LAYER_H + PLATE_H / 2;
      this.tower.add(floor);
      this.floors.set(layer, floor);
    }

    this.pedestal = this.buildPedestal(n, board.layerCount);
    this.tower.add(this.pedestal);
    this.tower.position.y = board.topLayer() * LAYER_H;
    this.fitCamera();

    if (intro) {
      for (const view of this.views.values()) {
        const delay = (board.layerCount - 1 - view.piece.layer) * 0.07 + Math.random() * 0.14;
        view.group.scale.setScalar(0.001);
        this.tween({
          key: `intro:${view.piece.id}`,
          delay,
          dur: 0.38,
          ease: ease.outBack,
          update: (k) => view.group.scale.setScalar(Math.max(0.001, k)),
        });
      }
      for (const [layer, floor] of this.floors) {
        floor.scale.setScalar(0.001);
        this.tween({
          delay: (board.layerCount - 1 - layer) * 0.07,
          dur: 0.3,
          ease: ease.outCubic,
          update: (k) => floor.scale.setScalar(Math.max(0.001, k)),
        });
      }
    }
    return intro ? board.layerCount * 0.07 + 0.55 : 0;
  }

  buildFloor(n) {
    const floor = new THREE.Mesh(
      new RoundedBoxGeometry(n + FLOOR_LIP * 2, PLATE_H, n + FLOOR_LIP * 2, 3, 0.04),
      new THREE.MeshStandardMaterial({ color: FLOOR_COLOR, roughness: 0.55, envMap: this.envMap, envMapIntensity: 0.3, transparent: true }),
    );
    floor.castShadow = true;
    floor.receiveShadow = true;
    return floor;
  }

  disposeFloor(floor) {
    floor.removeFromParent();
    floor.geometry.dispose();
    floor.material.dispose();
  }

  buildPedestal(n, layers) {
    const group = new THREE.Group();
    const top = -layers * LAYER_H;
    const plate = new THREE.Mesh(
      new RoundedBoxGeometry(n + 0.3, 0.2, n + 0.3, 3, 0.08),
      new THREE.MeshStandardMaterial({ color: '#e9defc', roughness: 0.6, envMap: this.envMap, envMapIntensity: 0.3 }),
    );
    plate.position.y = top - 0.1;
    plate.receiveShadow = true;
    const column = new THREE.Mesh(
      new RoundedBoxGeometry(n + 0.12, 60, n + 0.12, 3, 0.1),
      new THREE.MeshStandardMaterial({ color: '#bda6f1', roughness: 0.8, envMap: this.envMap, envMapIntensity: 0.3 }),
    );
    column.position.y = top - 0.2 - 30;
    column.receiveShadow = true;
    group.add(plate, column);
    return group;
  }

  refreshExposure() {
    for (const view of this.views.values()) {
      if (view.gone) continue;
      const target = this.board.isActive(view.piece) ? 0 : 1;
      if (target === view.fadeTarget) continue;
      view.fadeTarget = target;
      const from = view.fade;
      this.tween({
        key: `fade:${view.piece.id}`,
        delay: 0.12,
        dur: 0.4,
        ease: ease.outCubic,
        update: (k) => {
          view.fade = lerp(from, target, k);
          view.obj.setFade(view.fade);
        },
      });
    }
  }

  // The layer in play moved down: the floors of the emptied layers lift away
  // once the last pieces have slid off them, then the tower rises.
  setTopLayer(layer) {
    const target = Math.min(layer, this.board.layerCount) * LAYER_H;
    if (Math.abs(target - this.tower.position.y) < 1e-4) return;
    for (const [index, floor] of this.floors) {
      if (index >= layer) continue;
      this.floors.delete(index);
      const y0 = floor.position.y;
      this.tween({
        delay: FLOOR_LEAVE_DELAY,
        dur: 0.28,
        ease: ease.outCubic,
        update: (k) => {
          floor.position.y = y0 + 0.25 * k;
          floor.scale.setScalar(1 + 0.06 * k);
          floor.material.opacity = 1 - k;
        },
        done: () => this.disposeFloor(floor),
      });
    }
    const from = this.tower.position.y;
    this.tween({
      key: 'rise',
      delay: FLOOR_LEAVE_DELAY + 0.16,
      dur: 0.5,
      ease: ease.inOutCubic,
      update: (k) => {
        this.tower.position.y = lerp(from, target, k);
      },
    });
  }

  setAttract(on) {
    this.attract = on;
    if (!on) this.tower.rotation.y = 0;
    this.fitCamera();
  }

  // ----------------------------------------------------- piece feedback ----

  // Live preview while the finger drags: pieces that will leave slide toward
  // `dir` by `amount` (0..1) of the preview travel, stuck ones barely strain.
  // Pass a null result to let everything settle back.
  setPull(result, dir = null, amount = 0) {
    const next = new Map();
    if (result && dir) {
      for (const p of result.exits) next.set(p.id, PULL_PREVIEW * amount);
      for (const p of result.stuck) next.set(p.id, STUCK_PREVIEW * amount);
    }
    for (const id of this.pulled) {
      if (next.has(id)) continue;
      const view = this.views.get(id);
      if (!view || view.gone) continue;
      view.offTarget.set(0, 0, 0);
      view.obj.setGlow(0);
    }
    for (const [id, shift] of next) {
      const view = this.views.get(id);
      if (!view || view.gone) continue;
      view.offTarget.set(dir[0] * shift, 0, dir[1] * shift);
      view.obj.setGlow(shift > STUCK_PREVIEW ? 0.22 * amount : 0);
    }
    this.pulled = new Set(next.keys());
  }

  // A stuck piece jolts against whatever holds it and springs back.
  bump(id, dir) {
    const view = this.views.get(id);
    if (!view || view.gone) return;
    const g = view.group;
    this.tween({
      key: `pos:${id}`,
      dur: 0.36,
      update: (k) => {
        const jolt = Math.sin(k * Math.PI * 3) * (1 - k);
        view.offTarget.set(dir[0] * jolt * 0.13, 0, dir[1] * jolt * 0.13);
        view.off.copy(view.offTarget);
        g.rotation.y = view.yaw + jolt * 0.1;
      },
      done: () => {
        view.offTarget.set(0, 0, 0);
        g.rotation.y = view.yaw;
      },
    });
  }

  // Idle hint: the piece hops toward the side it can leave from.
  nudge(id, dir) {
    const view = this.views.get(id);
    if (!view || view.gone) return;
    const g = view.group;
    this.tween({
      key: `pos:${id}`,
      dur: 0.6,
      update: (k) => {
        const hop = Math.sin(k * Math.PI);
        g.position.y = view.home.y + hop * 0.3;
        view.offTarget.set(dir[0] * hop * 0.3, 0, dir[1] * hop * 0.3);
        view.obj.setGlow(hop * 0.3);
      },
      done: () => {
        g.position.y = view.home.y;
        view.offTarget.set(0, 0, 0);
        view.obj.setGlow(0);
      },
    });
  }

  // Slides the freed pieces out of the side of the tower, all with the same
  // acceleration so a row leaves as one block. Goal pieces then fly to their
  // icon (`goalTarget(goalIndex)` is its client position, `onGoalHit` fires on
  // arrival); the rest tumble off the edge. Returns the seconds until the last
  // piece is gone.
  release(result, goalTarget, onGoalHit) {
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const [dx, dz] = result.dir;
    const push = new THREE.Vector3(dx, 0, dz);
    const reach = this.board.size + EXIT_MARGIN;
    let total = 0;

    for (const piece of result.removed) {
      const view = this.views.get(piece.id);
      if (!view) continue;
      view.gone = true;
      this.cancel(`pos:${piece.id}`);
      this.cancel(`fade:${piece.id}`);
      const g = view.group;
      g.position.y = view.home.y;
      const done = view.off.x * dx + view.off.z * dz; // already travelled in the preview
      this.scene.attach(g); // keep moving in world space while the tower rises

      const hit = result.goalHits.find((h) => h.pieceId === piece.id);
      const start = g.position.clone();
      const travel = Math.max(0.2, this.board.exitDistance(piece, result.dir) + EXIT_MARGIN - done);
      const slide = SLIDE_TIME * Math.sqrt(travel / reach);
      const speed = (2 * travel) / slide;
      const edge = start.clone().addScaledVector(push, travel);
      const yaw0 = g.rotation.y;
      const turn = Math.random() < 0.5 ? -1 : 1;
      const flight = 0.5;

      const remove = () => {
        g.removeFromParent();
        view.obj.dispose();
        this.views.delete(piece.id);
        if (hit) onGoalHit(hit.goalIndex);
      };

      let fly;
      if (hit) {
        const target = goalTarget(hit.goalIndex);
        const end = this.worldPointAt(target.x, target.y, this.distance * 0.55);
        const control = edge.clone().addScaledVector(push, speed * 0.12).addScaledVector(up, 1.4);
        fly = (k) => {
          const a = 1 - k;
          g.position
            .copy(edge)
            .multiplyScalar(a * a)
            .addScaledVector(control, 2 * a * k)
            .addScaledVector(end, k * k);
          g.scale.setScalar(lerp(1, 0.2, k));
          g.rotation.y = yaw0 + turn * Math.PI * 2 * k;
        };
      } else {
        const over = new THREE.Vector3(dz, 0, -dx); // axis that tips the piece over the edge
        const q0 = g.quaternion.clone();
        const roll = new THREE.Quaternion();
        fly = (k) => {
          const t = k * flight;
          g.position.copy(edge).addScaledVector(push, speed * 0.55 * t);
          g.position.y -= 0.5 * FALL_G * t * t;
          g.quaternion.copy(q0).premultiply(roll.setFromAxisAngle(over, (1.4 + turn * 0.3) * k));
          g.scale.setScalar(lerp(1, 0.55, k * k));
        };
      }

      this.tween({
        dur: slide,
        update: (k) => g.position.copy(start).addScaledVector(push, travel * k * k),
        done: () => this.tween({ dur: flight, ease: hit ? ease.inOutCubic : ease.linear, update: fly, done: remove }),
      });
      total = Math.max(total, slide + flight);
    }
    this.pulled = new Set([...this.pulled].filter((id) => this.views.has(id) && !this.views.get(id).gone));
    return total;
  }

  // --------------------------------------------------------- projection ----

  canvasRect() {
    return this.canvas.getBoundingClientRect();
  }

  setNdc(clientX, clientY) {
    const rect = this.canvasRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster.ray;
  }

  // How one grid step toward `dir` looks on screen, in CSS px.
  dirOnScreen(dir) {
    const from = this.towerClientPos();
    const to = this.toClient(new THREE.Vector3(dir[0], 0, dir[1]));
    return { x: to.x - from.x, y: to.y - from.y };
  }

  // Client position of the middle of the top layer.
  towerClientPos() {
    return this.toClient(new THREE.Vector3(0, 0, 0));
  }

  worldPointAt(clientX, clientY, distance) {
    return this.setNdc(clientX, clientY).at(distance, new THREE.Vector3());
  }

  toClient(world) {
    const rect = this.canvasRect();
    const v = world.clone().project(this.camera);
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  // -------------------------------------------------------------- icons ----

  // Renders one small transparent PNG per goal type; returns Map "kind:color" -> data URL.
  renderIcons(pairs, size = 176) {
    const out = new Map();
    const prevRatio = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(size, size, false);

    const scene = new THREE.Scene();
    this.addLights(scene, false);
    const camera = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
    const dir = new THREE.Vector3(-Math.sin(0.6) * Math.cos(0.75), Math.sin(0.75), Math.cos(0.6) * Math.cos(0.75));

    for (const { kind, color } of pairs) {
      const key = `${kind}:${color}`;
      if (out.has(key)) continue;
      const obj = createPieceObject(iconPiece(kind, color));
      scene.add(obj.group);
      const box = new THREE.Box3().setFromObject(obj.group);
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      const dist = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(11))) * 0.98;
      camera.position.copy(sphere.center).addScaledVector(dir, dist);
      camera.lookAt(sphere.center);
      this.renderer.render(scene, camera);
      out.set(key, this.canvas.toDataURL('image/png'));
      obj.group.removeFromParent();
      obj.dispose();
    }

    this.renderer.setPixelRatio(prevRatio);
    this.renderer.setSize(this.width, this.height, false);
    return out;
  }

  // ---------------------------------------------------------- animation ----

  tween({ key = null, delay = 0, dur = 0.3, ease: fn = ease.linear, update, done }) {
    if (key) this.cancel(key);
    this.tweens.push({ key, t: -delay, dur, fn, update, done });
  }

  cancel(key) {
    this.tweens = this.tweens.filter((tw) => tw.key !== key);
  }

  after(seconds, done) {
    this.tween({ delay: seconds, dur: 0.0001, update: () => {}, done });
  }

  step(dt) {
    this.time += dt;
    const active = this.tweens;
    this.tweens = [];
    const finished = [];
    for (const tw of active) {
      tw.t += dt;
      if (tw.t < 0) {
        this.tweens.push(tw);
        continue;
      }
      const k = Math.min(1, tw.t / tw.dur);
      tw.update(tw.fn(k), k);
      if (k < 1) this.tweens.push(tw);
      else if (tw.done) finished.push(tw.done);
    }
    for (const done of finished) done();
    const follow = 1 - Math.exp(-dt * PULL_FOLLOW);
    for (const view of this.views.values()) {
      if (view.gone) continue;
      view.off.lerp(view.offTarget, follow);
      view.group.position.x = view.home.x + view.off.x;
      view.group.position.z = view.home.z + view.off.z;
    }
    if (this.attract) this.tower.rotation.y = Math.sin(this.time * 0.45) * 0.3;
  }

  start() {
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.step(dt);
      this.renderer.render(this.scene, this.camera);
      if (this.onFrame) this.onFrame(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
}
