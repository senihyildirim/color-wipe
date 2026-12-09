// Procedural toy models: cars, metal-capped cylinders and rounded blocks.
// Every piece is one vertex-coloured mesh (cylinders add a metal mesh), built
// around the centre of its footprint with y = 0 at the bottom of its layer.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';
import { COLORS, FADE_COLOR, LAYER_H } from './config.js';

const PIECE_H = LAYER_H - 0.03;
const ENV_INTENSITY = 0.32;
const GAP = 0.045; // margin between a piece and the edge of its cells

const DARK_GLASS = '#1a2238';
const TYRE = '#23252e';
const HUB = '#d5d9e2';
const HEADLIGHT = '#fff2c2';
const TAILLIGHT = '#c2182f';

const fadeColor = new THREE.Color(FADE_COLOR);
const geometryCache = new Map();

function paint(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const count = g.attributes.position.count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    data[i * 3] = c.r;
    data[i * 3 + 1] = c.g;
    data[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

function lighten(color, amount) {
  return new THREE.Color(color).lerp(new THREE.Color('#ffffff'), amount);
}

// ---------------------------------------------------------------- blocks ----

// Offsets every vertex of an axis-aligned polygon inwards by `d`.
function insetPolygon(points, d) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    area += x1 * y2 - x2 * y1;
  }
  const sign = area > 0 ? 1 : -1; // counter-clockwise polygons have their inside on the left
  return points.map((p, i) => {
    const prev = points[(i - 1 + points.length) % points.length];
    const next = points[(i + 1) % points.length];
    const e1 = [Math.sign(p[0] - prev[0]), Math.sign(p[1] - prev[1])];
    const e2 = [Math.sign(next[0] - p[0]), Math.sign(next[1] - p[1])];
    const n1 = [-e1[1] * sign, e1[0] * sign];
    const n2 = [-e2[1] * sign, e2[0] * sign];
    return [p[0] + (n1[0] + n2[0]) * d, p[1] + (n1[1] + n2[1]) * d];
  });
}

function roundedShape(points, radius) {
  const shape = new THREE.Shape();
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = points[(i - 1 + n) % n];
    const next = points[(i + 1) % n];
    const toPrev = new THREE.Vector2(prev[0] - p[0], prev[1] - p[1]);
    const toNext = new THREE.Vector2(next[0] - p[0], next[1] - p[1]);
    const r = Math.min(radius, toPrev.length() / 2, toNext.length() / 2);
    toPrev.setLength(r);
    toNext.setLength(r);
    const ax = p[0] + toPrev.x;
    const ay = p[1] + toPrev.y;
    if (i === 0) shape.moveTo(ax, ay);
    else shape.lineTo(ax, ay);
    shape.quadraticCurveTo(p[0], p[1], p[0] + toNext.x, p[1] + toNext.y);
  }
  shape.closePath();
  return shape;
}

// Extrudes a footprint given in (x, z) so it spans y in [y0, y0 + height].
function extrudeFootprint(points, radius, y0, height, bevel) {
  const shape = roundedShape(points.map(([x, z]) => [x, -z]), radius);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 4,
    curveSegments: 8,
  });
  geometry.translate(0, 0, bevel);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y0, 0);
  return geometry;
}

function blockGeometry(outline, color) {
  const body = extrudeFootprint(insetPolygon(outline, GAP), 0.17, 0, PIECE_H, 0.07);
  const pad = extrudeFootprint(insetPolygon(outline, GAP + 0.15), 0.1, PIECE_H - 0.02, 0.045, 0.018);
  return mergeGeometries([paint(body, color), paint(pad, lighten(color, 0.13))]);
}

function rectOutline(w, d) {
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ];
}

// 2x2 square with the corner (sx, sz) cut away.
function lOutline(sx, sz) {
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const out = [];
  corners.forEach((c, i) => {
    if (c[0] !== sx || c[1] !== sz) {
      out.push(c);
      return;
    }
    const prev = corners[(i + 3) % 4];
    const next = corners[(i + 1) % 4];
    out.push([(prev[0] + c[0]) / 2, (prev[1] + c[1]) / 2], [0, 0], [(next[0] + c[0]) / 2, (next[1] + c[1]) / 2]);
  });
  return out;
}

// ------------------------------------------------------------------ car ----

function carGeometry(color) {
  const parts = [];
  const box = (w, h, d, r, x, y, z, c, seg = 4) => {
    const g = new RoundedBoxGeometry(w, h, d, seg, r);
    g.translate(x, y, z);
    parts.push(paint(g, c));
  };

  box(1.86, 0.27, 0.84, 0.115, 0, 0.245, 0, color, 5); // body
  box(0.98, 0.2, 0.7, 0.09, -0.06, 0.43, 0, DARK_GLASS); // windows
  box(0.8, 0.075, 0.6, 0.035, -0.06, 0.532, 0, lighten(color, 0.12), 3); // roof

  for (const x of [-0.56, 0.56]) {
    for (const z of [-0.355, 0.355]) {
      const tyre = new THREE.CylinderGeometry(0.145, 0.145, 0.15, 20);
      tyre.rotateX(Math.PI / 2);
      tyre.translate(x, 0.145, z);
      parts.push(paint(tyre, TYRE));
      const hub = new THREE.CylinderGeometry(0.07, 0.07, 0.02, 14);
      hub.rotateX(Math.PI / 2);
      hub.translate(x, 0.145, z + Math.sign(z) * 0.076);
      parts.push(paint(hub, HUB));
    }
  }

  for (const z of [-0.25, 0.25]) {
    box(0.05, 0.085, 0.17, 0.024, 0.915, 0.265, z, HEADLIGHT, 2);
    box(0.05, 0.07, 0.15, 0.022, -0.915, 0.27, z, TAILLIGHT, 2);
  }
  return mergeGeometries(parts);
}

// ------------------------------------------------------------- cylinder ----

function latheAlongX(profile, segments) {
  const g = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
  g.rotateZ(-Math.PI / 2); // lathe axis (y) becomes x
  return g;
}

const CYL_R = PIECE_H / 2;
const CYL_SQUASH = 1.4; // wider than tall so the can fills its cell seen from above

function finishCylinder(geometry) {
  geometry.scale(1, 1, CYL_SQUASH);
  geometry.translate(0, CYL_R, 0);
  return geometry;
}

function cylinderBodyGeometry(color) {
  const r = CYL_R;
  const body = latheAlongX(
    [
      [r - 0.05, -0.31],
      [r - 0.012, -0.285],
      [r, -0.25],
      [r, 0.25],
      [r - 0.012, 0.285],
      [r - 0.05, 0.31],
    ],
    32,
  );
  return finishCylinder(paint(body, color));
}

function cylinderCapGeometry() {
  const r = CYL_R - 0.045;
  const cap = (s) =>
    latheAlongX(
      s > 0
        ? [[r, 0.28], [r, 0.4], [r - 0.02, 0.435], [r - 0.06, 0.45], [0.0001, 0.45]]
        : [[0.0001, -0.45], [r - 0.06, -0.45], [r - 0.02, -0.435], [r, -0.4], [r, -0.28]],
      32,
    );
  const merged = mergeGeometries([cap(1), cap(-1)].map((g) => (g.index ? g.toNonIndexed() : g)));
  merged.deleteAttribute('uv');
  return finishCylinder(merged);
}

// ------------------------------------------------------------- factory ----

function cached(key, build) {
  if (!geometryCache.has(key)) geometryCache.set(key, build());
  return geometryCache.get(key);
}

function lCorner(cells) {
  const xs = cells.map((c) => c[0]);
  const zs = cells.map((c) => c[1]);
  const minX = Math.min(...xs);
  const minZ = Math.min(...zs);
  for (const dx of [0, 1]) {
    for (const dz of [0, 1]) {
      if (!cells.some((c) => c[0] === minX + dx && c[1] === minZ + dz)) return [dx ? 1 : -1, dz ? 1 : -1];
    }
  }
  return [1, 1];
}

// Reflections come from an explicit envMap (not scene.environment) so that
// each piece can dim its own reflections while it is faded.
let environmentMap = null;
export function setEnvironmentMap(texture) {
  environmentMap = texture;
}

function plasticMaterial() {
  return new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0,
    clearcoat: 0.85,
    clearcoatRoughness: 0.2,
    envMap: environmentMap,
  });
}

function metalMaterial() {
  return new THREE.MeshStandardMaterial({ color: '#e3e7ee', metalness: 1, roughness: 0.2, envMap: environmentMap });
}

// setFade(t) washes the piece toward FADE_COLOR by t (0 = full colour, 1 = flat grey).
// Returns { group, setFade(t), setGlow(g), dispose() } for a piece record with
// { shape, color, variant, flip, cells }.
export function createPieceObject(piece) {
  const hex = COLORS[piece.color];
  const group = new THREE.Group();
  const materials = [];
  const add = (geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    materials.push({ material, base: material.color.clone() });
    return mesh;
  };

  let yaw = 0;
  switch (piece.shape) {
    case 'car':
      add(cached(`car:${piece.color}`, () => carGeometry(hex)), plasticMaterial());
      yaw = piece.variant === 0 ? (piece.flip ? Math.PI : 0) : piece.flip ? Math.PI / 2 : -Math.PI / 2;
      break;
    case 'cyl':
      add(cached(`cyl:${piece.color}`, () => cylinderBodyGeometry(hex)), plasticMaterial());
      add(cached('cylcap', cylinderCapGeometry), metalMaterial());
      yaw = piece.flip ? Math.PI / 2 : 0;
      break;
    case 'block1':
      add(cached(`b1:${piece.color}`, () => blockGeometry(rectOutline(1, 1), hex)), plasticMaterial());
      break;
    case 'block2':
      add(cached(`b2:${piece.color}`, () => blockGeometry(rectOutline(2, 1), hex)), plasticMaterial());
      yaw = piece.variant === 0 ? 0 : Math.PI / 2;
      break;
    case 'blockL': {
      const [sx, sz] = lCorner(piece.cells);
      add(cached(`bL:${sx}:${sz}:${piece.color}`, () => blockGeometry(lOutline(sx, sz), hex)), plasticMaterial());
      break;
    }
    default:
      throw new Error(`Unknown piece shape: ${piece.shape}`);
  }
  group.rotation.y = yaw;

  const glowColor = new THREE.Color(hex);
  let fade = 0;
  let glow = 0;
  const apply = () => {
    const f = fade;
    for (const { material, base } of materials) {
      material.color.copy(base).multiplyScalar(1 - f);
      material.emissive.setRGB(
        fadeColor.r * f + glowColor.r * glow,
        fadeColor.g * f + glowColor.g * glow,
        fadeColor.b * f + glowColor.b * glow,
      );
      material.envMapIntensity = ENV_INTENSITY * (1 - 0.85 * f);
    }
  };

  apply();

  return {
    group,
    setFade(t) {
      fade = t;
      apply();
    },
    setGlow(g) {
      glow = g;
      apply();
    },
    dispose() {
      for (const { material } of materials) material.dispose();
    },
  };
}

// The kind of piece shown on a goal icon.
export function iconPiece(kind, color) {
  if (kind === 'car') return { shape: 'car', color, variant: 0, flip: false, cells: [[0, 0], [1, 0]] };
  if (kind === 'cyl') return { shape: 'cyl', color, variant: 0, flip: false, cells: [[0, 0]] };
  return { shape: 'block2', color, variant: 0, flip: false, cells: [[0, 0], [1, 0]] };
}

export { PIECE_H };
