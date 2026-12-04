// Three.js view of a Board: the tower, the camera, and every animation.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { LAYER_H } from './config.js';
import { PIECE_H, createPieceObject, iconPiece, setEnvironmentMap } from './models.js';

const YAW = THREE.MathUtils.degToRad(28);
const PITCH = THREE.MathUtils.degToRad(52);
const FOV = 26;
const TOP_FACE_WIDTH = 0.8; // share of the frame width covered by the top layer
const TOP_FACE_HEIGHT = 0.4; // at most this share of the frame height
const VIEW_SHIFT = 0.065; // tower sits a little below the centre, under the HUD
const MENU_FACE_WIDTH = 0.6;
const MENU_VIEW_SHIFT = -0.055;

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
      obj.group.position.set(cx, -(piece.layer + 1) * LAYER_H, cz);
      const fade = board.isExposed(piece) ? 0 : 1;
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
        attached: false,
        gone: false,
      });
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
    }
    return intro ? board.layerCount * 0.07 + 0.55 : 0;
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
      const target = this.board.isExposed(view.piece) ? 0 : 1;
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

  setTopLayer(layer) {
    const target = Math.min(layer, this.board.layerCount) * LAYER_H;
    if (Math.abs(target - this.tower.position.y) < 1e-4) return;
    const from = this.tower.position.y;
    this.tween({
      key: 'rise',
      delay: 0.22,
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

  attach(id) {
    const view = this.views.get(id);
    if (!view || view.gone || view.attached) return;
    view.attached = true;
    const g = view.group;
    const y0 = g.position.y;
    this.tween({
      key: `pos:${id}`,
      dur: 0.2,
      ease: ease.outBack,
      update: (k) => {
        g.position.y = lerp(y0, view.home.y + 0.3, k);
        g.scale.setScalar(1 + 0.07 * k);
        view.obj.setGlow(0.22 * Math.min(1, k));
      },
    });
  }

  // Puts back pieces that were caught by a stroke that got cancelled.
  dropAttached() {
    for (const view of this.views.values()) {
      if (!view.attached || view.gone) continue;
      view.attached = false;
      const g = view.group;
      const y0 = g.position.y;
      const s0 = g.scale.x;
      this.tween({
        key: `pos:${view.piece.id}`,
        dur: 0.18,
        ease: ease.outCubic,
        update: (k) => {
          g.position.y = lerp(y0, view.home.y, k);
          g.scale.setScalar(lerp(s0, 1, k));
          view.obj.setGlow(0.22 * (1 - k));
        },
      });
    }
  }

  reject(id) {
    const view = this.views.get(id);
    if (!view || view.gone || view.attached) return;
    const g = view.group;
    this.tween({
      key: `pos:${id}`,
      dur: 0.32,
      update: (k) => {
        const wobble = Math.sin(k * Math.PI * 4) * (1 - k);
        g.rotation.y = view.yaw + wobble * 0.14;
        g.position.y = view.home.y - Math.sin(k * Math.PI) * 0.04;
      },
      done: () => {
        g.rotation.y = view.yaw;
        g.position.y = view.home.y;
      },
    });
  }

  // Idle hint: the piece hops and flashes so it can be spotted even in a hole.
  nudge(id) {
    const view = this.views.get(id);
    if (!view || view.gone || view.attached) return;
    const g = view.group;
    this.tween({
      key: `pos:${id}`,
      dur: 0.55,
      update: (k) => {
        const hop = Math.sin(k * Math.PI);
        g.position.y = view.home.y + hop * 0.5;
        view.obj.setGlow(hop * 0.3);
      },
      done: () => {
        g.position.y = view.home.y;
        view.obj.setGlow(0);
      },
    });
  }

  // Flies the removed pieces out. `goalTarget(goalIndex)` returns the client
  // position of that goal's icon; `onGoalHit(goalIndex)` fires on arrival.
  // Returns the time in seconds until the last piece is gone.
  release(result, goalTarget, onGoalHit) {
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    let total = 0;

    result.removed.forEach((piece, i) => {
      const view = this.views.get(piece.id);
      if (!view) return;
      view.gone = true;
      this.cancel(`pos:${piece.id}`);
      this.cancel(`fade:${piece.id}`);
      const g = view.group;
      this.scene.attach(g); // keep flying in world space while the tower rises

      const hit = result.goalHits.find((h) => h.pieceId === piece.id);
      const start = g.position.clone();
      const lifted = start.clone().addScaledVector(up, 1.0);
      let end;
      let endScale;
      if (hit) {
        const target = goalTarget(hit.goalIndex);
        end = this.worldPointAt(target.x, target.y, this.distance * 0.55);
        endScale = 0.2;
      } else {
        const side = this.toClient(start).x < this.canvasRect().left + this.width / 2 ? -1 : 1;
        end = start
          .clone()
          .addScaledVector(right, side * this.board.size * 1.9)
          .addScaledVector(up, 3 + Math.random() * 2);
        endScale = 0.75;
      }
      const control = lifted.clone().lerp(end, 0.35).addScaledVector(up, 1.6);
      const s0 = g.scale.x;
      const yaw0 = g.rotation.y;
      const spin = (Math.random() < 0.5 ? -1 : 1) * (hit ? Math.PI * 2 : Math.PI * 3);
      const delay = i * 0.045;
      const flight = hit ? 0.5 : 0.46;

      this.tween({
        delay,
        dur: 0.15,
        ease: ease.outCubic,
        update: (k) => {
          g.position.lerpVectors(start, lifted, k);
          g.scale.setScalar(lerp(s0, 1.18, k));
        },
        done: () => {
          this.tween({
            dur: flight,
            ease: hit ? ease.inOutCubic : ease.inCubic,
            update: (k) => {
              const a = 1 - k;
              g.position
                .copy(lifted)
                .multiplyScalar(a * a)
                .addScaledVector(control, 2 * a * k)
                .addScaledVector(end, k * k);
              g.scale.setScalar(lerp(1.18, endScale, k));
              g.rotation.y = yaw0 + spin * k;
            },
            done: () => {
              g.removeFromParent();
              view.obj.dispose();
              this.views.delete(piece.id);
              if (hit) onGoalHit(hit.goalIndex);
            },
          });
        },
      });
      total = Math.max(total, delay + 0.15 + flight);
    });
    return total;
  }

  // ------------------------------------------------------------ picking ----

  // Screen radius (CSS px) within which the magnet also catches a matching
  // piece: a bit under half a grid cell as drawn on the top layer.
  magnetRadius() {
    const n = this.board ? this.board.size : 5;
    const cell = (this.width * TOP_FACE_WIDTH) / (n * (Math.cos(YAW) + Math.sin(YAW)));
    return cell * 0.42;
  }

  canvasRect() {
    return this.canvas.getBoundingClientRect();
  }

  setNdc(clientX, clientY) {
    const rect = this.canvasRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster.ray;
  }

  pick(clientX, clientY) {
    if (!this.board || this.attract) return null;
    const { origin, direction } = this.setNdc(clientX, clientY);
    const t = this.tower.position;
    return this.board.raycast(origin.x - t.x, origin.y - t.y, origin.z - t.z, direction.x, direction.y, direction.z);
  }

  worldPointAt(clientX, clientY, distance) {
    return this.setNdc(clientX, clientY).at(distance, new THREE.Vector3());
  }

  toClient(world) {
    const rect = this.canvasRect();
    const v = world.clone().project(this.camera);
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  // Client position of the top centre of a piece that is still in the tower.
  pieceClientPos(id) {
    const view = this.views.get(id);
    if (!view) return null;
    const world = view.home.clone().add(this.tower.position);
    world.y += PIECE_H;
    return this.toClient(world);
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
